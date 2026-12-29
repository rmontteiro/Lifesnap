import type { ExtractionV1 } from '@lifesnap/shared';
import type { DemoMember, RecordForAnalysis } from '../api';
import { AccountNeededError, isSubscriptionRequired } from '../serverErrors';
import { serverLimitMessage } from '../capture/recordPayload';
import { t } from '../i18n';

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

export type AiUnavailable = {
  reason: 'subscription' | 'limit' | 'offline' | 'free-limit' | 'account';
  message: string;
  /** The person can solve it in the subscription screen (plan, access code or extra analyses). */
  seePlans?: boolean;
  /** Sending the same record again can work (a file over the limits never will). */
  canRetry?: boolean;
  /** Signing in with Google solves it. */
  signIn?: boolean;
};

/** Refusals about the plan, not about the file. */
const PLAN_LIMITS = ['monthly-limit', 'family-full', 'free-unavailable'];

/** Explains, in the person's words, why the AI did not fill the fields. */
export function aiUnavailable(error: unknown): AiUnavailable {
  if (isSubscriptionRequired(error)) {
    return {
      reason: 'subscription',
      message: t('A IA não leu este registro porque sua conta está sem plano ativo. Ative um plano ou um código de acesso, ou preencha os campos abaixo.'),
      seePlans: true,
      canRetry: true,
    };
  }
  if (error instanceof AccountNeededError) {
    return { reason: 'account', message: t('{0} Ou preencha os campos abaixo.', error.message), signIn: true, canRetry: true };
  }
  const details = (error as { details?: { reason?: string } } | null)?.details;
  if (details?.reason === 'free-limit') {
    return {
      reason: 'free-limit',
      message: t('{0} Preencher à mão, a agenda e os avisos continuam grátis.', serverLimitMessage(error)),
      seePlans: true,
      canRetry: true,
    };
  }
  const limit = serverLimitMessage(error);
  if (limit) {
    const plan = PLAN_LIMITS.includes((error as { details?: { reason?: string } }).details?.reason ?? '');
    return { reason: 'limit', message: t('{0} Ou preencha os campos abaixo.', limit), seePlans: plan, canRetry: plan };
  }
  return { reason: 'offline', message: t('A IA não está disponível agora. Preencha os campos abaixo; o registro fica salvo no celular.'), canRetry: true };
}

/** The signed-in person first (records are kept on this phone), then any family members the server knows. */
export function reviewMembers(self: { uid: string; displayName?: string | null }, fromServer: DemoMember[]): DemoMember[] {
  const me: DemoMember = { uid: self.uid, role: 'owner', displayName: self.displayName?.trim() || t('Eu') };
  return [me, ...fromServer.filter(m => m.uid !== self.uid)];
}
