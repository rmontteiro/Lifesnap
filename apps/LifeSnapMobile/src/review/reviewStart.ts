import type { ExtractionV1 } from '@lifesnap/shared';
import type { DemoMember, RecordForAnalysis } from '../api';
import { isSubscriptionRequired } from '../serverErrors';
import { serverLimitMessage } from '../capture/recordPayload';

/**
 * What the Review screen starts from when the AI cannot answer (server offline, no subscription,
 * daily limit). The person can always fill the record by hand: the AI only suggests.
 */
export function manualExtraction(record?: RecordForAnalysis): ExtractionV1 {
  const missing = { value: null, uncertainty: 'missing' as const };
  let title: ExtractionV1['title'] = missing;
  if (record?.kind === 'text') {
    const firstLine = record.text.split('\n').map(l => l.trim()).find(Boolean) ?? '';
    if (firstLine) title = { value: firstLine.slice(0, 120), uncertainty: 'low' };
  } else if (record?.kind === 'manual' && record.fields.title?.trim()) {
    title = { value: record.fields.title.trim().slice(0, 120), uncertainty: 'low' };
  }
  return {
    schemaVersion: 1,
    category: { value: 'other', uncertainty: 'low' },
    title,
    dueDate: missing,
    amountMinor: missing,
    currency: missing,
    assigneeHint: missing,
    action: missing,
  };
}

export type AiUnavailable = { reason: 'subscription' | 'limit' | 'offline'; message: string };

/** Explains, in the person's words, why the AI did not fill the fields. */
export function aiUnavailable(error: unknown): AiUnavailable {
  if (isSubscriptionRequired(error)) {
    return { reason: 'subscription', message: 'A leitura por IA faz parte da assinatura. Preencha os campos abaixo ou assine para a IA preencher.' };
  }
  const limit = serverLimitMessage(error);
  if (limit) return { reason: 'limit', message: `${limit} Preencha os campos abaixo.` };
  return { reason: 'offline', message: 'A IA não está disponível agora. Preencha os campos abaixo; o registro fica salvo no celular.' };
}

/** The signed-in person first (records are kept on this phone), then any family members the server knows. */
export function reviewMembers(self: { uid: string; displayName?: string | null }, fromServer: DemoMember[]): DemoMember[] {
  const me: DemoMember = { uid: self.uid, role: 'owner', displayName: self.displayName?.trim() || 'Eu' };
  return [me, ...fromServer.filter(m => m.uid !== self.uid)];
}
