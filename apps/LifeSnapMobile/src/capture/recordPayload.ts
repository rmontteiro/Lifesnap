import type { RecordForAnalysis } from '../api';
import { t } from '../i18n';

/**
 * Pure helpers that turn what the phone captured into the payload for the server-side AI.
 * The limits mirror functions/src/analyze.ts, so an oversized file is refused on the phone
 * before spending the user's data plan.
 */

export const MAX_FILE_BYTES = 7 * 1024 * 1024;
export const MAX_TEXT_CHARS = 8000;
/** Same limits as the server (functions/src/mediaLimits.ts). */
export const MAX_AUDIO_SECONDS = 5 * 60;
export const MAX_PDF_PAGES = 10;

const LIMIT_MESSAGES: Record<string, string> = {
  'audio-too-long': t('O áudio pode ter até 5 minutos. Grave um recado mais curto.'),
  'pdf-too-long': t('O PDF pode ter até 10 páginas. Envie só as páginas importantes ou tire fotos delas.'),
  'unreadable-file': t('Não conseguimos abrir este arquivo. Se o PDF tiver senha, envie uma foto dele.'),
  'free-limit': t('Suas 5 leituras grátis deste mês acabaram. Elas voltam no dia 1º.'),
  'free-unavailable': t('As leituras grátis estão indisponíveis agora.'),
  'monthly-limit': t('As análises do seu plano neste mês acabaram. Compre análises avulsas ou mude de plano.'),
  'daily-limit': t('Você atingiu o limite de análises de hoje. Tente novamente amanhã.'),
  'family-full': t('A família tem mais pessoas do que o plano cobre. Adicione um membro ao plano.'),
};

/** Portuguese message for a refusal from the server, or null for other errors. */
export function serverLimitMessage(error: unknown): string | null {
  const reason = (error as { details?: { reason?: string } } | null)?.details?.reason;
  return reason ? LIMIT_MESSAGES[reason] ?? null : null;
}

const EXTENSION_MIME: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif',
  pdf: 'application/pdf',
  m4a: 'audio/mp4', mp4: 'audio/mp4', aac: 'audio/aac', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', flac: 'audio/flac',
};

export class CaptureError extends Error {}

/** MIME type from the picker, or guessed from the file name when the picker gives none. */
export function resolveMimeType(reported: string | null | undefined, fileName?: string | null): string | null {
  const clean = (reported ?? '').toLowerCase().split(';')[0].trim();
  if (clean && clean !== 'application/octet-stream') return clean === 'image/jpg' ? 'image/jpeg' : clean;
  const ext = (fileName ?? '').toLowerCase().split('.').pop() ?? '';
  return EXTENSION_MIME[ext] ?? null;
}

export function kindForMime(mime: string): 'photo' | 'audio' | 'document' | null {
  if (mime.startsWith('image/')) return 'photo';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime === 'application/pdf') return 'document';
  return null;
}

/** Approximate decoded size of a base64 string. */
export const base64Bytes = (b64: string) => Math.floor((b64.length * 3) / 4) - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0);

export function fileRecord(args: {
  base64: string | null | undefined;
  mimeType: string | null | undefined;
  fileName?: string | null;
  kind?: 'photo' | 'audio' | 'document';
}): RecordForAnalysis {
  const mime = resolveMimeType(args.mimeType, args.fileName);
  if (!mime) throw new CaptureError(t('Não reconhecemos o tipo deste arquivo. Use foto, PDF ou áudio.'));
  const kind = args.kind ?? kindForMime(mime);
  if (!kind || kindForMime(mime) === null) throw new CaptureError(t('Tipo de arquivo não suportado. Use foto, PDF ou áudio.'));
  const data = (args.base64 ?? '').replace(/\s+/g, '');
  if (!data) throw new CaptureError(t('O arquivo está vazio.'));
  if (base64Bytes(data) > MAX_FILE_BYTES) throw new CaptureError(t('O arquivo passa de 7 MB. Tente uma foto menor ou um áudio mais curto.'));
  return { kind, mimeType: mime, dataBase64: data };
}

export function textRecord(text: string): RecordForAnalysis {
  const trimmed = text.trim();
  if (!trimmed) throw new CaptureError(t('Escreva alguma coisa antes de enviar.'));
  if (trimmed.length > MAX_TEXT_CHARS) throw new CaptureError(t('O texto pode ter até {0} caracteres.', MAX_TEXT_CHARS));
  return { kind: 'text', text: trimmed };
}
