import type { Firestore } from 'firebase-admin/firestore';
import { REVIEWER_PRODUCT_ID, creditsDocPath, hashToken, isEntitlementActive, subscriptionDocPath } from './billing';
import { APTOIDE_PASSES, CREDIT_PRODUCTS, PASS_DAYS } from './plans';

/**
 * Purchases made in the Aptoide edition of the app, which has no Google Play Billing.
 *
 * Aptoide has no automatic renewal yet, so a plan there is a pass: a one-time purchase that is
 * worth PASS_DAYS days. Packs of extra readings are the same as in Google Play.
 *
 * Order of events, each step safe to repeat:
 *   1. Aptoide confirms the purchase; 2. the purchase is linked to the account; 3. it is consumed
 *   (otherwise Aptoide gives the money back after 48 hours); 4. the plan or the credits are granted.
 * Nothing is granted for a purchase that could still be refunded for not being consumed.
 */
const API_BASE = 'https://api.catappult.io/productv2/8.20250505/google/inapp/v3/applications';

export interface AptoidePurchase {
  /** 0 completed, 1 canceled. */
  purchaseState?: number;
  /** 0 not consumed yet, 1 consumed. */
  consumptionState?: number;
  productId?: string;
}

export interface AptoideApi {
  getPurchase(packageName: string, productId: string, purchaseToken: string): Promise<AptoidePurchase>;
  consume(packageName: string, productId: string, purchaseToken: string): Promise<void>;
}

export class AptoideApiError extends Error {
  constructor(readonly status: number) {
    super(`Aptoide API error ${status}`);
  }
}

export class AptoidePurchaseError extends Error {
  constructor(readonly reason: 'unknown-product' | 'not-purchased' | 'already-used' | 'other-plan-active') {
    super(reason);
  }
}

export const PASS_STATE = 'PASS_ACTIVE';
export const aptoidePurchasePath = (tokenHash: string) => `aptoidePurchases/${tokenHash}`;

/** `getApiKey` is read only when consuming: checking a purchase needs no key. */
export function createAptoideApi(getApiKey: () => string, fetchImpl: typeof fetch = fetch): AptoideApi {
  const url = (packageName: string, productId: string, purchaseToken: string) =>
    `${API_BASE}/${encodeURIComponent(packageName)}/purchases/products/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}`;
  const request = async (address: string, init: RequestInit = {}) => {
    const response = await fetchImpl(address, { ...init, signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new AptoideApiError(response.status);
    return response;
  };
  return {
    async getPurchase(...args) {
      return (await (await request(url(...args))).json()) as AptoidePurchase;
    },
    async consume(...args) {
      await request(`${url(...args)}/consume`, { method: 'POST', headers: { 'Api-Key': getApiKey() } });
    }
  };
}

export interface AptoideGrant {
  kind: 'pass' | 'credits';
  /** False when this purchase had already been granted to the same account. */
  granted: boolean;
}

export async function verifyAptoidePurchase(args: {
  db: Firestore;
  aptoide: AptoideApi;
  uid: string;
  packageName: string;
  productId: string;
  purchaseToken: string;
  now?: number;
}): Promise<AptoideGrant> {
  const { db, aptoide, uid, packageName, productId, purchaseToken } = args;
  const now = args.now ?? Date.now();
  const pass = Object.hasOwn(APTOIDE_PASSES, productId) ? APTOIDE_PASSES[productId] : null;
  const credits = Object.hasOwn(CREDIT_PRODUCTS, productId) ? CREDIT_PRODUCTS[productId] : 0;
  if (!pass && !credits) throw new AptoidePurchaseError('unknown-product');
  const kind = pass ? 'pass' : 'credits';
  const tokenHash = hashToken(purchaseToken);
  const purchaseRef = db.doc(aptoidePurchasePath(tokenHash));
  const planRef = db.doc(subscriptionDocPath(uid));
  const creditsRef = db.doc(creditsDocPath(uid));

  const known = await purchaseRef.get();
  if (known.exists) {
    if (known.get('uid') !== uid || known.get('productId') !== productId) throw new AptoidePurchaseError('already-used');
    if (known.get('grantedAt')) return { kind, granted: false };
  }
  const purchase = await aptoide.getPurchase(packageName, productId, purchaseToken);
  if (purchase.purchaseState !== 0 || (purchase.productId && purchase.productId !== productId)) {
    throw new AptoidePurchaseError('not-purchased');
  }
  const consumed = purchase.consumptionState === 1;
  if (consumed && !known.exists) throw new AptoidePurchaseError('already-used');

  await db.runTransaction(async tx => {
    const [link, plan] = [await tx.get(purchaseRef), (await tx.get(planRef)).data()];
    if (link.exists && link.get('uid') !== uid) throw new AptoidePurchaseError('already-used');
    // Not consumed, so Aptoide returns the money: a pass must not erase another plan already paid for.
    const replaceable = plan?.productId === productId || plan?.productId === REVIEWER_PRODUCT_ID;
    if (pass && !consumed && isEntitlementActive(plan, now) && !replaceable) throw new AptoidePurchaseError('other-plan-active');
    if (!link.exists) tx.set(purchaseRef, { uid, productId, createdAt: now });
  });

  if (!consumed) await aptoide.consume(packageName, productId, purchaseToken);

  return db.runTransaction(async tx => {
    const link = await tx.get(purchaseRef);
    const plan = (await tx.get(planRef)).data();
    const balance = Number((await tx.get(creditsRef)).get('balance') ?? 0);
    // The account was deleted, or the same purchase arrived twice at the same time.
    if (link.get('uid') !== uid) throw new AptoidePurchaseError('already-used');
    if (link.get('grantedAt')) return { kind, granted: false } as const;
    if (pass) {
      // Buying the same pass again before it ends adds the days to the ones left.
      const from = plan?.productId === productId && isEntitlementActive(plan, now) ? Number(plan.expiryTimeMillis) : now;
      tx.set(planRef, {
        entitled: true, state: PASS_STATE, productId, plan: pass.id, extraMembers: 0,
        monthlyQuota: pass.monthlyQuota, maxMembers: 1, expiryTimeMillis: from + PASS_DAYS * 864e5,
        testPurchase: false, tokenHash, updatedAt: now
      });
    } else {
      tx.set(creditsRef, { balance: balance + credits, updatedAt: now }, { merge: true });
    }
    tx.update(purchaseRef, { grantedAt: now });
    return { kind, granted: true } as const;
  });
}
