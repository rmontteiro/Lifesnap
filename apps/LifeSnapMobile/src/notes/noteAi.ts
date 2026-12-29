import type { NoteDraft, RecordForAnalysis } from '../api';
import { CaptureError, serverLimitMessage } from '../capture/recordPayload';
import type { LocalRecord } from '../records/localRecords';
import { isSubscriptionRequired } from '../serverErrors';
import { t } from '../i18n';

/** The draft plus the little the AI needs to know about the item: its title, date and time. */
export function noteDraft(content: RecordForAnalysis, record: LocalRecord): NoteDraft {
  const event = { title: record.title, dueDate: record.dueDate, dueTime: record.dueTime ?? null };
  if (content.kind === 'text') return { kind: 'text', text: content.text, event };
  if (content.kind === 'audio') return { kind: 'audio', mimeType: content.mimeType, dataBase64: content.dataBase64, event };
  throw new Error(t('A observação deve ser texto ou áudio.'));
}

/** Why the AI did not help, in the person's words. Writing the note by hand always works. */
export function noteAiProblem(error: unknown): { message: string; seePlans?: boolean } {
  if (isSubscriptionRequired(error)) {
    return { message: t('Sua conta está sem plano ativo para usar a IA. Você pode escrever e salvar a observação sem ela.'), seePlans: true };
  }
  if (error instanceof CaptureError) return { message: error.message };
  const limit = serverLimitMessage(error);
  if (limit) return { message: limit, seePlans: (error as { details?: { reason?: string } }).details?.reason === 'monthly-limit' };
  return { message: t('A IA não está disponível agora. Você pode escrever e salvar a observação sem ela.') };
}
