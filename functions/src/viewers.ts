import { MINUTE, mergeSpans, occurrences, type Span } from '@lifesnap/shared';
import { FieldValue, type DocumentReference, type Firestore } from 'firebase-admin/firestore';
import { isEntitlementActive, subscriptionDocPath } from './billing';
import {
  FamilyError, INVITE_HOURS, MAX_INVITE_ATTEMPTS, familyCapacity, inviteCodeHash, newInviteCode, requireMembership, roleOf
} from './family';

/**
 * Viewers from outside the family. They do not join it: they only read, and only what one invite
 * allows. The server checks everything again on every visit, by its own clock.
 *
 *   families/{fid}/viewers/{vid}       tokenHash, status (pending | active | revoked), members, level,
 *                                      from and to (null = no limit), viewerUid, viewerName, createdBy
 *   families/{fid}/external/{uid}      this member accepts being seen from outside (they alone write it)
 *   viewerCodes/{tokenHash}            fid, vid: finds the invite from the code typed
 *   users/{uid}/viewing/{fid}_{vid}    what this person was invited to see
 *
 * Never leaves the server for a viewer: amounts, descriptions, links, notes, attachments, comments.
 */

export const VIEW_LEVELS = ['details', 'busy'] as const;
export type ViewLevel = (typeof VIEW_LEVELS)[number];
/** A brake against abuse; there is no limit on how many viewers a family has. */
export const MAX_VIEWER_INVITES_PER_DAY = 50;
export const MAX_VIEWED_MEMBERS = 20;
/** Without an end date, what is coming in this many days. */
export const OPEN_AHEAD_DAYS = 180;
const MAX_PERIOD_DAYS = 731;
const MAX_ITEMS = 2000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const codePath = (tokenHash: string) => `viewerCodes/${tokenHash}`;
const viewingPath = (uid: string, fid: string, vid: string) => `users/${uid}/viewing/${fid}_${vid}`;
const isId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v);
const bad = (): never => { throw new FamilyError('viewer-invalid'); };

interface Period { from: number | null; to: number | null }

/** Both null = for an undetermined time. Otherwise a start and an end that is still ahead. */
export function parsePeriod(raw: unknown, now: number): Period {
  const { from = null, to = null } = (raw ?? {}) as Record<string, unknown>;
  if (from === null && to === null) return { from: null, to: null };
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to)) return bad();
  const period = { from: from as number, to: to as number };
  if (period.to <= period.from || period.to <= now || period.to - period.from > MAX_PERIOD_DAYS * DAY) return bad();
  return period;
}

/** Only the owner and administrators choose who sees from outside, and only with the Família plan. */
async function requireManager(db: Firestore, uid: string, now: number, billingEnforced: boolean) {
  const membership = await requireMembership(db, uid);
  if (membership.role !== 'owner' && membership.role !== 'admin') throw new FamilyError('role-not-allowed');
  const sub = (await db.doc(subscriptionDocPath(membership.ownerUid)).get()).data();
  if (familyCapacity(sub, now, billingEnforced) < 2) throw new FamilyError('family-plan-required');
  return membership;
}

/** A member accepts, or stops accepting, being seen by viewers from outside. */
export async function setExternalConsent(args: { db: Firestore; uid: string; enabled: unknown }): Promise<{ enabled: boolean }> {
  const { db, uid, enabled } = args;
  if (typeof enabled !== 'boolean') return bad();
  const { family } = await requireMembership(db, uid);
  const ref = family.collection('external').doc(uid);
  if (enabled) await ref.set({ at: FieldValue.serverTimestamp() });
  else await ref.delete();
  return { enabled };
}

