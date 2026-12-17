import type { Product, ProductSubscription, Purchase } from 'react-native-iap';

/**
 * Pure helpers for the Google Play subscription flow. The native calls live in
 * SubscriptionScreen; the server (verifyPlaySubscription) is the only one that grants access.
 */

/**
 * Plans created in the Play Console (ids must match functions/src/plans.ts). Prices come from
 * the Play Store at runtime; the allowances here are only for display.
 */
export const PLAN_INFO: Record<string, { name: string; monthly: string; perks: string }> = {
  lifesnap_basic: { name: 'Basic', monthly: '100 análises por mês', perks: 'Registros e agenda' },
  lifesnap_pleno: { name: 'Pleno', monthly: '300 análises por mês', perks: 'Tudo do Basic, resumo mensal e lembretes' },
  lifesnap_gold: { name: 'Gold', monthly: '750 análises por mês', perks: 'Tudo do Pleno, exportação e prioridade' },
  lifesnap_familia: { name: 'Família', monthly: '750 análises por mês para até 4 pessoas', perks: '+150 análises por membro extra' },
};
export const SUBSCRIPTION_SKUS = Object.keys(PLAN_INFO);

/** One-time pay-as-you-go packs and the analyses each one adds. */
export const CREDIT_PACKS: Record<string, number> = { lifesnap_avulsa_1: 1, lifesnap_avulsa_10: 10 };
export const CREDIT_SKUS = Object.keys(CREDIT_PACKS);

export const PLAN_NAMES: Record<string, string> = {
  basic: 'Basic', pleno: 'Pleno', gold: 'Gold', familia: 'Família', reviewer: 'Acesso de revisão',
};

export interface CreditPackOption {
  sku: string;
  credits: number;
  displayPrice: string;
}

/** Pay-as-you-go packs that the Play Store returned, smallest first. */
export function creditPacks(products: Array<Product | ProductSubscription> | null | undefined): CreditPackOption[] {
  return (products ?? [])
    .filter(p => CREDIT_PACKS[p.id] && (p as { type?: string }).type !== 'subs')
    .map(p => ({ sku: p.id, credits: CREDIT_PACKS[p.id], displayPrice: p.displayPrice }))
    .sort((a, b) => a.credits - b.credits);
}

/** Request for a one-time pack. */
export function creditRequest(sku: string) {
  return { type: 'in-app' as const, request: { google: { skus: [sku] } } };
}

export const isCreditPurchase = (p: Purchase) => !!CREDIT_PACKS[p.productId];

export interface PlanOption {
  sku: string;
  offerToken: string;
  displayPrice: string;
  title: string;
}

/**
 * Picks the offer to show for a subscription product. A Play subscription has one base plan and
 * optional offers (free trial, discount); the offer with the most specific id is preferred, so a
 * trial configured in the Play Console is used automatically.
 */
export function pickPlan(product: Product | ProductSubscription | null | undefined): PlanOption | null {
  if (!product || (product as ProductSubscription).type !== 'subs' || product.platform !== 'android') return null;
  const offers = ((product as ProductSubscription).subscriptionOffers ?? []).filter(o => !!o.offerTokenAndroid);
  if (offers.length === 0) return null;
  const withOffer = offers.find(o => o.id && o.id !== o.basePlanIdAndroid);
  const chosen = withOffer ?? offers[0];
  return {
    sku: product.id,
    offerToken: chosen.offerTokenAndroid as string,
    displayPrice: chosen.displayPrice || product.displayPrice,
    title: product.title,
  };
}

/** Purchases that the server should verify: completed, with a token, for one of our products. */
export function purchasesToVerify(purchases: Purchase[], skus: string[] = [...SUBSCRIPTION_SKUS, ...CREDIT_SKUS]): Purchase[] {
  const seen = new Set<string>();
  return purchases.filter(p => {
    const token = p.purchaseToken;
    if (!token || p.purchaseState !== 'purchased' || !skus.includes(p.productId) || seen.has(token)) return false;
    seen.add(token);
    return true;
  });
}

/** The request for requestPurchase. */
export function subscriptionRequest(plan: PlanOption) {
  return {
    type: 'subs' as const,
    request: { google: { skus: [plan.sku], subscriptionOffers: [{ sku: plan.sku, offerToken: plan.offerToken }] } },
  };
}
