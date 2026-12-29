import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { applyOrder, rankSlotsWithGemini, validZone } = require('../functions/lib/slotRanking.js');

const slots = [1, 2, 3].map(h => ({ from: h * 36e5, to: h * 36e5 + 18e5 }));

test('the AI can only reorder the free times it was given', () => {
  const answer = JSON.stringify({ order: [{ index: 2, why: 'mais tarde' }, { index: 9, why: 'inventado' }, { index: 2 }] });
  const ranked = applyOrder(slots, answer);
  assert.deepEqual(ranked.map(s => s.from), [slots[2], slots[0], slots[1]].map(s => s.from));
  assert.equal(ranked[0].why, 'mais tarde');
  assert.deepEqual(applyOrder(slots, 'não é json'), slots);
});

test('only the free times and the preference are sent', async () => {
  const calls = [];
  const client = { models: { generateContent: async request => { calls.push(request); return { text: '{"order":[]}', usageMetadata: { promptTokenCount: 5 } }; } } };
  const result = await rankSlotsWithGemini(client, 'm', slots, 'de manhã', validZone('nada/disso'));
  assert.equal(result.usage.input, 5);
  assert.match(calls[0].contents[0].parts[0].text, /Preferência: <<<de manhã>>>/);
});