export async function createViewerInvite(args: {
  db: Firestore; uid: string; members: unknown; level: unknown; period: unknown; day: string; billingEnforced: boolean; now?: number;
}): Promise<{ viewerId: string; code: string; expiresAt: number }> {
  const { db, uid, members, level } = args;
  const now = args.now ?? Date.now();
  const { family, fid } = await requireManager(db, uid, now, args.billingEnforced);
  if (!Array.isArray(members) || !members.length || members.length > MAX_VIEWED_MEMBERS || !members.every(isId)) return bad();
  if (!VIEW_LEVELS.includes(level as ViewLevel)) return bad();
  const period = parsePeriod(args.period, now);
  const chosen = [...new Set(members as string[])];
  const docs = await Promise.all(chosen.map(m => family.collection('members').doc(m).get()));
  if (docs.some(d => d.get('status') !== 'active')) throw new FamilyError('member-not-found');

  const usage = db.doc(`users/${uid}/usage/${args.day}`);
  await db.runTransaction(async tx => {
    const sent = Number((await tx.get(usage)).get('viewerInvites') ?? 0);
    if (sent >= MAX_VIEWER_INVITES_PER_DAY) throw new FamilyError('too-many-attempts');
    tx.set(usage, { viewerInvites: sent + 1, updatedAt: now }, { merge: true });
  });

  const code = newInviteCode();
  const tokenHash = inviteCodeHash(code) as string;
  const viewer = family.collection('viewers').doc();
  const expiresAt = now + INVITE_HOURS * HOUR;
  const batch = db.batch();
  batch.set(viewer, {
    tokenHash, status: 'pending', members: chosen, level, ...period, inviteExpiresAt: expiresAt,
    createdBy: uid, createdAt: now, viewerUid: null, viewerName: null
  });
  batch.set(db.doc(codePath(tokenHash)), { fid, vid: viewer.id });
  // Choosing to show one's own agenda is the consent for it.
  if (chosen.includes(uid)) batch.set(family.collection('external').doc(uid), { at: FieldValue.serverTimestamp() });
  await batch.commit();
  return { viewerId: viewer.id, code, expiresAt };
}

/** Uses a viewer code, once. Repeating a call that already worked succeeds again for the same person. */
export async function acceptViewerInvite(args: {
  db: Firestore; uid: string; displayName: unknown; code: unknown; day: string; now?: number;
}): Promise<{ viewingId: string }> {
  const { db, uid } = args;
  const now = args.now ?? Date.now();
  const tokenHash = inviteCodeHash(args.code);
  const usage = db.doc(`users/${uid}/usage/${args.day}`);
  const result = await db.runTransaction(async (tx): Promise<{ viewingId: string } | null> => {
    const failures = Number((await tx.get(usage)).get('inviteFailures') ?? 0);
    if (failures >= MAX_INVITE_ATTEMPTS) throw new FamilyError('too-many-attempts');
    const found = tokenHash ? await tx.get(db.doc(codePath(tokenHash))) : null;
    if (!found?.exists) {
      tx.set(usage, { inviteFailures: failures + 1, updatedAt: now }, { merge: true });
      return null;
    }
    const fid = found.get('fid') as string;
    const vid = found.get('vid') as string;
    const family = db.doc(`families/${fid}`);
    const ref = family.collection('viewers').doc(vid);
    const [familySnap, viewer, member] = await Promise.all([tx.get(family), tx.get(ref), tx.get(family.collection('members').doc(uid))]);
    const viewingId = `${fid}_${vid}`;
    if (viewer.get('status') === 'active' && viewer.get('viewerUid') === uid) return { viewingId };
    if (viewer.get('status') === 'active') throw new FamilyError('invite-used');
    if (familySnap.get('status') !== 'active' || viewer.get('status') !== 'pending') throw new FamilyError('invite-invalid');
    if (viewer.get('inviteExpiresAt') <= now || (viewer.get('to') ?? Infinity) <= now) throw new FamilyError('invite-expired');
    if (member.get('status') === 'active') throw new FamilyError('already-in-family');
    // Whoever invited must still be allowed to.
    const inviter = await tx.get(family.collection('members').doc(viewer.get('createdBy')));
    if (inviter.get('status') !== 'active' || !['owner', 'admin'].includes(roleOf(inviter.get('role')))) throw new FamilyError('invite-invalid');
    const name = typeof args.displayName === 'string' && args.displayName.trim() ? args.displayName.trim().slice(0, 80) : null;
    tx.update(ref, { status: 'active', viewerUid: uid, viewerName: name, acceptedAt: now });
    tx.set(db.doc(viewingPath(uid, fid, vid)), { fid, vid });
    return { viewingId };
  });
  // Thrown outside the transaction so the failed attempt above is committed.
  if (!result) throw new FamilyError('invite-invalid');
  return result;
}

