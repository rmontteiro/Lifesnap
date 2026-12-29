const test = require('node:test');
const assert = require('node:assert/strict');
const { validBarcode, barcodeAmountMinor, formatBarcode } = require('../dist/index.js');

const bank = '00190.50095 40144.816069 06809.350314 3 37370000000100';

// A utility slip built block by block, with the modulo 10 worked out on its own here.
const mod10 = digits => {
  const sum = [...digits].reverse().reduce((total, d, i) => {
    const product = Number(d) * (i % 2 === 0 ? 2 : 1);
    return total + (product > 9 ? product - 9 : product);
  }, 0);
  return (10 - (sum % 10)) % 10;
};
const bars43 = '836' + '00000018742' + '00000000000000000000000000000';
const bars = bars43.slice(0, 3) + mod10(bars43) + bars43.slice(3);
const utility = [0, 11, 22, 33].map(i => bars.slice(i, i + 11)).map(block => block + mod10(block)).join('');

test('a correct boleto is accepted and one wrong digit is refused', () => {
  assert.ok(validBarcode(bank));
  assert.equal(barcodeAmountMinor(bank), 100);
  assert.equal(formatBarcode(bank), bank);
  const digits = bank.replace(/\D/g, '');
  for (const position of [3, 12, 25, 32, 40]) {
    const wrong = digits.slice(0, position) + ((Number(digits[position]) + 1) % 10) + digits.slice(position + 1);
    assert.equal(validBarcode(wrong), false, `position ${position}`);
  }
  for (const nonsense of ['', '123', null, '1'.repeat(47), digits.slice(1)]) assert.equal(validBarcode(nonsense), false);
});

test('utility slips of 48 digits are checked too', () => {
  assert.equal(utility.length, 48);
  assert.ok(validBarcode(utility));
  assert.equal(barcodeAmountMinor(utility), 18742);
  assert.equal(validBarcode(utility.slice(0, 20) + ((Number(utility[20]) + 1) % 10) + utility.slice(21)), false);
});
