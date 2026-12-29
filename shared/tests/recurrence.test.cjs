const test = require('node:test');
const assert = require('node:assert/strict');
const { parseRule, formatRule, occurrences, countBefore, seriesLast, FOREVER } = require('../dist/index.js');

const year = (rule, start) => occurrences(rule, start, '2027-01-01', '2027-12-31');

test('rules are read back as written and bad text is refused', () => {
  const rule = 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;UNTIL=20270630';
  assert.equal(formatRule(parseRule(rule)), rule);
  for (const bad of ['', 'FREQ=HOURLY', 'every monday', null]) assert.equal(parseRule(bad), null);
});

test('months without the day are skipped, and "last day" never is', () => {
  assert.deepEqual(year('FREQ=MONTHLY', '2027-01-31').slice(0, 3), ['2027-01-31', '2027-03-31', '2027-05-31']);
  assert.deepEqual(year('FREQ=MONTHLY;BYMONTHDAY=-1', '2027-01-31').slice(0, 3), ['2027-01-31', '2027-02-28', '2027-03-31']);
  assert.deepEqual(occurrences('FREQ=YEARLY', '2028-02-29', '2028-01-01', '2033-01-01'), ['2028-02-29', '2032-02-29']);
});

test('weekly days, nth weekday, counts and ends', () => {
  assert.deepEqual(occurrences('FREQ=WEEKLY;BYDAY=MO,WE;COUNT=3', '2027-01-04', '2027-01-01', '2027-12-31'),
    ['2027-01-04', '2027-01-06', '2027-01-11']);
  assert.deepEqual(year('FREQ=MONTHLY;BYDAY=2TU', '2027-01-12').slice(0, 2), ['2027-01-12', '2027-02-09']);
  assert.equal(countBefore('FREQ=DAILY', '2027-01-01', '2027-01-04'), 3);
  assert.equal(seriesLast('FREQ=DAILY;COUNT=3', '2027-01-01'), '2027-01-03');
  assert.equal(seriesLast('FREQ=DAILY', '2027-01-01'), FOREVER);
});
