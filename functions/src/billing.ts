import { createHash, timingSafeEqual } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { FAMILY_EXTRA_MEMBER_PRODUCT, REVIEWER_PLAN, allowanceFor, planForProduct, type PlanId } from './plans';

/**
 * Subscription entitlement backed by Google Play Billing.
 *
 * The app buys the subscription with Google Play and sends the purchase token here.
 * The server asks Google Play (Android Publisher API, subscriptionsv2) whether the token
 * is valid, acknowledges it, and stores the entitlement under users/{uid}/billing/subscription.
 * Real-time developer notifications (Pub/Sub) keep it current after renewals, cancellations
 * and refunds. Nothing on the client can grant itself access: those documents are backend-only.
 */

export const ANDROID_PUBLISHER_SCOPE = 'https://www.googleapis.com/auth/androidpublisher';
const API_BASE = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications';

/** The parts of a SubscriptionPurchaseV2 that this module reads. */
export interface PlaySubscriptionV2 {
  subscriptionState?: string;
  acknowledgementState?: string;
  linkedPurchaseToken?: string;
  testPurchase?: unknown;
  lineItems?: { productId?: string; expiryTime?: string }[];
}

/** The parts of a ProductPurchase (one-time product) that this module reads. */
export interface PlayProductPurchase {
  /** 0 purchased, 1 canceled, 2 pending. */
  purchaseState?: number;
  /** 0 not consumed yet, 1 consumed. */
  consumptionState?: number;
  quantity?: number;
  purchaseType?: number;
}

export interface PlayApi {
  getSubscription(packageName: string, purchaseToken: string): Promise<PlaySubscriptionV2>;
  acknowledge(packageName: string, productId: string, purchaseToken: string): Promise<void>;
  getProductPurchase?(packageName: string, productId: string, purchaseToken: string): Promise<PlayProductPurchase>;
  consumeProduct?(packageName: string, productId: string, purchaseToken: string): Promise<void>;
}

export interface Entitlement {
  entitled: boolean;
  state: string;
  productId: string | null;
  plan: PlanId | null;
  /** Family add-on members bought in the same purchase (Play subscription add-ons). */
  extraMembers: number;
  monthlyQuota: number;
  maxMembers: number;
  expiryTimeMillis: number | null;
  testPurchase: boolean;
  tokenHash: string;
}

export class PlayApiError extends Error {
  constructor(readonly status: number) {
    super(`Google Play API error ${status}`);
  }
}

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** States in which the user keeps access (a canceled plan stays usable until it expires). */
const ENTITLED_STATES = new Set([
  'SUBSCRIPTION_STATE_ACTIVE',
  'SUBSCRIPTION_STATE_IN_GRACE_PERIOD',
  'SUBSCRIPTION_STATE_CANCELED'
]);

export function entitlementFrom(purchase: PlaySubscriptionV2, purchaseToken: string, allowedProducts: Set<string>, now: number): Entitlement {
  const state = purchase.subscriptionState ?? 'SUBSCRIPTION_STATE_UNSPECIFIED';
  const items = (purchase.lineItems ?? []).filter(item => item.productId && allowedProducts.has(item.productId));
  let productId: string | null = null;
  let expiry: number | null = null;
  let extraMembers = 0;
  for (const item of items) {
    const t = item.expiryTime ? Date.parse(item.expiryTime) : NaN;
    if (!Number.isFinite(t)) continue;
    if (item.productId === FAMILY_EXTRA_MEMBER_PRODUCT) {
      if (t > now) extraMembers += 1;
      continue;
    }
    if (planForProduct(item.productId) && (expiry === null || t > expiry)) {
      expiry = t;
      productId = item.productId ?? null;
    }
  }
  const plan = planForProduct(productId);
  if (plan?.id !== 'familia') extraMembers = 0;
  const allowance = plan ? allowanceFor(plan, extraMembers) : { monthlyQuota: 0, maxMembers: 1 };
  const entitled = !!plan && ENTITLED_STATES.has(state) && expiry !== null && expiry > now;
  return {
    entitled,
    state,
    productId,
    plan: plan?.id ?? null,
    extraMembers,
    monthlyQuota: allowance.monthlyQuota,
    maxMembers: allowance.maxMembers,
    expiryTimeMillis: expiry,
    testPurchase: purchase.testPurchase !== undefined && purchase.testPurchase !== null,
    tokenHash: hashToken(purchaseToken)
  };
}

