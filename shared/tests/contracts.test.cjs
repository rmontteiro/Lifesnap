const test = require('node:test');
const assert = require('node:assert/strict');
const { isExtractionV1, canConfirm } = require('../dist/index.js');
const sample = {
  schemaVersion: 1,
  category: { value: 'bill', uncertainty: 'low' },
  title: { value: 'Conta fictícia', uncertainty: 'low' },
  dueDate: { value: '2026-12-20', uncertainty: 'low' },
  amountMinor: { value: 1200, uncertainty: 'high' },
  currency: { value: 'BRL', uncertainty: 'low' },
  assigneeHint: { value: null, uncertainty: 'missing' },
  action: { value: 'Revisar pagamento', uncertainty: 'low' }
};
test('validates a complete typed extraction with explicit uncertainty', () => assert.equal(isExtractionV1(sample), true));
test('rejects invented value for missing field', () => assert.equal(isExtractionV1({...sample, assigneeHint:{value:'Robson',uncertainty:'missing'}}), false));
test('confirmation requires explicit review of high uncertainty', () => {
  assert.equal(canConfirm(sample, []), false);
  assert.equal(canConfirm(sample, ['amountMinor']), true);
});
test('confirmation rejects missing required title or date', () => {
  assert.equal(canConfirm({...sample, title:{value:null,uncertainty:'missing'}}, ['amountMinor']), false);
});
test('confirmation rejects unknown, duplicate, or incomplete uncertainty review entries', () => {
  assert.equal(canConfirm(sample, ['amountMinor', 'madeUpField']), false);
  assert.equal(canConfirm(sample, ['amountMinor', 'amountMinor']), false);
  assert.equal(canConfirm(sample, []), false);
});
test('confirmed event copies validated values from extraction', () => {
  const { buildConfirmedEvent } = require('../dist/index.js');
  const confirmed = buildConfirmedEvent(sample, 'doc-synthetic', 'America/Sao_Paulo', 'user-synthetic', 'member-synthetic');
  assert.equal(confirmed.title, 'Conta fictícia');
  assert.equal(confirmed.dueDate, '2026-12-20');
  assert.equal(confirmed.amountMinor, 1200);
  assert.equal(confirmed.currency, 'BRL');
  assert.equal(confirmed.assigneeHint, null);
  assert.equal(confirmed.assigneeUid, 'member-synthetic');
  assert.equal(confirmed.status, 'confirmed');
});
test('the time is optional, and must be HH:MM when present', () => {
  const at = (value, uncertainty = 'low') => isExtractionV1({ ...sample, dueTime: { value, uncertainty } });
  assert.equal(at('15:00'), true);
  assert.equal(at(null, 'missing'), true);
  assert.equal(at('15h'), false);
  assert.equal(at('24:00'), false);
});
