import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { PDFDocument } from 'pdf-lib';

const require = createRequire(import.meta.url);
const { enforceMediaLimits, audioDurationSeconds, pdfPageCount, MediaLimitError } = require('../functions/lib/mediaLimits.js');

/** Silent mono 8 kHz 8-bit WAV of `seconds` (small enough for tests). */
function wav(seconds) {
  const rate = 8000;
  const data = Buffer.alloc(rate * seconds, 128);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate, 28); h.writeUInt16LE(1, 32); h.writeUInt16LE(8, 34);
  h.write('data', 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

async function pdf(pages) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage();
  return Buffer.from(await doc.save());
}

const reason = r => e => e instanceof MediaLimitError && e.reason === r;

test('reads audio length and PDF pages from the files themselves', async () => {
  assert.equal(Math.round(await audioDurationSeconds(wav(90), 'audio/wav')), 90);
  assert.equal(await pdfPageCount(await pdf(3)), 3);
});

test('audio up to 5 minutes passes; longer audio is refused before the AI', async () => {
  await enforceMediaLimits({ kind: 'file', mimeType: 'audio/wav', bytes: wav(300) });
  await assert.rejects(enforceMediaLimits({ kind: 'file', mimeType: 'audio/wav', bytes: wav(302) }), reason('audio-too-long'));
});

test('PDF up to 10 pages passes; longer or unreadable PDFs are refused', async () => {
  await enforceMediaLimits({ kind: 'file', mimeType: 'application/pdf', bytes: await pdf(10) });
  await assert.rejects(enforceMediaLimits({ kind: 'file', mimeType: 'application/pdf', bytes: await pdf(11) }), reason('pdf-too-long'));
  await assert.rejects(enforceMediaLimits({ kind: 'file', mimeType: 'application/pdf', bytes: Buffer.from('not a pdf') }), reason('unreadable-file'));
  await assert.rejects(enforceMediaLimits({ kind: 'file', mimeType: 'audio/mp4', bytes: Buffer.from('garbage') }), reason('unreadable-file'));
});

test('photos and text have no length check here', async () => {
  await enforceMediaLimits({ kind: 'file', mimeType: 'image/jpeg', bytes: Buffer.from('x') });
  await enforceMediaLimits({ kind: 'text', text: 'oi' });
});