export function isEntitlementActive(data: Record<string, unknown> | undefined, now: number): boolean {
  if (!data || data.entitled !== true) return false;
  const expiry = data.expiryTimeMillis;
  return typeof expiry === 'number' && expiry > now;
}

export const subscriptionDocPath = (uid: string) => `users/${uid}/billing/subscription`;
export const tokenDocPath = (tokenHash: string) => `playPurchaseTokens/${tokenHash}`;

/**
 * Verifies a purchase token with Google Play and links it to `uid`.
 * A token belongs to one account at a time; verifying it from another account (reinstall,
 * new anonymous login) moves the entitlement there and revokes it from the old account.
 */
export async function verifyAndStore(args: {
  db: Firestore;
  play: PlayApi;
  uid: string;
  packageName: string;
  purchaseToken: string;
  allowedProducts: Set<string>;
  now?: number;
}): Promise<Entitlement> {
  const now = args.now ?? Date.now();
  const purchase = await args.play.getSubscription(args.packageName, args.purchaseToken);
  const entitlement = entitlementFrom(purchase, args.purchaseToken, args.allowedProducts, now);
  if (entitlement.entitled && entitlement.productId && purchase.acknowledgementState === 'ACKNOWLEDGEMENT_STATE_PENDING') {
    // Google refunds purchases that are not acknowledged within three days.
    await args.play.acknowledge(args.packageName, entitlement.productId, args.purchaseToken);
  }
  const tokenRef = args.db.doc(tokenDocPath(entitlement.tokenHash));
  const userRef = args.db.doc(subscriptionDocPath(args.uid));
  const linkedHash = purchase.linkedPurchaseToken ? hashToken(purchase.linkedPurchaseToken) : null;
  await args.db.runTransaction(async tx => {
    const token = await tx.get(tokenRef);
    const previousUid = token.exists ? (token.get('uid') as string | undefined) : undefined;
    const linked = linkedHash ? await tx.get(args.db.doc(tokenDocPath(linkedHash))) : null;
    if (previousUid && previousUid !== args.uid) {
      tx.set(args.db.doc(subscriptionDocPath(previousUid)), { entitled: false, state: 'MOVED_TO_OTHER_ACCOUNT', updatedAt: now }, { merge: true });
    }
    if (linked?.exists && linked.get('uid') && linked.get('uid') !== args.uid) {
      tx.set(args.db.doc(subscriptionDocPath(linked.get('uid'))), { entitled: false, state: 'REPLACED', updatedAt: now }, { merge: true });
    }
    tx.set(tokenRef, { uid: args.uid, updatedAt: now });
    tx.set(userRef, { ...entitlement, updatedAt: now });
  });
  return entitlement;
}

/** Refreshes the entitlement of whoever owns `purchaseToken` (used by real-time notifications). */
export async function refreshFromNotification(args: {
  db: Firestore;
  play: PlayApi;
  packageName: string;
  purchaseToken: string;
  allowedProducts: Set<string>;
  now?: number;
}): Promise<boolean> {
  const tokenSnap = await args.db.doc(tokenDocPath(hashToken(args.purchaseToken))).get();
  const uid = tokenSnap.exists ? (tokenSnap.get('uid') as string | undefined) : undefined;
  // A token nobody has verified yet will be linked when the app calls verifyPlaySubscription.
  if (!uid) return false;
  await verifyAndStore({ ...args, uid });
  return true;
}

