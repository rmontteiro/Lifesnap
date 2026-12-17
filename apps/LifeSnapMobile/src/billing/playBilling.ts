import type { Product, ProductSubscription, Purchase } from 'react-native-iap';

/**
 * Pure helpers for the Google Play subscription flow. The native calls live in
 * SubscriptionScreen; the server (verifyPlaySubscription) is the only one that grants access.
 */

/** Subscription product created in the Play Console. Must match PLAY_SUBSCRIPTION_PRODUCTS on the server. */
export const SUBSCRIPTION_SKUS = ['lifesnap_premium'];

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
export function purchasesToVerify(purchases: Purchase[], skus: string[] = SUBSCRIPTION_SKUS): Purchase[] {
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
