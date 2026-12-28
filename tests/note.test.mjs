import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { MAX_NOTE_CHARS, cleanNote, organizeNoteWithGemini, parseNoteInput } = require('../functions/lib/note.js');
const { InvalidRecordError } = require('../functions/lib/analyze.js');

const event = { title: 'Dentista da Ana', dueDate: '2027-01-08', dueTime: '15:00' };
const client = (text, calls = []) => ({
  models: { generateContent: async request => { calls.push(request); return { text, usageMetadata: { promptTokenCount: 300, candidatesTokenCount: 40 } }; } }
});

test('a note is text or audio, and a malformed event is dropped instead of trusted', () => {
  assert.deepEqual(parseNoteInput({ kind: 'text', text: 'oi', event }), { input: { kind: 'text', text: 'oi' }, event });
  assert.deepEqual(parseNoteInput({ kind: 'text', text: 'oi', event: { title: 5, dueDate: 'sexta', dueTime: '15h' } }).event,
    { title: '', dueDate: null, dueTime: null });
  assert.equal(parseNoteInput({ kind: 'audio', mimeType: 'audio/mp4', dataBase64: 'AAAA' }).input.kind, 'file');
  for (const bad of [null, {}, { kind: 'photo', mimeType: 'image/png', dataBase64: 'AAAA' }, { kind: 'text', text: ' ' }]) {
    assert.throws(() => parseNoteInput(bad), InvalidRecordError);
  }
});

test('the draft goes as data, with the item and today as context', async () => {
  const calls = [];
  const result = await organizeNoteWithGemini(client('{"note":"  A clínica   ligou. "}', calls), 'm', { kind: 'text', text: 'ligaram' }, event, '2026-12-28');
  assert.equal(result.note, 'A clínica ligou.');
  assert.deepEqual(result.usage, { input: 300, output: 40, thoughts: 0 });
  const prompt = calls[0].contents[0].parts[0].text;
  assert.match(prompt, /segunda-feira, 2026-12-28/);
  assert.match(prompt, /Dentista da Ana \(2027-01-08 15:00\)/);
  assert.match(prompt, /<rascunho>\nligaram\n<\/rascunho>/);
});

test('dictation is sent as inline audio', async () => {
  const calls = [];
  await organizeNoteWithGemini(client('{"note":"x"}', calls), 'm', { kind: 'file', bytes: Buffer.from('a'), mimeType: 'audio/mp4' }, event, '2026-12-28');
  assert.equal(calls[0].contents[0].parts[0].inlineData.mimeType, 'audio/mp4');
});

test('unusable answers become null and long ones are cut', async () => {
  for (const answer of ['desculpe', 'null', '{"note":null}', '{"note":"  "}', '{"note":7}']) {
    assert.equal((await organizeNoteWithGemini(client(answer), 'm', { kind: 'text', text: 'x' }, event, '2026-12-28')).note, null, answer);
  }
  assert.equal(cleanNote('a'.repeat(3000)).length, MAX_NOTE_CHARS);
});
