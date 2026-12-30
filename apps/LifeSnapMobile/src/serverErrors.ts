
import { t } from './i18n';/** True when the server refused an AI call because the account has no active plan and no credits. */
export function isSubscriptionRequired(error: unknown): boolean {
  const e = error as { code?: string; details?: { reason?: string } } | null;
  return !!e && ['functions/permission-denied', 'permission-denied'].includes(e.code ?? '') &&
    e.details?.reason === 'subscription-required';
}

/** The AI needs the Google account. */
export class AccountNeededError extends Error {
  constructor() {
    super(t('Entre com sua conta Google para usar a IA.'));
  }
}
