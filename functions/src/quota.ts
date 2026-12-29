import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { creditsDocPath, isEntitlementActive, subscriptionDocPath } from './billing';
import { quotaMonth } from './plans';

/**
 * Decides who pays for one AI analysis and reserves it atomically:
 *  1. the caller's own plan (monthly allowance), or, for a member of a family whose owner has the
 *     Família plan, the owner's shared allowance;
 *  2. otherwise one of the free readings of the month (only when the app identifies the phone);
 *  3. otherwise one pay-as-you-go credit.
 *
 * Free readings are counted for the account and for the phone, so clearing the app or signing in
 * with another account does not give a new batch. A monthly ceiling for everyone caps the cost.
 * A per-caller daily ceiling stops runaway use (bugs, abuse) whatever the plan.
 */

export type QuotaFailure = 'subscription-required' | 'free-limit' | 'free-unavailable' | 'monthly-limit' | 'daily-limit' | 'family-full';

export class QuotaError extends Error {
  constructor(readonly reason: QuotaFailure) {
    super(reason);
  }
}

export interface Reservation {
  payerUid: string;
  source: 'plan' | 'free' | 'credit' | 'unlimited';
  /** Phone the free reading was counted for. */
  deviceHash?: string;
  month: string;
  day: string;
}

const day = (now: number) => new Date(now).toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
export const monthlyUsagePath = (uid: string, month: string) => `users/${uid}/usageMonthly/${month}`;
export const dailyUsagePath = (uid: string, d: string) => `users/${uid}/usage/${d}`;

export const freeDevicePath = (deviceHash: string, month: string) => `freeDevices/${deviceHash}/months/${month}`;
export const freeStatsPath = (month: string) => `freeStats/${month}`;

export interface FreeAllowance {
  /** Free readings per month for each person and for each phone. */
  limit: number;
  /** Free readings per month for everybody together. */
  ceiling: number;
}

/** The app sends a SHA-256 of an identifier of the phone, never the identifier itself. */
export const parseDeviceHash = (value: unknown): string | undefined =>
  typeof value === 'string' && /^[a-f0-9]{64}$/.test(value) ? value : undefined;

/** How many free readings this account on this phone already used in the month. */
export async function freeReadingsUsed(db: Firestore, uid: string, deviceHash: string, month: string): Promise<number> {
  const [user, device] = await Promise.all([db.doc(monthlyUsagePath(uid, month)).get(), db.doc(freeDevicePath(deviceHash, month)).get()]);
  return Math.max(Number(user.get('freeRequests') ?? 0), Number(device.get('freeRequests') ?? 0));
}

/** Owner of the caller's family when that owner pays the Família plan (members share it). */
async function familySponsor(db: Firestore, uid: string, fid: unknown, now: number): Promise<string | null> {
  if (typeof fid !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(fid)) return null;
  const family = db.doc(`families/${fid}`);
  const [familySnap, memberSnap] = await Promise.all([family.get(), family.collection('members').doc(uid).get()]);
  if (!familySnap.exists || familySnap.get('status') !== 'active') return null;
  if (!memberSnap.exists || memberSnap.get('status') !== 'active') return null;
  const owners = await family.collection('members').where('role', '==', 'owner').where('status', '==', 'active').limit(1).get();
  const ownerUid = owners.docs[0]?.id;
  if (!ownerUid || ownerUid === uid) return null;
  const sub = (await db.doc(subscriptionDocPath(ownerUid)).get()).data();
  if (!isEntitlementActive(sub, now) || sub?.plan !== 'familia') return null;
  const activeMembers = await family.collection('members').where('status', '==', 'active').count().get();
  const maxMembers = Number(sub?.maxMembers ?? 4);
  if (activeMembers.data().count > maxMembers) throw new QuotaError('family-full');
  return ownerUid;
}

