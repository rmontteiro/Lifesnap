import { FieldValue, type Firestore } from 'firebase-admin/firestore';

/**
 * Usage measurement, only for who agreed to it. The phone sends days, never content: which days the
 * app was opened and the first day something was read, saved or shared with the family. One
 * document per account (usage/{uid}), so deleting the account erases it. The daily summary keeps
 * only totals, in stats/usage.
 */

export class UsageError extends Error {}

export const MAX_DAYS = 60;
/** A phone that stopped sending is forgotten after this long. */
export const KEEP_DAYS = 180;

export interface UsageReport {
  /** Random number of the installation: the same phone with two accounts counts once. */
  iid: string;
  /** Day of the first use; null for who already used the app before measuring existed. */
  firstDay: string | null;
  days: string[];
  readDay: string | null;
  saveDay: string | null;
  inviteDay: string | null;
  /** In a family with at least one other person. */
  inFamily: boolean;
}

const isDay = (v: unknown): v is string => typeof v === 'string' && /^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v);
const dayOrNull = (v: unknown): string | null => {
  if (v === null || v === undefined) return null;
  if (!isDay(v)) throw new UsageError('Invalid day.');
  return v;
};

export function parseUsage(data: unknown): UsageReport {
  const d = (data ?? {}) as Record<string, unknown>;
  if (typeof d.iid !== 'string' || !/^[a-z0-9]{8,40}$/.test(d.iid)) throw new UsageError('Invalid installation.');
  if (!Array.isArray(d.days) || d.days.length > MAX_DAYS || !d.days.every(isDay)) throw new UsageError('Invalid days.');
  return {
    iid: d.iid,
    firstDay: dayOrNull(d.firstDay),
    days: [...new Set(d.days as string[])].sort(),
    readDay: dayOrNull(d.readDay),
    saveDay: dayOrNull(d.saveDay),
    inviteDay: dayOrNull(d.inviteDay),
    inFamily: d.inFamily === true
  };
}

export async function saveUsage(args: { db: Firestore; uid: string; data: unknown }): Promise<void> {
  const ref = args.db.doc(`usage/${args.uid}`);
  if ((args.data as { erase?: unknown } | null)?.erase === true) {
    await ref.delete();
    return;
  }
  await ref.set({ ...parseUsage(args.data), updatedAt: FieldValue.serverTimestamp() });
}

const addDays = (day: string, count: number) => new Date(Date.parse(`${day}T12:00:00Z`) + count * 86400000).toISOString().slice(0, 10);

const earliest = (a: string | null, b: string | null) => (a && b ? (a < b ? a : b) : a ?? b);

export interface Rate { people: number; of: number; percent: number | null }
export interface UsageSummary {
  day: string;
  installations: number;
  activeLast7Days: number;
  readFirstDay: Rate;
  returnedDay1: Rate;
  returnedDay7: Rate;
  returnedDay30: Rate;
  inFamilyAfter30Days: Rate;
  invitedSomeone: number;
}

/** The measures of the review (first reading, return, family), from all the reports. */
export function summarize(reports: UsageReport[], today: string): UsageSummary {
  const byPhone = new Map<string, UsageReport>();
  for (const r of reports) {
    const seen = byPhone.get(r.iid);
    byPhone.set(r.iid, seen ? {
      iid: r.iid,
      firstDay: earliest(seen.firstDay, r.firstDay),
      days: [...new Set([...seen.days, ...r.days])],
      readDay: earliest(seen.readDay, r.readDay),
      saveDay: earliest(seen.saveDay, r.saveDay),
      inviteDay: earliest(seen.inviteDay, r.inviteDay),
      inFamily: seen.inFamily || r.inFamily
    } : r);
  }
  const all = [...byPhone.values()];
  /** Only who started long enough ago for the day in question to be over. */
  const rate = (age: number, did: (r: UsageReport, firstDay: string) => boolean): Rate => {
    const group = all.filter(r => r.firstDay !== null && addDays(r.firstDay, age) < today);
    const people = group.filter(r => did(r, r.firstDay as string)).length;
    return { people, of: group.length, percent: group.length ? Math.round((people / group.length) * 100) : null };
  };
  const back = (n: number) => rate(n, (r, first) => r.days.includes(addDays(first, n)));
  const weekAgo = addDays(today, -7);
  return {
    day: today,
    installations: all.length,
    activeLast7Days: all.filter(r => r.days.some(d => d >= weekAgo)).length,
    readFirstDay: rate(0, (r, first) => r.readDay === first),
    returnedDay1: back(1),
    returnedDay7: back(7),
    returnedDay30: back(30),
    inFamilyAfter30Days: rate(30, r => r.inFamily),
    invitedSomeone: all.filter(r => r.inviteDay !== null).length
  };
}

/** Forgets phones that stopped sending and writes the totals to stats/usage. */
export async function summarizeUsage(db: Firestore, now: number, today: string): Promise<UsageSummary> {
  const old = await db.collection('usage').where('updatedAt', '<', new Date(now - KEEP_DAYS * 86400000)).limit(500).get();
  await Promise.all(old.docs.map(d => d.ref.delete()));
  const reports: UsageReport[] = [];
  const snapshot = await db.collection('usage').get();
  for (const doc of snapshot.docs) {
    try {
      reports.push(parseUsage(doc.data()));
    } catch {
      // A document from another version of this format is left out of the totals.
    }
  }
  const summary = summarize(reports, today);
  await db.doc('stats/usage').set({ ...summary, updatedAt: FieldValue.serverTimestamp() });
  return summary;
}
