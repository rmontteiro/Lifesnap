import { createRequire } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const { extractWithGemini, systemPrompt, SYSTEM_PROMPT } = require('../functions/lib/extractor.js');
const { organizeNoteWithGemini, NOTE_SYSTEM_PROMPT } = require('../functions/lib/note.js');
const { rankSlotsWithGemini } = require('../functions/lib/slotRanking.js');
const { parseLang } = require('../functions/lib/lang.js');

const fake = (calls) => ({ models: { generateContent: async (request) => { calls.push(request); return { text: '{}' }; } } });
const input = { kind: 'text', text: 'Dentist on Friday' };

test('an unknown or absent language is Portuguese, as older builds send none', () => {
  assert.equal(parseLang(undefined), 'pt');
  assert.equal(parseLang('fr'), 'pt');
  assert.equal(parseLang('es'), 'es');
});

test('the AI is told to answer in the language of the app', async () => {
  const calls = [];
  await extractWithGemini(fake(calls), 'm', input, '2026-12-29');
  await extractWithGemini(fake(calls), 'm', input, '2026-12-29', 'en');
  await organizeNoteWithGemini(fake(calls), 'm', input, { title: '', dueDate: null, dueTime: null }, '2026-12-29', 'es');
  await rankSlotsWithGemini(fake(calls), 'm', [{ from: 0, to: 1 }], 'morning', 'UTC', 'en');
  assert.equal(calls[0].config.systemInstruction, SYSTEM_PROMPT);
  assert.equal(calls[1].config.systemInstruction, systemPrompt('en'));
  assert.match(calls[1].config.systemInstruction, /em inglês/);
  assert.match(calls[2].config.systemInstruction, /Escreva em espanhol/);
  assert.notEqual(calls[2].config.systemInstruction, NOTE_SYSTEM_PROMPT);
  assert.match(calls[3].contents[0].parts[0].text, /em inglês, por que/);
});
