const test = require('node:test');
const assert = require('node:assert/strict');
const { findFreeTime, MINUTE } = require('../dist/index.js');

const at = (h, m = 0, d = 1) => Date.UTC(2027, 0, d, h, m);
const span = (a, b) => ({ from: a, to: b });

test('no suggested time crosses a busy block of anyone', () => {
  const people = [
    { uid: 'a', blocks: [span(at(9), at(10, 30)), span(at(13), at(14))] },
    { uid: 'b', blocks: [span(at(10), at(12)), span(at(9, 0, 2), at(18, 0, 2))] },
  ];
  const windows = [span(at(9), at(18)), span(at(9, 0, 2), at(18, 0, 2))];
  const { slots } = findFreeTime(windows, 60, people);
  assert.deepEqual(slots.map(s => s.from), [at(12), at(14), at(15)]);
  for (const s of slots) for (const b of people.flatMap(p => p.blocks)) assert.ok(s.to <= b.from || s.from >= b.to);
});

test('starts fall on quarter hours and every day gets a turn', () => {
  const windows = [1, 2, 3].map(d => span(at(8, 0, d), at(20, 0, d)));
  const { slots } = findFreeTime(windows, 30, [{ uid: 'a', blocks: [span(at(7), at(8, 7))] }]);
  assert.equal(slots[0].from, at(8, 15));
  assert.equal(new Set(slots.map(s => new Date(s.from).getUTCDate())).size, 3);
});

test('without room it shows a shorter time and the time with fewest people busy', () => {
  const found = findFreeTime([span(at(9), at(11))], 90, [
    { uid: 'a', blocks: [span(at(9, 45), at(11))] },
    { uid: 'b', blocks: [span(at(10, 30), at(11))] },
  ]);
  assert.deepEqual(found.slots, []);
  assert.equal(found.shorter.to - found.shorter.from, 45 * MINUTE);
  assert.deepEqual(found.fewestBusy, { from: at(9), to: at(10, 30), busy: ['a'] });
});