/** The accesses of the family that are open or waiting to be accepted, for who manages. */
export async function listViewers(args: { db: Firestore; uid: string; billingEnforced: boolean; now?: number }) {
  const now = args.now ?? Date.now();
  const { family } = await requireManager(args.db, args.uid, now, args.billingEnforced);
  const all = await family.collection('viewers').where('status', 'in', ['pending', 'active']).get();
  return {
    viewers: all.docs
      .filter(d => (d.get('to') ?? Infinity) > now && (d.get('status') === 'active' || d.get('inviteExpiresAt') > now))
      .sort((a, b) => b.get('createdAt') - a.get('createdAt'))
      .map(d => ({
        id: d.id,
        status: d.get('status') as 'pending' | 'active',
        name: d.get('viewerName') as string | null,
        members: d.get('members') as string[],
        level: d.get('level') as ViewLevel,
        from: d.get('from') as number | null,
        to: d.get('to') as number | null,
        inviteExpiresAt: d.get('inviteExpiresAt') as number
      }))
  };
}

/** Changes the period of an access, or ends it (`end: true`). */
export async function changeViewer(args: {
  db: Firestore; uid: string; viewerId: unknown; period?: unknown; end?: unknown; billingEnforced: boolean; now?: number;
}): Promise<{ saved: boolean }> {
  const { db, uid, viewerId } = args;
  const now = args.now ?? Date.now();
  // Ending an access works also after the plan lapsed.
  const { family, fid } = await requireManager(db, uid, now, args.end === true ? false : args.billingEnforced);
  if (!isId(viewerId)) return bad();
  const ref = family.collection('viewers').doc(viewerId);
  const viewer = await ref.get();
  if (!viewer.exists || viewer.get('status') === 'revoked') throw new FamilyError('viewer-not-found');
  if (args.end !== true) {
    await ref.update({ ...parsePeriod(args.period, now) });
    return { saved: true };
  }
  const batch = db.batch();
  batch.update(ref, { status: 'revoked' });
  batch.delete(db.doc(codePath(viewer.get('tokenHash'))));
  if (viewer.get('viewerUid')) batch.delete(db.doc(viewingPath(viewer.get('viewerUid'), fid, viewerId)));
  await batch.commit();
  return { saved: true };
}

/** The top-level documents of a family that ends; what is inside the family goes with it. */
export async function viewerRefsOf(db: Firestore, family: DocumentReference): Promise<DocumentReference[]> {
  const viewers = await family.collection('viewers').get();
  return viewers.docs.flatMap(d => [
    db.doc(codePath(d.get('tokenHash'))),
    ...(d.get('viewerUid') ? [db.doc(viewingPath(d.get('viewerUid'), family.id, d.id))] : [])
  ]);
}

/** A viewer stops following (or deletes the account): their name leaves the family. */
export async function leaveViewing(args: { db: Firestore; uid: string; viewingId?: unknown }): Promise<void> {
  const { db, uid, viewingId } = args;
  const mine = db.collection(`users/${uid}/viewing`);
  const docs = viewingId === undefined ? (await mine.get()).docs : isId(viewingId) ? [await mine.doc(viewingId).get()] : bad();
  for (const doc of docs) {
    if (!doc.exists) continue;
    const ref = db.doc(`families/${doc.get('fid')}/viewers/${doc.get('vid')}`);
    const viewer = await ref.get();
    const batch = db.batch();
    if (viewer.get('viewerUid') === uid) {
      batch.delete(db.doc(codePath(viewer.get('tokenHash'))));
      batch.delete(ref);
    }
    batch.delete(doc.ref);
    await batch.commit();
  }
}

