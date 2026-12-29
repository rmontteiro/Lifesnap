import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { parseUsage, summarize, UsageError } = require('../functions/lib/usage.js');

const report = (extra = {}) => ({
  iid: 'abcdefgh1', firstDay: '2027-01-01', days: ['2027-01-01'], readDay: null, saveDay: null, inviteDay: null, inFamily: false, ...extra
});

test('only days and the random number of the installation are accepted', () => {
  assert.deepEqual(parseUsage({ ...report(), title: 'Conta de luz', uid: 'x' }), report());
  for (const bad of [null, {}, report({ iid: 'a b' }), report({ days: ['ontem'] }), report({ days: Array(61).fill('2027-01-01') }), report({ readDay: 'sim' })]) {
    assert.throws(() => parseUsage(bad), UsageError);
  }
});

test('return rates count only who started long enough ago, and one phone once', () => {
  const s = summarize([
    report({ days: ['2027-01-01', '2027-01-02', '2027-01-08'], readDay: '2027-01-01' }),
    // The same phone, after signing in with Google.
    report({ days: ['2027-01-31'], inFamily: true, inviteDay: '2027-01-31' }),
    report({ iid: 'abcdefgh2' }),
    report({ iid: 'abcdefgh3', firstDay: '2027-02-09', days: ['2027-02-09'] }),
    report({ iid: 'abcdefgh4', firstDay: null, days: ['2027-02-08'] })
  ], '2027-02-10');
  assert.equal(s.installations, 4);
  assert.equal(s.activeLast7Days, 2);
  assert.deepEqual(s.readFirstDay, { people: 1, of: 3, percent: 33 });
  assert.deepEqual(s.returnedDay1, { people: 1, of: 2, percent: 50 });
  assert.deepEqual(s.returnedDay7, { people: 1, of: 2, percent: 50 });
  assert.deepEqual(s.returnedDay30, { people: 1, of: 2, percent: 50 });
  assert.deepEqual(s.inFamilyAfter30Days, { people: 1, of: 2, percent: 50 });
  assert.equal(s.invitedSomeone, 1);
});
