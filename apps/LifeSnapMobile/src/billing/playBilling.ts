import type { Product, ProductSubscription, Purchase } from 'react-native-iap';
import { t } from '../i18n';

/**
 * Pure helpers for the Google Play subscription flow. The native calls live in
 * SubscriptionScreen; the server (verifyPlaySubscription) is the only one that grants access.
 */

/**
 * Plans created in the Play Console (ids must match functions/src/plans.ts). Prices come from
 * the Play Store at runtime; the allowances here are only for display.
 */
export const PLAN_INFO: Record<string, { name: string; monthly: string }> = {
  lifesnap_basic: { name: 'Basic', monthly: t('100 análises por mês') },
  lifesnap_pleno: { name: 'Pleno', monthly: t('300 análises por mês') },
  lifesnap_gold: { name: 'Gold', monthly: t('750 análises por mês') },
  lifesnap_familia: { name: t('Família'), monthly: t('750 análises por mês para até 4 pessoas') },
};
export const SUBSCRIPTION_SKUS = Object.keys(PLAN_INFO);

/**
 * Plans offered for sale. Família stays out until invites are tested on real phones and Robson decides: whoever already has it
 * keeps it (and can restore it), because SUBSCRIPTION_SKUS still includes it.
 */
export const SKUS_FOR_SALE = SUBSCRIPTION_SKUS.filter(sku => sku !== 'lifesnap_familia');

/** Aptoide has no automatic renewal yet: there a plan is a one-time purchase worth 30 days. */
export const PASS_PLANS: Record<string, string> = {
  lifesnap_basic_30d: 'lifesnap_basic', lifesnap_pleno_30d: 'lifesnap_pleno', lifesnap_gold_30d: 'lifesnap_gold',
};
export const PASS_SKUS = Object.keys(PASS_PLANS);

/** One-time pay-as-you-go packs and the analyses each one adds. */
export const CREDIT_PACKS: Record<string, number> = { lifesnap_avulsa_1: 1, lifesnap_avulsa_10: 10 };
export const CREDIT_SKUS = Object.keys(CREDIT_PACKS);

export const PLAN_NAMES: Record<string, string> = {
  basic: 'Basic', pleno: 'Pleno', gold: 'Gold', familia: t('Família'), reviewer: t('Acesso de revisão'),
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

/** 30-day plans that Aptoide returned, in the order they are sold. */
export function passPlans(products: Array<Product | ProductSubscription> | null | undefined): PlanOption[] {
  return PASS_SKUS.flatMap(sku => {
    const product = (products ?? []).find(p => p.id === sku);
    if (!product) return [];
    return [{ sku: PASS_PLANS[sku], passSku: sku, offerToken: '', displayPrice: product.displayPrice, title: product.title, period: t('por 30 dias'), trialDays: null }];
  });
}

/** Request for a one-time pack. */
export function creditRequest(sku: string) {
  return { type: 'in-app' as const, request: { google: { skus: [sku] } } };
}

export const isCreditPurchase = (p: Purchase) => !!CREDIT_PACKS[p.productId];

export interface PlanOption {
  sku: string;
  /** The product to buy when the plan is sold as a 30-day pass. */
  passSku?: string;
  offerToken: string;
  /** What is charged on every renewal, never the price of the trial. */
  displayPrice: string;
  title: string;
  /** "por mês", "por ano"; null when Play does not say. */
  period: string | null;
  /** Days of free trial in the chosen offer; null when it has none. */
  trialDays: number | null;
}

/** Days in an ISO 8601 period (P7D, P1W, P1M). */
function periodDays(iso: string | null | undefined): number | null {
  const m = /^P(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?$/.exec(iso ?? '');
  if (!m) return null;
  const days = Number(m[1] ?? 0) * 30 + Number(m[2] ?? 0) * 7 + Number(m[3] ?? 0);
  return days > 0 ? days : null;
}

const PERIOD_LABELS: Record<string, string> = {
  P1W: t('por semana'), P1M: t('por mês'), P3M: t('a cada 3 meses'), P6M: t('a cada 6 meses'), P1Y: t('por ano'),
};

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
  const phases = chosen.pricingPhasesAndroid?.pricingPhaseList ?? [];
  const renewal = phases[phases.length - 1];
  const trial = phases.find(phase => Number(phase.priceAmountMicros) === 0);
  const trialDays = trial ? periodDays(trial.billingPeriod) : null;
  const basePlan = offers.find(o => o.id === o.basePlanIdAndroid);
  return {
    sku: product.id,
    offerToken: chosen.offerTokenAndroid as string,
    displayPrice: renewal?.formattedPrice || basePlan?.displayPrice || chosen.displayPrice || product.displayPrice,
    title: product.title,
    period: PERIOD_LABELS[renewal?.billingPeriod ?? ''] ?? null,
    trialDays: trial && trialDays ? trialDays * Math.max(1, trial.billingCycleCount) : null,
  };
}

/** Purchases that the server should verify: completed, with a token, for one of our products. */
export function purchasesToVerify(purchases: Purchase[], skus: string[] = [...SUBSCRIPTION_SKUS, ...PASS_SKUS, ...CREDIT_SKUS]): Purchase[] {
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
