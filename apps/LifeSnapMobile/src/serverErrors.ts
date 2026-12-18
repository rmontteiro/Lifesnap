/** True when the server refused an AI call because there is no active subscription. */
export function isSubscriptionRequired(error: unknown): boolean {
  const e = error as { code?: string; details?: { reason?: string } } | null;
  const reason = e?.details?.reason;
  return !!e && ['functions/permission-denied', 'permission-denied', 'functions/resource-exhausted', 'resource-exhausted'].includes(e.code ?? '') &&
    (reason === 'subscription-required' || reason === 'monthly-limit');
}
