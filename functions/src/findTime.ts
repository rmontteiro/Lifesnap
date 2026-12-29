import { MINUTE, findFreeTime, mergeSpans, type FreeTimeResult, type PersonBusy, type Span } from '@lifesnap/shared';
import type { Firestore } from 'firebase-admin/firestore';
import { subscriptionDocPath } from './billing';
import { FamilyError, familyCapacity, requireMembership } from './family';

/**
 * "Encontrar um horário". Each phone that authorized it sends only when it is busy (start and end,
 * never a title). The search is an exact calculation over those blocks; the AI, when the person
 * writes a preference, only puts the free times in order (see slotRanking.ts).
 */

export const MAX_BLOCKS = 3000;
export const SEARCH_DAYS = 180;
export const MAX_WINDOWS = 180;
export const MAX_PEOPLE = 20;
const DAY = 24 * 60 * MINUTE;

const isSpan = (v: unknown): v is Span => {
  const s = v as Span;
  return !!s && Number.isSafeInteger(s.from) && Number.isSafeInteger(s.to) && s.to > s.from;
};

/** Blocks as sent by a phone: joined, limited to the days that can be searched, nothing but start and end. */
export function parseBlocks(raw: unknown, now: number): Span[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_BLOCKS || !raw.every(isSpan)) return null;
  return mergeSpans(raw.filter(s => s.to > now - DAY && s.from < now + (SEARCH_DAYS + 1) * DAY).map(s => ({ from: s.from, to: s.to })));
}

/** `blocks: null` takes the authorization back and erases what was sent. */
export async function setAvailability(args: { db: Firestore; uid: string; blocks: unknown; now?: number }): Promise<{ enabled: boolean }> {
  const { db, uid } = args;
  const now = args.now ?? Date.now();
  const { family } = await requireMembership(db, uid);
  const ref = family.collection('availability').doc(uid);
  if (args.blocks === null) {
    await ref.delete();
    return { enabled: false };
  }
  const blocks = parseBlocks(args.blocks, now);
  if (!blocks) throw new FamilyError('availability-invalid');
  await ref.set({ blocks, updatedAt: now });
  return { enabled: true };
}

export interface SearchInput {
  /** The others chosen; who searches always takes part. */
  people: string[];
  windows: Span[];
  minutes: number;
  /** The caller's own busy times, including what stays private on their phone. */
  mine: Span[];
  /** Shared items the caller's phone already knows each person takes part in. */
  extra: Record<string, Span[]>;
}

const bad = (): never => { throw new FamilyError('search-invalid'); };

export function parseSearch(raw: Record<string, unknown>, now: number): SearchInput {
  const { people, windows, minutes } = raw;
  if (!Array.isArray(people) || people.length > MAX_PEOPLE || !people.every(p => typeof p === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(p))) return bad();
  if (!Array.isArray(windows) || !windows.length || windows.length > MAX_WINDOWS || !windows.every(isSpan)) return bad();
  if (!Number.isInteger(minutes) || (minutes as number) < 5 || (minutes as number) > 24 * 60) return bad();
  if (windows.some(w => w.to > now + (SEARCH_DAYS + 1) * DAY || w.to - w.from > (SEARCH_DAYS + 1) * DAY)) return bad();
  const mine = parseBlocks(raw.mine ?? [], now) ?? bad();
  const extra: Record<string, Span[]> = {};
  for (const [uid, blocks] of Object.entries((raw.extra ?? {}) as Record<string, unknown>)) extra[uid] = parseBlocks(blocks, now) ?? bad();
  return { people: [...new Set(people as string[])], windows: windows.map(w => ({ from: w.from, to: w.to })), minutes: minutes as number, mine, extra };
}

export interface SearchResult extends FreeTimeResult {
  /** When each chosen person last sent their busy times; null = has not authorized it. */
  updatedAt: Record<string, number | null>;
}

/** Searching only for oneself needs no family; with others it needs the Família plan and a role that edits. */
export async function findTime(args: { db: Firestore; uid: string; input: SearchInput; billingEnforced: boolean; now?: number }): Promise<SearchResult> {
  const { db, uid, input } = args;
  const now = args.now ?? Date.now();
  const updatedAt: Record<string, number | null> = {};
  const people: PersonBusy[] = [{ uid, blocks: input.mine }];
  const others = input.people.filter(p => p !== uid);
  if (others.length) {
    const { family, role, ownerUid } = await requireMembership(db, uid);
    if (role === 'viewer' || role === 'commenter') throw new FamilyError('role-not-allowed');
    const sub = (await db.doc(subscriptionDocPath(ownerUid)).get()).data();
    if (familyCapacity(sub, now, args.billingEnforced) < 2) throw new FamilyError('family-plan-required');
    for (const other of others) {
      const [member, availability] = await Promise.all([
        family.collection('members').doc(other).get(),
        family.collection('availability').doc(other).get()
      ]);
      if (member.get('status') !== 'active') throw new FamilyError('member-not-found');
      const sent = (availability.get('blocks') as Span[] | undefined) ?? [];
      updatedAt[other] = availability.exists ? (availability.get('updatedAt') as number) : null;
      people.push({ uid: other, blocks: [...sent, ...(input.extra[other] ?? [])] });
    }
  }
  return { ...findFreeTime(input.windows, input.minutes, people), updatedAt };
}