/** The open access behind a pointer, or null when it ended (by date, by the family or by the plan). */
async function openViewing(db: Firestore, uid: string, fid: string, vid: string, now: number, billingEnforced: boolean) {
  const family = db.doc(`families/${fid}`);
  const [familySnap, viewer] = await Promise.all([family.get(), family.collection('viewers').doc(vid).get()]);
  if (familySnap.get('status') !== 'active' || viewer.get('status') !== 'active' || viewer.get('viewerUid') !== uid) return null;
  if ((viewer.get('to') ?? Infinity) <= now) return null;
  const owner = familySnap.get('ownerUid') as string;
  const sub = (await db.doc(subscriptionDocPath(owner)).get()).data();
  if (billingEnforced && !(isEntitlementActive(sub, now) && familyCapacity(sub, now, billingEnforced) >= 2)) return null;
  const ownerName = (await family.collection('members').doc(owner).get()).get('displayName') as string | null;
  return { family, viewer, ownerName };
}

export async function listViewing(args: { db: Firestore; uid: string; billingEnforced: boolean; now?: number }) {
  const { db, uid } = args;
  const now = args.now ?? Date.now();
  const mine = await db.collection(`users/${uid}/viewing`).get();
  const open = await Promise.all(mine.docs.map(async d => {
    const found = await openViewing(db, uid, d.get('fid'), d.get('vid'), now, args.billingEnforced);
    return found && {
      id: d.id,
      familyOf: found.ownerName,
      level: found.viewer.get('level') as ViewLevel,
      from: found.viewer.get('from') as number | null,
      to: found.viewer.get('to') as number | null
    };
  }));
  return { viewing: open.filter((v): v is NonNullable<typeof v> => !!v) };
}

// ---------------------------------------------------------------------------
// What a viewer sees
// ---------------------------------------------------------------------------

/** Minutes the zone is ahead of UTC at that moment. */
function zoneOffset(at: number, zone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
  }).formatToParts(new Date(at));
  const of = (type: string) => Number(parts.find(p => p.type === type)?.value);
  return Math.round((Date.UTC(of('year'), of('month') - 1, of('day'), of('hour') % 24, of('minute')) - at) / MINUTE);
}

/** The moment of a day and time written in a zone; an unknown zone counts as Brasília. */
export function momentIn(date: string, time: string | null, zone: string): number {
  const wall = Date.parse(`${date}T${time ?? '00:00'}:00Z`);
  try {
    const first = zoneOffset(wall, zone);
    return wall - zoneOffset(wall - first * MINUTE, zone) * MINUTE;
  } catch {
    return wall + 3 * HOUR;
  }
}

const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);
const shift = (date: string, days: number) => isoDay(Date.parse(`${date}T00:00:00Z`) + days * DAY);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);

export interface ViewedItem {
  /** Positions in `members`. */
  who: number[];
  from: number;
  to: number;
  /** Whole days are given as dates, so they do not move with the viewer's zone. */
  date?: string;
  endDate?: string;
  title?: string;
  location?: string;
  allDay?: boolean;
}

interface Happening { people: string[]; span: Span; item: Omit<ViewedItem, 'who' | 'from' | 'to'>; busy: boolean }

/** The dates of one shared item inside the range. */
function happenings(e: Record<string, any>, range: Span): Happening[] {
  const first = shift(isoDay(range.from), -32);
  const last = shift(isoDay(range.to), 1);
  const dates: string[] = e.repeat ? occurrences(e.repeat, e.dueDate, first, last) : [e.dueDate];
  const length = e.endDate ? Math.max(0, daysBetween(e.dueDate, e.endDate)) : 0;
  const zone: string = e.startZone ?? e.timezone ?? 'America/Sao_Paulo';
  const participants = ((e.participants ?? []) as string[]).filter(uid => e.responses?.[uid] !== 'no');
  const people = [...new Set([e.assigneeUid ?? e.sharedBy, ...participants])] as string[];
  const location = e.location ? ['address', 'neighborhood', 'city', 'state', 'country'].map(k => e.location[k]).filter(Boolean).join(', ') : '';
  return dates.filter(date => !(e.exdates ?? []).includes(date)).map(date => {
    const endDate = shift(date, length);
    const allDay = !e.dueTime;
    const from = momentIn(date, e.dueTime ?? null, zone);
    const to = allDay
      ? momentIn(shift(endDate, 1), null, zone)
      : momentIn(endDate, e.endTime ?? e.dueTime, e.endZone ?? zone);
    return {
      people,
      span: { from, to: Math.max(to, from) },
      busy: !allDay && e.category !== 'bill' && to > from,
      item: {
        title: e.title as string,
        ...(location ? { location } : {}),
        ...(allDay ? { allDay: true, date, ...(length ? { endDate } : {}) } : {})
      }
    };
  });
}

