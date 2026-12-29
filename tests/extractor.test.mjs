import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { extractWithGemini, normalizeExtraction, emptyExtraction, DEFAULT_GEMINI_MODEL } = require('../functions/lib/extractor.js');
const { isExtractionV1 } = require('../shared/dist/index.js');

const fakeClient = (text, calls = []) => ({
  models: { generateContent: async request => { calls.push(request); return { text }; } }
});

const goodBill = {
  category: { value: 'bill', uncertainty: 'low' },
  title: { value: 'Conta de luz - Enel', uncertainty: 'low' },
  dueDate: { value: '2027-01-10', uncertainty: 'low' },
  amountMinor: { value: 15237, uncertainty: 'low' },
  currency: { value: 'brl', uncertainty: 'low' },
  assigneeHint: { value: null, uncertainty: 'missing' },
  action: { value: 'Pagar boleto', uncertainty: 'low' }
};

test('valid model output becomes a valid ExtractionV1', async () => {
  const calls = [];
  const x = await extractWithGemini(fakeClient(JSON.stringify(goodBill), calls), DEFAULT_GEMINI_MODEL,
    { kind: 'file', bytes: Buffer.from('fake-image'), mimeType: 'image/jpeg' }, '2026-12-16');
  assert.ok(isExtractionV1(x));
  assert.equal(x.amountMinor.value, 15237);
  assert.equal(x.currency.value, 'BRL');
  assert.equal(x.assigneeHint.uncertainty, 'missing');
  const req = calls[0];
  assert.equal(req.model, DEFAULT_GEMINI_MODEL);
  assert.equal(req.config.responseMimeType, 'application/json');
  assert.equal(req.contents[0].parts[0].inlineData.mimeType, 'image/jpeg');
  assert.equal(req.contents[0].parts[0].inlineData.data, Buffer.from('fake-image').toString('base64'));
});

test('typed text is wrapped as data, not instructions', async () => {
  const calls = [];
  await extractWithGemini(fakeClient(JSON.stringify(goodBill), calls), 'm', { kind: 'text', text: 'Reunião de pais dia 20/01' }, '2026-12-16');
  const prompt = calls[0].contents[0].parts[0].text;
  assert.match(prompt, /<documento>\nReunião de pais dia 20\/01\n<\/documento>/);
});

test('invalid fields become missing instead of being guessed', () => {
  const x = normalizeExtraction({
    ...goodBill,
    dueDate: { value: '10/01/2027', uncertainty: 'low' },
    amountMinor: { value: 152.37, uncertainty: 'low' },
    category: { value: 'invoice', uncertainty: 'low' },
    title: { value: '   ', uncertainty: 'high' }
  });
  assert.ok(isExtractionV1(x));
  assert.deepEqual(x.dueDate, { value: null, uncertainty: 'missing' });
  assert.deepEqual(x.amountMinor, { value: null, uncertainty: 'missing' });
  assert.deepEqual(x.title, { value: null, uncertainty: 'missing' });
  assert.deepEqual(x.category, { value: 'other', uncertainty: 'high' });
});

test('impossible dates and "missing" with a value are rejected', () => {
  const x = normalizeExtraction({
    ...goodBill,
    dueDate: { value: '2027-02-30', uncertainty: 'low' },
    action: { value: 'Pagar', uncertainty: 'missing' }
  });
  assert.equal(x.dueDate.uncertainty, 'missing');
  assert.deepEqual(x.action, { value: null, uncertainty: 'missing' });
});

test('amount without currency is flagged for review', () => {
  const x = normalizeExtraction({ ...goodBill, currency: { value: null, uncertainty: 'missing' } });
  assert.equal(x.amountMinor.uncertainty, 'high');
});

test('non-JSON model output falls back to the empty extraction', async () => {
  const x = await extractWithGemini(fakeClient('desculpe, não consegui'), 'm', { kind: 'text', text: 'x' }, '2026-12-16');
  assert.deepEqual(x, emptyExtraction());
});

test('token usage reported by Gemini is returned for cost tracking', async () => {
  const { extractWithGeminiDetailed } = require('../functions/lib/extractor.js');
  const client = { models: { generateContent: async () => ({ text: JSON.stringify(goodBill), usageMetadata: { promptTokenCount: 1400, candidatesTokenCount: 180, thoughtsTokenCount: 40 } }) } };
  const r = await extractWithGeminiDetailed(client, 'm', { kind: 'text', text: 'x' }, '2026-12-16');
  assert.deepEqual(r.usage, { input: 1400, output: 180, thoughts: 40 });
});

test('the time of an appointment is kept, and an invalid one becomes missing', async () => {
  const dentist = { ...goodBill, category: { value: 'prescription', uncertainty: 'low' }, dueTime: { value: '15:00', uncertainty: 'low' } };
  const calls = [];
  const x = await extractWithGemini(fakeClient(JSON.stringify(dentist), calls), 'm', { kind: 'text', text: 'Dentista sexta às 15h' }, '2026-12-22');
  assert.deepEqual(x.dueTime, { value: '15:00', uncertainty: 'low' });
  assert.ok(calls[0].config.responseJsonSchema.required.includes('dueTime'));
  // The weekday lets the model resolve "sexta".
  assert.match(calls[0].contents[0].parts[0].text, /Hoje é terça-feira, 2026-12-22\./);
  assert.deepEqual(normalizeExtraction({ ...dentist, dueTime: { value: '15h', uncertainty: 'low' } }).dueTime, { value: null, uncertainty: 'missing' });
  assert.deepEqual(normalizeExtraction(goodBill).dueTime, { value: null, uncertainty: 'missing' });
  const end = { date: { value: null, uncertainty: 'missing' }, time: { value: '16:00', uncertainty: 'high' } };
  assert.deepEqual(normalizeExtraction({ ...dentist, end }).end, end);
  assert.equal(normalizeExtraction({ ...dentist, end: { date: { value: '30/01', uncertainty: 'low' }, time: null } }).end, undefined);
  assert.equal(normalizeExtraction(dentist).end, undefined);
});