/** Real Google Play client using the function's service account (application default credentials). */
export function createPlayApi(getAccessToken: () => Promise<string>, fetchImpl: typeof fetch = fetch): PlayApi {
  const request = async (url: string, init: RequestInit = {}) => {
    const token = await getAccessToken();
    const response = await fetchImpl(url, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}` } });
    if (!response.ok) throw new PlayApiError(response.status);
    return response;
  };
  return {
    async getSubscription(packageName, purchaseToken) {
      const url = `${API_BASE}/${encodeURIComponent(packageName)}/purchases/subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}`;
      return (await (await request(url)).json()) as PlaySubscriptionV2;
    },
    async acknowledge(packageName, productId, purchaseToken) {
      const url = `${API_BASE}/${encodeURIComponent(packageName)}/purchases/subscriptions/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}:acknowledge`;
      await request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    },
    async getProductPurchase(packageName, productId, purchaseToken) {
      const url = `${API_BASE}/${encodeURIComponent(packageName)}/purchases/products/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}`;
      return (await (await request(url)).json()) as PlayProductPurchase;
    },
    async consumeProduct(packageName, productId, purchaseToken) {
      const url = `${API_BASE}/${encodeURIComponent(packageName)}/purchases/products/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}:consume`;
      await request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    }
  };
}

// ---------------------------------------------------------------------------
// Reviewer access code
//
// Google Play reviewers cannot pay for a subscription, so the app has a "Tenho um código de
// acesso" link where they type a code given in Play Console (App content › Login details).
// The code lives only in the server secret REVIEWER_ACCESS_CODE; a match grants the AI for a
// limited time to that account. Rotating or emptying the secret turns it off for new redemptions.
// ---------------------------------------------------------------------------
export const REVIEWER_PRODUCT_ID = 'reviewer_access';
export const REVIEWER_STATE = 'REVIEWER_ACCESS';
export const REVIEWER_ACCESS_DAYS = 30;
/** Shorter codes are ignored, so a weak secret cannot be brute-forced. */
export const MIN_REVIEWER_CODE_LENGTH = 16;
/** Wrong attempts allowed per account per day. */
export const MAX_REVIEWER_CODE_ATTEMPTS = 5;

const normalizeCode = (code: string) => code.trim().toUpperCase().replace(/[\s-]/g, '');

/** Constant-time comparison of a typed code with the configured one (case, spaces and dashes ignored). */
export function reviewerCodeMatches(input: unknown, configured: string | null | undefined): boolean {
  if (typeof input !== 'string' || typeof configured !== 'string') return false;
  const expected = normalizeCode(configured);
  if (expected.length < MIN_REVIEWER_CODE_LENGTH || input.length > 256) return false;
  const a = createHash('sha256').update(normalizeCode(input)).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

export class ReviewerCodeError extends Error {
  constructor(readonly reason: 'invalid-code' | 'too-many-attempts' | 'disabled') {
    super(reason);
  }
}

/**
 * Checks the code and, when it matches, grants `uid` the AI until now + REVIEWER_ACCESS_DAYS.
 * An active paid subscription is never replaced. Wrong attempts are counted per account per day.
 */
export async function redeemReviewerCode(args: {
  db: Firestore;
  uid: string;
  code: unknown;
  configuredCode: string | null | undefined;
  day: string;
  now?: number;
}): Promise<{ active: boolean; productId: string | null; expiryTimeMillis: number | null; state: string | null }> {
  const now = args.now ?? Date.now();
  if (!args.configuredCode || normalizeCode(args.configuredCode).length < MIN_REVIEWER_CODE_LENGTH) {
    throw new ReviewerCodeError('disabled');
  }
  const attemptsRef = args.db.doc(`users/${args.uid}/usage/${args.day}`);
  const userRef = args.db.doc(subscriptionDocPath(args.uid));
  return args.db.runTransaction(async tx => {
    const usage = await tx.get(attemptsRef);
    const failures = usage.exists ? Number(usage.get('reviewerCodeFailures') ?? 0) : 0;
    if (failures >= MAX_REVIEWER_CODE_ATTEMPTS) throw new ReviewerCodeError('too-many-attempts');
    if (!reviewerCodeMatches(args.code, args.configuredCode)) {
      tx.set(attemptsRef, { reviewerCodeFailures: failures + 1, updatedAt: now }, { merge: true });
      return null;
    }
    const current = (await tx.get(userRef)).data();
    if (isEntitlementActive(current, now) && current?.productId !== REVIEWER_PRODUCT_ID) {
      return {
        active: true,
        productId: (current?.productId as string | undefined) ?? null,
        expiryTimeMillis: (current?.expiryTimeMillis as number | undefined) ?? null,
        state: (current?.state as string | undefined) ?? null
      };
    }
    const grant = {
      entitled: true,
      state: REVIEWER_STATE,
      productId: REVIEWER_PRODUCT_ID,
      plan: REVIEWER_PLAN.id,
      extraMembers: 0,
      monthlyQuota: REVIEWER_PLAN.monthlyQuota,
      maxMembers: 1,
      expiryTimeMillis: now + REVIEWER_ACCESS_DAYS * 864e5,
      testPurchase: false,
      tokenHash: null,
      updatedAt: now
    };
    tx.set(userRef, grant);
    return { active: true, productId: grant.productId, expiryTimeMillis: grant.expiryTimeMillis, state: grant.state };
  }).then(result => {
    // Thrown outside the transaction so the failed attempt above is committed.
    if (!result) throw new ReviewerCodeError('invalid-code');
    return result;
  });
}

// ---------------------------------------------------------------------------
// Pay-as-you-go credits (one-time Play products)
// ---------------------------------------------------------------------------
export const creditsDocPath = (uid: string) => `users/${uid}/billing/credits`;
export const creditTokenDocPath = (tokenHash: string) => `playCreditTokens/${tokenHash}`;

export class CreditPurchaseError extends Error {
  constructor(readonly reason: 'unknown-product' | 'not-purchased' | 'already-used' | 'unsupported') {
    super(reason);
  }
}

/**
 * Verifies a one-time credit purchase with Google Play, adds its credits to `uid` exactly once
 * (keyed by the token hash) and consumes it so it can be bought again.
 */
export async function verifyAndGrantCredits(args: {
  db: Firestore;
  play: PlayApi;
  uid: string;
  packageName: string;
  productId: string;
  purchaseToken: string;
  creditProducts: Record<string, number>;
  now?: number;
}): Promise<{ granted: number; balance: number }> {
  const now = args.now ?? Date.now();
  const perUnit = args.creditProducts[args.productId];
  if (!perUnit) throw new CreditPurchaseError('unknown-product');
  if (!args.play.getProductPurchase || !args.play.consumeProduct) throw new CreditPurchaseError('unsupported');
  const tokenHash = hashToken(args.purchaseToken);
  const tokenRef = args.db.doc(creditTokenDocPath(tokenHash));
  const creditsRef = args.db.doc(creditsDocPath(args.uid));

  const already = await tokenRef.get();
  if (!already.exists) {
    const purchase = await args.play.getProductPurchase(args.packageName, args.productId, args.purchaseToken);
    if (purchase.purchaseState !== 0) throw new CreditPurchaseError('not-purchased');
    if (purchase.consumptionState === 1) throw new CreditPurchaseError('already-used');
  }
  const quantity = 1;
  const result = await args.db.runTransaction(async tx => {
    const token = await tx.get(tokenRef);
    const credits = await tx.get(creditsRef);
    const balance = credits.exists ? Number(credits.get('balance') ?? 0) : 0;
    if (token.exists) {
      // Already granted (retry or restore): never grant twice, and never to a second account.
      if (token.get('uid') !== args.uid) throw new CreditPurchaseError('already-used');
      return { granted: 0, balance };
    }
    const granted = perUnit * quantity;
    tx.set(tokenRef, { uid: args.uid, productId: args.productId, credits: granted, createdAt: now });
    tx.set(creditsRef, { balance: balance + granted, updatedAt: now }, { merge: true });
    return { granted, balance: balance + granted };
  });
  try {
    await args.play.consumeProduct(args.packageName, args.productId, args.purchaseToken);
  } catch {
    // Credits are already recorded once; the app also consumes the purchase (finishTransaction),
    // and consuming twice is harmless.
  }
  return result;
}