/** Takes the parts already shown out of a busy span. */
function without(span: Span, shown: Span[]): Span[] {
  const out: Span[] = [];
  let at = span.from;
  for (const s of mergeSpans(shown)) {
    if (s.to <= at || s.from >= span.to) continue;
    if (s.from > at) out.push({ from: at, to: s.from });
    at = s.to;
  }
  if (at < span.to) out.push({ from: at, to: span.to });
  return out;
}

/**
 * One visit: only the members of the invite who accept being seen, only inside the period, only at
 * the level of the invite. "Só eu" items never reach the server, so they cannot appear.
 */
export async function readViewing(args: { db: Firestore; uid: string; viewingId: unknown; billingEnforced: boolean; now?: number }) {
  const { db, uid, viewingId } = args;
  const now = args.now ?? Date.now();
  if (!isId(viewingId)) return bad();
  const pointer = await db.doc(`users/${uid}/viewing/${viewingId}`).get();
  const found = pointer.exists ? await openViewing(db, uid, pointer.get('fid'), pointer.get('vid'), now, args.billingEnforced) : null;
  if (!found) throw new FamilyError('viewer-not-found');
  const { family, viewer } = found;
  const level = viewer.get('level') as ViewLevel;
  const from = viewer.get('from') as number | null;
  const to = viewer.get('to') as number | null;
  const range: Span = from === null ? { from: now - DAY, to: now + OPEN_AHEAD_DAYS * DAY } : { from, to: to as number };

  const chosen = viewer.get('members') as string[];
  const checked = await Promise.all(chosen.map(async m => {
    const [member, consent] = await Promise.all([family.collection('members').doc(m).get(), family.collection('external').doc(m).get()]);
    return member.get('status') === 'active'
      ? { uid: m, name: (member.get('displayName') as string | null) ?? null, authorized: consent.exists }
      : null;
  }));
  const members = checked.filter((m): m is NonNullable<typeof m> => !!m);
  const visible = new Map(members.map((m, i) => [m.uid, i] as const).filter(([, i]) => members[i].authorized));

  const since = shift(isoDay(range.from), -32);
  const events = family.collection('events');
  const [recent, running] = await Promise.all([events.where('dueDate', '>=', since).get(), events.where('lastDate', '>=', since).get()]);
  const shared = [...new Map([...recent.docs, ...running.docs].map(d => [d.id, d])).values()].filter(d => d.get('sharedBy'));
  const inRange = (s: Span) => s.from < range.to && Math.max(s.to, s.from + MINUTE) > range.from;
  const all = shared.flatMap(d => happenings(d.data(), range))
    .map(h => ({ ...h, who: h.people.flatMap(p => (visible.has(p) ? [visible.get(p) as number] : [])) }))
    .filter(h => h.who.length && inRange(h.span));

  const items: ViewedItem[] = level === 'details' ? all.map(h => ({ who: h.who, ...h.span, ...h.item })) : [];
  for (const [memberUid, index] of visible) {
    const sent = ((await family.collection('availability').doc(memberUid).get()).get('blocks') as Span[] | undefined) ?? [];
    const own = all.filter(h => h.who.includes(index));
    const spans = level === 'details'
      // What is not already listed with its title is only "busy".
      ? mergeSpans(sent).flatMap(block => without(block, own.map(h => h.span)))
      : mergeSpans([...sent, ...own.filter(h => h.busy).map(h => h.span)]);
    for (const s of spans) {
      const clipped = { from: Math.max(s.from, range.from), to: Math.min(s.to, range.to) };
      if (clipped.to > clipped.from) items.push({ who: [index], ...clipped });
    }
  }
  items.sort((a, b) => a.from - b.from);
  return {
    familyOf: found.ownerName,
    level,
    from,
    to,
    members: members.map(m => ({ name: m.name, authorized: m.authorized })),
    items: items.slice(0, MAX_ITEMS)
  };
}