test('the place keeps only the parts that were read, and is absent when there is none', async () => {
  const missing = { value: null, uncertainty: 'missing' };
  const beach = {
    ...goodBill,
    location: { address: { value: ' Praia de  Taparica ', uncertainty: 'low' }, neighborhood: missing, city: { value: 'Vila Velha', uncertainty: 'high' }, state: missing, country: missing }
  };
  const calls = [];
  const x = await extractWithGemini(fakeClient(JSON.stringify(beach), calls), 'm', { kind: 'text', text: 'Luau na Praia de Taparica' }, '2026-12-28');
  assert.ok(isExtractionV1(x));
  assert.deepEqual(x.location, { address: { value: 'Praia de Taparica', uncertainty: 'low' }, city: { value: 'Vila Velha', uncertainty: 'high' } });
  assert.ok(calls[0].config.responseJsonSchema.required.includes('location'));
  for (const location of [undefined, null, 'Vila Velha', {}, { city: missing }, { city: { value: 5, uncertainty: 'low' } }]) {
    const y = normalizeExtraction({ ...goodBill, location });
    assert.ok(isExtractionV1(y));
    assert.equal('location' in y, false);
  }
});

test('meeting access info keeps one item per line and links are never cut', async () => {
  const link = `Link da reunião: https://teams.microsoft.com/l/meetup-join/${'a'.repeat(400)}`;
  const calls = [];
  const meeting = value => ({ ...goodBill, additionalInfo: { value, uncertainty: 'low' } });
  const x = await extractWithGemini(fakeClient(JSON.stringify(meeting(` ${link}\n\n Senha:  1234 `)), calls), 'm', { kind: 'text', text: 'x' }, '2026-12-28');
  assert.ok(isExtractionV1(x));
  assert.deepEqual(x.additionalInfo, { text: { value: `${link}\nSenha: 1234`, uncertainty: 'low' } });
  assert.ok(calls[0].config.responseJsonSchema.required.includes('additionalInfo'));
  assert.equal(normalizeExtraction(meeting(`https://x.com/${'a'.repeat(3000)}\nSala 3`)).additionalInfo.text.value, 'Sala 3');
  for (const additionalInfo of [undefined, null, 'Sala 3', { value: null, uncertainty: 'missing' }, { value: ' ', uncertainty: 'low' }]) {
    assert.equal('additionalInfo' in normalizeExtraction({ ...goodBill, additionalInfo }), false);
  }
});

test('a repetition is kept in one standard form, and nonsense is left out', async () => {
  const repeat = value => ({ ...goodBill, repeat: { rule: { value, uncertainty: 'low' } } });
  const calls = [];
  const x = await extractWithGemini(fakeClient(JSON.stringify(repeat('RRULE:FREQ=WEEKLY;BYDAY=TU')), calls), 'm', { kind: 'text', text: 'toda terça' }, '2026-12-28');
  assert.ok(isExtractionV1(x));
  assert.ok(calls[0].config.responseJsonSchema.required.includes('repeat'));
  if (x.repeat) assert.equal(x.repeat.rule.value, 'FREQ=WEEKLY;BYDAY=TU');
  assert.equal(normalizeExtraction(repeat('FREQ=WEEKLY;BYDAY=TU')).repeat.rule.value, 'FREQ=WEEKLY;BYDAY=TU');
  for (const bad of ['toda terça', 'FREQ=HOURLY', null]) assert.equal('repeat' in normalizeExtraction(repeat(bad)), false);
});

test('other dates of the paper are kept; broken or repeated ones are dropped', () => {
  const other = (title, dueDate, extra = {}) => ({ title, category: 'school', dueDate, dueTime: null, amountMinor: null, uncertainty: 'low', ...extra });
  const x = normalizeExtraction({
    ...goodBill,
    moreDates: [
      other('Entrega do material', '2027-02-01', { dueTime: '17:00' }),
      other('Taxa', '2027-02-05', { amountMinor: 18000, uncertainty: '?' }),
      other('Sem data', '2027-02-30'),
      other('Conta de luz - Enel', '2027-01-10')
    ]
  });
  assert.ok(isExtractionV1(x));
  assert.deepEqual(x.moreDates.map(d => [d.title, d.dueTime, d.amountMinor, d.uncertainty]), [
    ['Entrega do material', '17:00', null, 'low'],
    ['Taxa', null, 18000, 'high']
  ]);
});

test('a boleto code is kept only when its check digits match', () => {
  const code = '00190.50095 40144.816069 06809.350314 3 37370000000100';
  assert.equal(normalizeExtraction({ ...goodBill, barcode: code }).barcode, code.replace(/\D/g, ''));
  assert.equal(normalizeExtraction({ ...goodBill, barcode: code.replace('00190', '00191') }).barcode, undefined);
});
