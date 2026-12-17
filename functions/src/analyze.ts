import { MAX_TEXT_CHARS, SUPPORTED_MIME_TYPES, type ExtractionInput } from './extractor';

/**
 * Input validation for analyzeRecord: the only call where record content leaves the phone.
 * The server analyzes it with the AI and returns the result; it does not store the content.
 */

export const RECORD_KINDS = ['photo', 'audio', 'document', 'text', 'manual'] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];

/** Callable requests are capped around 10 MB; base64 adds a third, so files stay at 7 MB. */
export const MAX_RECORD_BYTES = 7 * 1024 * 1024;

const MIME_BY_KIND: Record<'photo' | 'audio' | 'document', (mime: string) => boolean> = {
  photo: mime => mime.startsWith('image/'),
  audio: mime => mime.startsWith('audio/'),
  document: mime => mime === 'application/pdf' || mime.startsWith('image/')
};

export class InvalidRecordError extends Error {}

const MANUAL_FIELDS: Record<string, string> = {
  title: 'Título',
  category: 'Categoria',
  dueDate: 'Data',
  amount: 'Valor',
  person: 'Pessoa',
  action: 'Ação',
  notes: 'Observações'
};

/** Turns the typed form into plain text so the AI can check and complete it like any other record. */
export function manualFormToText(fields: unknown): string {
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) throw new InvalidRecordError('Manual fields must be an object.');
  const lines: string[] = [];
  for (const [key, label] of Object.entries(MANUAL_FIELDS)) {
    const value = (fields as Record<string, unknown>)[key];
    if (value === undefined || value === null || value === '') continue;
    if (typeof value !== 'string' && typeof value !== 'number') throw new InvalidRecordError(`Field ${key} must be text.`);
    lines.push(`${label}: ${String(value).trim()}`);
  }
  if (lines.length === 0) throw new InvalidRecordError('Fill in at least one field.');
  return lines.join('\n');
}

export function parseRecordInput(data: unknown): { kind: RecordKind; input: ExtractionInput } {
  if (!data || typeof data !== 'object') throw new InvalidRecordError('Missing record.');
  const d = data as Record<string, unknown>;
  const kind = d.kind as RecordKind;
  if (!RECORD_KINDS.includes(kind)) throw new InvalidRecordError('Unknown record kind.');

  if (kind === 'text' || kind === 'manual') {
    const text = kind === 'manual' ? manualFormToText(d.fields) : d.text;
    if (typeof text !== 'string' || !text.trim()) throw new InvalidRecordError('Text is required.');
    if (text.length > MAX_TEXT_CHARS) throw new InvalidRecordError(`Text is limited to ${MAX_TEXT_CHARS} characters.`);
    return { kind, input: { kind: 'text', text } };
  }

  const mimeType = typeof d.mimeType === 'string' ? d.mimeType.toLowerCase().trim() : '';
  if (!SUPPORTED_MIME_TYPES.has(mimeType) || !MIME_BY_KIND[kind](mimeType)) throw new InvalidRecordError('Unsupported file type.');
  if (typeof d.dataBase64 !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(d.dataBase64)) throw new InvalidRecordError('File data must be base64.');
  if (d.dataBase64.length > Math.ceil(MAX_RECORD_BYTES / 3) * 4) throw new InvalidRecordError('File is too large.');
  const bytes = Buffer.from(d.dataBase64, 'base64');
  if (bytes.length === 0) throw new InvalidRecordError('File is empty.');
  return { kind, input: { kind: 'file', bytes, mimeType } };
}

/** Day key in Brazil time, for the per-user daily AI quota. */
export const quotaDay = (now: number) => new Date(now).toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
