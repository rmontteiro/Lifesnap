/** True when the server refused an AI call because the account has no active plan and no credits. */
export function isSubscriptionRequired(error: unknown): boolean {
  const e = error as { code?: string; details?: { reason?: string } } | null;
  return !!e && ['functions/permission-denied', 'permission-denied'].includes(e.code ?? '') &&
    e.details?.reason === 'subscription-required';
}