export async function reserveAnalysis(args: {
  db: Firestore;
  uid: string;
  fid?: unknown;
  billingEnforced: boolean;
  dailyLimit: number;
  deviceHash?: string;
  free?: FreeAllowance;
  now?: number;
}): Promise<Reservation> {
  const { db, uid } = args;
  const now = args.now ?? Date.now();
  const month = quotaMonth(now);
  const today = day(now);
  const ownSub = (await db.doc(subscriptionDocPath(uid)).get()).data();
  const ownActive = isEntitlementActive(ownSub, now);
  const payerUid = ownActive ? uid : (await familySponsor(db, uid, args.fid, now)) ?? uid;

  return db.runTransaction(async tx => {
    const dailyRef = db.doc(dailyUsagePath(uid, today));
    const subRef = db.doc(subscriptionDocPath(payerUid));
    const monthlyRef = db.doc(monthlyUsagePath(payerUid, month));
    const creditsRef = db.doc(creditsDocPath(uid));
    const freeGiven = args.free && args.deviceHash && args.free.limit > 0 ? { ...args.free, deviceHash: args.deviceHash } : null;
    const ownMonthlyRef = db.doc(monthlyUsagePath(uid, month));
    const deviceRef = freeGiven ? db.doc(freeDevicePath(freeGiven.deviceHash, month)) : null;
    const statsRef = db.doc(freeStatsPath(month));
    const [daily, sub, monthly, credits, ownMonthly, device, stats] = await Promise.all([
      tx.get(dailyRef), tx.get(subRef), tx.get(monthlyRef), tx.get(creditsRef),
      tx.get(ownMonthlyRef), deviceRef ? tx.get(deviceRef) : null, freeGiven ? tx.get(statsRef) : null
    ]);

    const todayCount = daily.exists ? Number(daily.get('aiRequests') ?? 0) : 0;
    if (todayCount >= args.dailyLimit) throw new QuotaError('daily-limit');
    const bumpDaily = () => tx.set(dailyRef, { aiRequests: todayCount + 1, updatedAt: FieldValue.serverTimestamp() }, { merge: true });

    if (!args.billingEnforced) {
      bumpDaily();
      return { payerUid: uid, source: 'unlimited' as const, month, day: today };
    }

    const subData = sub.data();
    const used = monthly.exists ? Number(monthly.get('aiRequests') ?? 0) : 0;
    const quota = Number(subData?.monthlyQuota ?? 0);
    if (isEntitlementActive(subData, now) && used < quota) {
      tx.set(monthlyRef, { aiRequests: used + 1, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      bumpDaily();
      return { payerUid, source: 'plan' as const, month, day: today };
    }

    const userFree = ownMonthly.exists ? Number(ownMonthly.get('freeRequests') ?? 0) : 0;
    const deviceFree = device?.exists ? Number(device.get('freeRequests') ?? 0) : 0;
    const freeLeft = !!freeGiven && Math.max(userFree, deviceFree) < freeGiven.limit;
    const givenToAll = stats?.exists ? Number(stats.get('freeRequests') ?? 0) : 0;
    // A paid plan that ran out of its month is not topped up with free readings.
    const paying = isEntitlementActive(subData, now);
    if (freeGiven && deviceRef && !paying && freeLeft && givenToAll < freeGiven.ceiling) {
      const stamp = FieldValue.serverTimestamp();
      tx.set(ownMonthlyRef, { freeRequests: userFree + 1, updatedAt: stamp }, { merge: true });
      tx.set(deviceRef, { freeRequests: deviceFree + 1, updatedAt: stamp }, { merge: true });
      tx.set(statsRef, { freeRequests: givenToAll + 1, updatedAt: stamp }, { merge: true });
      bumpDaily();
      return { payerUid: uid, source: 'free' as const, month, day: today, deviceHash: freeGiven.deviceHash };
    }

    const balance = credits.exists ? Number(credits.get('balance') ?? 0) : 0;
    if (balance > 0) {
      tx.set(creditsRef, { balance: balance - 1, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      bumpDaily();
      return { payerUid: uid, source: 'credit' as const, month, day: today };
    }
    if (paying) throw new QuotaError('monthly-limit');
    if (!freeGiven) throw new QuotaError('subscription-required');
    throw new QuotaError(freeLeft ? 'free-unavailable' : 'free-limit');
  });
}

/** Gives the analysis back when the AI call failed, so the person is not charged for an error. */
export async function refundAnalysis(db: Firestore, uid: string, r: Reservation): Promise<void> {
  const batch = db.batch();
  batch.set(db.doc(dailyUsagePath(uid, r.day)), { aiRequests: FieldValue.increment(-1) }, { merge: true });
  if (r.source === 'plan') batch.set(db.doc(monthlyUsagePath(r.payerUid, r.month)), { aiRequests: FieldValue.increment(-1) }, { merge: true });
  if (r.source === 'credit') batch.set(db.doc(creditsDocPath(r.payerUid)), { balance: FieldValue.increment(1) }, { merge: true });
  if (r.source === 'free' && r.deviceHash) {
    const back = { freeRequests: FieldValue.increment(-1) };
    batch.set(db.doc(monthlyUsagePath(uid, r.month)), back, { merge: true });
    batch.set(db.doc(freeDevicePath(r.deviceHash, r.month)), back, { merge: true });
    batch.set(db.doc(freeStatsPath(r.month)), back, { merge: true });
  }
  await batch.commit();
}

/** Token counts only (never content), to measure the real cost per kind of record. */
export async function recordTokenUsage(db: Firestore, r: Reservation, kind: string, usage: { input: number; output: number; thoughts: number }): Promise<void> {
  const inc = (n: number) => FieldValue.increment(Number.isFinite(n) ? n : 0);
  await db.doc(`aiUsageStats/${r.month}`).set({
    [kind]: { analyses: inc(1), inputTokens: inc(usage.input), outputTokens: inc(usage.output), thoughtTokens: inc(usage.thoughts) },
    updatedAt: FieldValue.serverTimestamp()
  }, { merge: true });
}
