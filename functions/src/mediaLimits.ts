import { PDFDocument } from 'pdf-lib';
import type { ExtractionInput } from './extractor';

/**
 * Size limits approved by Robson on 2026-12-17 so every analysis stays well inside the plan
 * margins: audio up to 5 minutes, PDF up to 10 pages. Checked on the server before any AI call
 * (the app also stops recording at 5:00).
 */
export const MAX_AUDIO_SECONDS = 5 * 60;
export const MAX_PDF_PAGES = 10;

export type MediaLimitReason = 'audio-too-long' | 'pdf-too-long' | 'unreadable-file';

export class MediaLimitError extends Error {
  constructor(readonly reason: MediaLimitReason, message: string) {
    super(message);
  }
}

/** Duration in seconds read from the file's own headers, or null when it cannot be read. */
export async function audioDurationSeconds(bytes: Buffer, mimeType: string): Promise<number | null> {
  try {
    // music-metadata is an ES module; Node 22 loads it from CommonJS with require().
    const { parseBuffer } = await import('music-metadata');
    const meta = await parseBuffer(new Uint8Array(bytes), { mimeType, size: bytes.length }, { duration: true, skipCovers: true });
    const seconds = meta.format.duration;
    return typeof seconds === 'number' && Number.isFinite(seconds) ? seconds : null;
  } catch {
    return null;
  }
}

export async function pdfPageCount(bytes: Buffer): Promise<number | null> {
  try {
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
    return doc.getPageCount();
  } catch {
    return null;
  }
}

export async function enforceMediaLimits(input: ExtractionInput): Promise<void> {
  if (input.kind !== 'file') return;
  if (input.mimeType.startsWith('audio/')) {
    const seconds = await audioDurationSeconds(input.bytes, input.mimeType);
    if (seconds === null) throw new MediaLimitError('unreadable-file', 'Could not read the audio length.');
    if (seconds > MAX_AUDIO_SECONDS + 1) throw new MediaLimitError('audio-too-long', 'Audio is limited to 5 minutes.');
  } else if (input.mimeType === 'application/pdf') {
    const pages = await pdfPageCount(input.bytes);
    if (pages === null) throw new MediaLimitError('unreadable-file', 'Could not open the PDF. It may be protected by a password.');
    if (pages > MAX_PDF_PAGES) throw new MediaLimitError('pdf-too-long', 'PDF is limited to 10 pages.');
  }
}
