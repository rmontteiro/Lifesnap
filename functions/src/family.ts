import { createHash, randomInt, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { formatRule, parseRule, seriesLast } from '@lifesnap/shared';
import { FieldValue, type DocumentReference, type DocumentSnapshot, type Firestore, type Transaction } from 'firebase-admin/firestore';
import { isEntitlementActive, subscriptionDocPath } from './billing';
import { FAMILY_INCLUDED_MEMBERS } from './plans';
import { viewerRefsOf } from './viewers';

/**
 * Family: one-time invites, members and the items they share.
 *
 * People are identified only by their Firebase uid, never by email. An invite is a random code: the
 * server keeps just its SHA-256 hash, so nobody who reads the database can use it. All access goes
 * through these functions; the Firestore rules deny invites and shared items to every phone.
 *
 *   families/{fid}                       ownerUid, status (active | deleting)
 *   families/{fid}/members/{uid}         role (see FAMILY_ROLES), status (active | revoked), displayName, joinedAt
 *   families/{fid}/invites/{iid}         tokenHash, role, status, createdBy, expiresAt, consumedAt, consumedBy
 *   families/{fid}/events/{uid}-{id}     an item one member chose to share, its revision `rev`, comments, history and replies
 *   families/{fid}/availability/{uid}    a member's busy times (start and end only), while they authorize it
 *   families/{fid}/viewers, external     viewers from outside and who accepts being seen (see viewers.ts)
 *   familyInviteCodes/{tokenHash}        fid, iid: finds the invite from the code typed
 *   users/{uid}/family/current           fid: a person is in one family at a time
 */

export type FamilyFailure =
  | 'family-plan-required' | 'family-full' | 'owner-only' | 'role-not-allowed' | 'role-invalid' | 'already-in-family' | 'not-in-family'
  | 'invite-invalid' | 'invite-used' | 'invite-expired' | 'too-many-attempts'
  | 'member-not-found' | 'event-invalid' | 'event-not-found' | 'too-many-events'
  | 'comment-invalid' | 'too-many-comments'
  | 'availability-invalid' | 'search-invalid' | 'not-participant'
  | 'viewer-invalid' | 'viewer-not-found';

export class FamilyError extends Error {
  constructor(readonly reason: FamilyFailure) {
    super(reason);
  }
}

/** From the one who can do everything to the one who only sees. */
export const FAMILY_ROLES = ['owner', 'admin', 'editor', 'commenter', 'viewer'] as const;
export type FamilyRole = (typeof FAMILY_ROLES)[number];
export type FamilyAction = 'manage' | 'edit' | 'comment';

/** What each role can do. Seeing the shared items is what being a member means. */
const CAN: Record<FamilyRole, readonly FamilyAction[]> = {
  owner: ['manage', 'edit', 'comment'],
  admin: ['manage', 'edit', 'comment'],
  editor: ['edit', 'comment'],
  commenter: ['comment'],
  viewer: []
};

/** Members from before the roles existed ('member') are editors; anything unknown can only see. */
export function roleOf(stored: unknown): FamilyRole {
  if (stored === 'member') return 'editor';
  return FAMILY_ROLES.includes(stored as FamilyRole) ? (stored as FamilyRole) : 'viewer';
}

function requireAction(role: FamilyRole, action: FamilyAction): void {
  if (!CAN[role].includes(action)) throw new FamilyError('role-not-allowed');
}

/** A role that `by` may give: nobody becomes owner, and only the owner chooses administrators. */
function grantableRole(role: unknown, by: FamilyRole): FamilyRole {
  if (role === 'owner' || !FAMILY_ROLES.includes(role as FamilyRole)) throw new FamilyError('role-invalid');
  if (role === 'admin' && by !== 'owner') throw new FamilyError('owner-only');
  return role as FamilyRole;
}

export const INVITE_HOURS = 48;
/** Wrong codes allowed per account per day. */
export const MAX_INVITE_ATTEMPTS = 10;
/** Items shared by one family that are recent or in the future. */
export const MAX_FAMILY_EVENTS = 1000;
/** Shared items older than this are no longer sent to the phones. */
export const FAMILY_EVENT_PAST_DAYS = 90;
export const MAX_COMMENTS = 50;
export const MAX_COMMENT_CHARS = 500;
/** Last changes kept with each item. */
export const MAX_HISTORY = 20;

const HOUR = 36e5;
/** No 0/O, 1/I/L or U: easy to read aloud and to type. 12 characters = 59 bits. */
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
const CODE_LENGTH = 12;

export function newInviteCode(): string {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return code.replace(/(.{4})(?=.)/g, '$1-');
}

/** Hash of a typed code (case, spaces and dashes ignored), or null when it cannot be a code. */
export function inviteCodeHash(code: unknown): string | null {
  if (typeof code !== 'string' || code.length > 64) return null;
  const clean = code.toUpperCase().replace(/[\s-]/g, '');
  if (clean.length !== CODE_LENGTH || [...clean].some(c => !CODE_ALPHABET.includes(c))) return null;
  return createHash('sha256').update(clean).digest('hex');
}

export const familyPointerPath = (uid: string) => `users/${uid}/family/current`;
const codePath = (tokenHash: string) => `familyInviteCodes/${tokenHash}`;

/**
 * People (owner included) that the owner's plan lets into the family; 0 = the plan has no family.
 * The Google Play reviewer access can also try it, because reviewers cannot buy the Família plan.
 */
export function familyCapacity(sub: Record<string, unknown> | undefined, now: number, billingEnforced: boolean): number {
  if (!billingEnforced) return FAMILY_INCLUDED_MEMBERS;
  if (!isEntitlementActive(sub, now)) return 0;
  if (sub?.plan === 'familia') return Number(sub.maxMembers ?? FAMILY_INCLUDED_MEMBERS);
  return sub?.plan === 'reviewer' ? FAMILY_INCLUDED_MEMBERS : 0;
}

export interface Membership {
  fid: string;
  role: FamilyRole;
  ownerUid: string;
  family: DocumentReference;
}

/** Finishes a departure that stopped halfway, so nothing is left behind when the person starts again. */
async function finishDeparture(db: Firestore, uid: string): Promise<void> {
  if (!(await membershipOf(db, uid))) await leaveFamily({ db, uid });
}

type Read = Pick<Transaction, 'get'>;

/** The caller's active membership of an active family, or null. Checked again on every call. */
async function membershipOf(db: Firestore, uid: string, tx?: Read): Promise<Membership | null> {
  const get = (ref: DocumentReference) => (tx ? tx.get(ref) : ref.get());
  const fid = (await get(db.doc(familyPointerPath(uid)))).get('fid') as string | undefined;
  if (!fid) return null;
  const family = db.doc(`families/${fid}`);
  const [familySnap, member] = await Promise.all([get(family), get(family.collection('members').doc(uid))]);
  if (familySnap.get('status') !== 'active' || member.get('status') !== 'active') return null;
  return { fid, family, role: roleOf(member.get('role')), ownerUid: familySnap.get('ownerUid') };
}

export async function requireMembership(db: Firestore, uid: string, tx?: Read): Promise<Membership> {
  const membership = await membershipOf(db, uid, tx);
  if (!membership) throw new FamilyError('not-in-family');
  return membership;
}

const cleanName = (name: unknown) => (typeof name === 'string' && name.trim() ? name.trim().slice(0, 80) : null);

const activeMembers = (family: DocumentReference) => family.collection('members').where('status', '==', 'active');
const pendingInvites = (family: DocumentReference) => family.collection('invites').where('status', '==', 'pending');

// ---------------------------------------------------------------------------
// Invites
// ---------------------------------------------------------------------------

/** Creates a one-time invite for a role (editor when none is given). The first one also creates the family, with the caller as its owner. */
export async function createInvite(args: {
  db: Firestore; uid: string; displayName: unknown; role?: unknown; billingEnforced: boolean; now?: number;
}): Promise<{ inviteId: string; code: string; expiresAt: number; role: FamilyRole }> {
  const { db, uid } = args;
  const now = args.now ?? Date.now();
  await finishDeparture(db, uid);
  const code = newInviteCode();
  const tokenHash = inviteCodeHash(code) as string;
  return db.runTransaction(async tx => {
    const membership = await membershipOf(db, uid, tx);
    const by = membership?.role ?? 'owner';
    requireAction(by, 'manage');
    const role = grantableRole(args.role ?? 'editor', by);
    // The plan is always the owner's, also when an administrator invites.
    const sub = await tx.get(db.doc(subscriptionDocPath(membership?.ownerUid ?? uid)));
    const capacity = familyCapacity(sub.data(), now, args.billingEnforced);
    if (capacity < 2) throw new FamilyError('family-plan-required');
    const family = membership?.family ?? db.collection('families').doc();
    if (membership) {
      const [members, pending] = await Promise.all([tx.get(activeMembers(family)), tx.get(pendingInvites(family))]);
      const valid = pending.docs.filter(d => d.get('expiresAt') > now);
      if (members.size + valid.length >= capacity) throw new FamilyError('family-full');
      for (const old of pending.docs) {
        if (old.get('expiresAt') > now) continue;
        tx.update(old.ref, { status: 'expired' });
        tx.delete(db.doc(codePath(old.get('tokenHash'))));
      }
    } else {
      tx.set(family, { status: 'active', ownerUid: uid, timezone: 'America/Sao_Paulo', createdAt: FieldValue.serverTimestamp() });
      tx.set(family.collection('members').doc(uid), {
        status: 'active', role: 'owner', displayName: cleanName(args.displayName), joinedAt: FieldValue.serverTimestamp()
      });
      tx.set(db.doc(familyPointerPath(uid)), { fid: family.id });
    }
    const invite = family.collection('invites').doc();
    const expiresAt = now + INVITE_HOURS * HOUR;
    tx.set(invite, { tokenHash, role, status: 'pending', createdBy: uid, createdAt: FieldValue.serverTimestamp(), expiresAt, consumedAt: null });
    tx.set(db.doc(codePath(tokenHash)), { fid: family.id, iid: invite.id });
    return { inviteId: invite.id, code, expiresAt, role };
  });
}

export async function revokeInvite(args: { db: Firestore; uid: string; inviteId: unknown }): Promise<void> {
  const { db, uid, inviteId } = args;
  if (typeof inviteId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(inviteId)) throw new FamilyError('invite-invalid');
  await db.runTransaction(async tx => {
    const { family, role } = await requireMembership(db, uid, tx);
    requireAction(role, 'manage');
    const invite = await tx.get(family.collection('invites').doc(inviteId));
    if (invite.get('status') !== 'pending') return;
    tx.update(invite.ref, { status: 'revoked' });
  });
}

/**
 * Uses an invite: checks the code, adds the caller as an active member and marks the invite as used,
 * all in one transaction, so two people can never use the same code. Repeating a call that already
 * worked (lost connection) succeeds again for the same person.
 */
export async function acceptInvite(args: {
  db: Firestore; uid: string; displayName: unknown; code: unknown; day: string; billingEnforced: boolean; now?: number;
}): Promise<{ fid: string }> {
  const { db, uid } = args;
  const now = args.now ?? Date.now();
  await finishDeparture(db, uid);
  const tokenHash = inviteCodeHash(args.code);
  const usageRef = db.doc(`users/${uid}/usage/${args.day}`);
  const result = await db.runTransaction(async (tx): Promise<{ fid: string } | null> => {
    const failures = Number((await tx.get(usageRef)).get('inviteFailures') ?? 0);
    if (failures >= MAX_INVITE_ATTEMPTS) throw new FamilyError('too-many-attempts');
    const found = tokenHash ? await tx.get(db.doc(codePath(tokenHash))) : null;
    if (!found?.exists) {
      tx.set(usageRef, { inviteFailures: failures + 1, updatedAt: now }, { merge: true });
      return null;
    }
    const fid = found.get('fid') as string;
    const family = db.doc(`families/${fid}`);
    const memberRef = family.collection('members').doc(uid);
    const [familySnap, invite, current] = await Promise.all([
      tx.get(family), tx.get(family.collection('invites').doc(found.get('iid'))), membershipOf(db, uid, tx)
    ]);
    if (current?.fid === fid && invite.get('consumedBy') === uid) return { fid };
    if (invite.get('status') === 'consumed') throw new FamilyError('invite-used');
    if (familySnap.get('status') !== 'active' || invite.get('status') === 'revoked' || !invite.exists) throw new FamilyError('invite-invalid');
    if (invite.get('status') !== 'pending' || invite.get('expiresAt') <= now) throw new FamilyError('invite-expired');
    if (current) throw new FamilyError('already-in-family');
    const [sub, members] = await Promise.all([
      tx.get(db.doc(subscriptionDocPath(familySnap.get('ownerUid')))), tx.get(activeMembers(family))
    ]);
    // Whoever invited must still be allowed to: a removed administrator cannot come back with an old code.
    const inviter = members.docs.find(m => m.id === invite.get('createdBy'));
    if (!inviter || !CAN[roleOf(inviter.get('role'))].includes('manage')) throw new FamilyError('invite-invalid');
    const capacity = familyCapacity(sub.data(), now, args.billingEnforced);
    if (capacity < 2) throw new FamilyError('family-plan-required');
    if (members.size >= capacity) throw new FamilyError('family-full');
    tx.set(memberRef, { status: 'active', role: roleOf(invite.get('role') ?? 'editor'), displayName: cleanName(args.displayName), joinedAt: FieldValue.serverTimestamp() });
    tx.update(invite.ref, { status: 'consumed', consumedAt: FieldValue.serverTimestamp(), consumedBy: uid });
    tx.set(db.doc(familyPointerPath(uid)), { fid });
    return { fid };
  });
  // Thrown outside the transaction so the failed attempt above is committed.
  if (!result) throw new FamilyError('invite-invalid');
  return result;
}

// ---------------------------------------------------------------------------
// Members
// ---------------------------------------------------------------------------

/** Open invites of someone who can no longer invite. */
async function revokeInvitesBy(db: Firestore, family: DocumentReference, uid: string): Promise<void> {
  const pending = await pendingInvites(family).get();
  const batch = db.batch();
  for (const invite of pending.docs) if (invite.get('createdBy') === uid) batch.update(invite.ref, { status: 'revoked' });
  await batch.commit();
}

/** Access ends at once (status revoked); then what this person had shared, and their comments, leave the family. */
async function revokeMember(db: Firestore, family: DocumentReference, uid: string): Promise<void> {
  const batch = db.batch();
  batch.set(family.collection('members').doc(uid), { status: 'revoked', role: 'viewer', revokedAt: FieldValue.serverTimestamp() });
  batch.delete(db.doc(familyPointerPath(uid)));
  batch.delete(family.collection('availability').doc(uid));
  batch.delete(family.collection('external').doc(uid));
  await batch.commit();
  await deleteAll(db, (await family.collection('events').where('sharedBy', '==', uid).get()).docs.map(d => d.ref));
  for (const doc of (await family.collection('events').where('commentUids', 'array-contains', uid).get()).docs) {
    await db.runTransaction(async tx => {
      const current = await tx.get(doc.ref);
      if (current.exists) tx.update(doc.ref, commentFields(commentsOf(current).filter(c => c.uid !== uid)));
    });
  }
  await revokeInvitesBy(db, family, uid);
}

async function deleteAll(db: Firestore, refs: DocumentReference[]): Promise<void> {
  const writer = db.bulkWriter();
  const writes = refs.map(ref => writer.delete(ref));
  await Promise.all([writer.close(), ...writes]);
}

export async function removeMember(args: { db: Firestore; uid: string; memberUid: unknown }): Promise<void> {
  const { db, uid, memberUid } = args;
  const { family, role, ownerUid } = await requireMembership(db, uid);
  requireAction(role, 'manage');
  if (memberUid === ownerUid) throw new FamilyError('role-not-allowed');
  if (typeof memberUid !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(memberUid) || memberUid === uid) throw new FamilyError('member-not-found');
  if ((await family.collection('members').doc(memberUid).get()).get('status') !== 'active') throw new FamilyError('member-not-found');
  await revokeMember(db, family, memberUid);
}

/** Changes what a member can do. Only the owner makes administrators or changes the role of one. */
export async function setMemberRole(args: { db: Firestore; uid: string; memberUid: unknown; role: unknown }): Promise<{ role: FamilyRole }> {
  const { db, uid, memberUid } = args;
  if (typeof memberUid !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(memberUid)) throw new FamilyError('member-not-found');
  const { family, role, before } = await db.runTransaction(async tx => {
    const membership = await requireMembership(db, uid, tx);
    requireAction(membership.role, 'manage');
    const newRole = grantableRole(args.role, membership.role);
    const target = await tx.get(membership.family.collection('members').doc(memberUid));
    if (target.get('status') !== 'active') throw new FamilyError('member-not-found');
    const current = roleOf(target.get('role'));
    if (current === 'owner') throw new FamilyError('role-not-allowed');
    if (current === 'admin' && membership.role !== 'owner') throw new FamilyError('owner-only');
    tx.update(target.ref, { role: newRole });
    return { family: membership.family, role: newRole, before: current };
  });
  if (before === 'admin' && role !== 'admin') await revokeInvitesBy(db, family, memberUid);
  return { role };
}

/**
 * A member leaves; when the owner leaves, the family ends for everybody and is erased. Also called
 * when an account is deleted. Safe to repeat: the owner's pointer goes last, so a failure halfway
 * can be finished by asking again.
 */
export async function leaveFamily(args: { db: Firestore; uid: string }): Promise<void> {
  const { db, uid } = args;
  const pointer = db.doc(familyPointerPath(uid));
  const fid = (await pointer.get()).get('fid') as string | undefined;
  if (!fid) return;
  const family = db.doc(`families/${fid}`);
  const snap = await family.get();
  if (snap.get('status') === 'active' && snap.get('ownerUid') !== uid) {
    await revokeMember(db, family, uid);
    return;
  }
  if (snap.exists && snap.get('ownerUid') === uid) {
    // From here on nobody can read, write or join (every call checks the status).
    await family.update({ status: 'deleting' });
    const [members, invites] = await Promise.all([activeMembers(family).get(), family.collection('invites').get()]);
    await deleteAll(db, [
      ...members.docs.filter(m => m.id !== uid).map(m => db.doc(familyPointerPath(m.id))),
      ...invites.docs.map(i => db.doc(codePath(i.get('tokenHash')))),
      ...await viewerRefsOf(db, family)
    ]);
    await db.recursiveDelete(family);
  }
  await pointer.delete();
}

// ---------------------------------------------------------------------------
// Shared items
// ---------------------------------------------------------------------------

export interface FamilyEventInput {
  title: string;
  category: 'bill' | 'prescription' | 'school' | 'other' | null;
  dueDate: string;
  dueTime: string | null;
  timezone: string;
  amountMinor: number | null;
  currency: string | null;
  assigneeUid: string | null;
  assigneeHint: string | null;
  action: string | null;
  location: Record<string, string> | null;
  done: boolean;
  endDate: string | null;
  endTime: string | null;
  startZone: string | null;
  endZone: string | null;
  /** RRULE; `exdates` are the dates taken out of the series, `doneDates` the ones marked as done. */
  repeat: string | null;
  exdates: string[] | null;
  doneDates: string[] | null;
  /** Members invited; each one answers yes, no or maybe (`responses`, kept apart). */
  participants: string[] | null;
}

export const MAX_PARTICIPANTS = 20;
export const RESPONSES = ['yes', 'no', 'maybe'] as const;
export type Response = (typeof RESPONSES)[number];
function peopleOf(value: unknown): string[] | null {
  if (absent(value)) return null;
  if (!Array.isArray(value) || value.length > MAX_PARTICIPANTS || !value.every(v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v))) return invalid();
  return value.length ? [...new Set(value as string[])].sort() : null;
}

const MAX_SERIES_DATES = 1000;
function ruleOf(value: unknown): string | null {
  if (absent(value)) return null;
  const rule = parseRule(value);
  return rule ? formatRule(rule) : invalid();
}
function datesOf(value: unknown): string[] | null {
  if (absent(value)) return null;
  if (!Array.isArray(value) || value.length > MAX_SERIES_DATES || !value.every(isDate)) return invalid();
  return value.length ? [...new Set(value)].sort() : null;
}
/** Until when the item still matters: what the phones are sent. */
const lastDateOf = (e: FamilyEventInput) => (e.repeat ? seriesLast(e.repeat, e.dueDate) : e.dueDate);

const invalid = (): never => { throw new FamilyError('event-invalid'); };
const isDate = (v: unknown): v is string => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const date = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === v;
};
const isTime = (v: unknown): v is string => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const absent = (v: unknown): v is null | undefined => v === null || v === undefined || v === '';
function optional<T>(value: unknown, ok: (v: unknown) => v is T): T | null {
  if (absent(value)) return null;
  return ok(value) ? value : invalid();
}
const text = (max: number) => (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const CATEGORIES = ['bill', 'prescription', 'school', 'other'];
const LOCATION_PARTS = ['address', 'neighborhood', 'city', 'state', 'country'];

/** Only these fields are stored: notes and "Informações complementares" never leave the phone. */
export function parseFamilyEvent(raw: unknown): FamilyEventInput {
  if (!raw || typeof raw !== 'object') return invalid();
  const e = raw as Record<string, unknown>;
  if (!text(300)(e.title) || !isDate(e.dueDate)) return invalid();
  const location: Record<string, string> = {};
  if (!absent(e.location)) {
    if (typeof e.location !== 'object') return invalid();
    for (const part of LOCATION_PARTS) {
      const value = optional((e.location as Record<string, unknown>)[part], text(300));
      if (value) location[part] = value;
    }
  }
  return {
    title: e.title.trim(),
    category: optional(e.category, (v): v is NonNullable<FamilyEventInput['category']> => CATEGORIES.includes(v as string)),
    dueDate: e.dueDate,
    dueTime: optional(e.dueTime, isTime),
    timezone: optional(e.timezone, text(64)) ?? 'America/Sao_Paulo',
    amountMinor: optional(e.amountMinor, (v): v is number => Number.isSafeInteger(v) && (v as number) >= 0),
    currency: optional(e.currency, (v): v is string => typeof v === 'string' && /^[A-Z]{3}$/.test(v)),
    assigneeUid: optional(e.assigneeUid, text(128)),
    assigneeHint: optional(e.assigneeHint, text(300)),
    action: optional(e.action, text(1000)),
    location: Object.keys(location).length > 0 ? location : null,
    done: e.done === true,
    endDate: optional(e.endDate, isDate),
    endTime: optional(e.endTime, isTime),
    startZone: optional(e.startZone, text(64)),
    endZone: optional(e.endZone, text(64)),
    repeat: ruleOf(e.repeat),
    exdates: datesOf(e.exdates),
    doneDates: datesOf(e.doneDates),
    participants: peopleOf(e.participants)
  };
}

const minutesOf = (date: string, time: string | null) =>
  Date.parse(`${date}T${time ?? '00:00'}:00Z`) / 60000;

/**
 * App versions from before the end and the zones do not send them. What the item has is kept, and
 * moves with the start so the duration stays; from whole days to a time (or back) the end is dropped.
 */
export function keepSchedule(current: Record<string, unknown> | undefined, sent: unknown, next: FamilyEventInput): FamilyEventInput {
  const raw = (sent ?? {}) as Record<string, unknown>;
  if (!current) return next;
  const kept = { ...next };
  if (!('repeat' in raw)) kept.repeat = (current.repeat as string | undefined) ?? null;
  if (!('exdates' in raw)) kept.exdates = (current.exdates as string[] | undefined) ?? null;
  if (!('participants' in raw)) kept.participants = (current.participants as string[] | undefined) ?? null;
  if (!('doneDates' in raw)) kept.doneDates = (current.doneDates as string[] | undefined) ?? null;
  if (!('startZone' in raw)) kept.startZone = (current.startZone as string | undefined) ?? null;
  if (!('endZone' in raw)) kept.endZone = (current.endZone as string | undefined) ?? null;
  if ('endDate' in raw || 'endTime' in raw) return kept;
  const endDate = (current.endDate as string | undefined) ?? null;
  const endTime = (current.endTime as string | undefined) ?? null;
  const oldTime = (current.dueTime as string | undefined) ?? null;
  if ((oldTime === null) !== (next.dueTime === null)) return { ...kept, endDate: null, endTime: null };
  const delta = minutesOf(next.dueDate, next.dueTime) - minutesOf(current.dueDate as string, oldTime);
  if (delta === 0 || (!endDate && !endTime)) return { ...kept, endDate, endTime };
  const moved = new Date((minutesOf(endDate ?? (current.dueDate as string), endTime) + delta) * 60000).toISOString();
  const movedDate = moved.slice(0, 10);
  return { ...kept, endDate: movedDate === next.dueDate ? null : movedDate, endTime: endTime ? moved.slice(11, 16) : null };
}

export interface FamilyComment { id: string; uid: string; text: string; at: number }
export interface FamilyChange { uid: string; action: 'shared' | 'edited' | 'rescheduled' | 'done' | 'undone'; at: number }

const commentsOf = (event: DocumentSnapshot): FamilyComment[] => event.get('comments') ?? [];
/** `commentUids` finds the comments of someone who leaves. */
const commentFields = (comments: FamilyComment[]) => ({ comments, commentUids: [...new Set(comments.map(c => c.uid))] });

/** The history of an item after a change: who did what and when, never the old contents. */
function historyAfter(current: DocumentSnapshot, next: Record<string, unknown>, uid: string, at: number): FamilyChange[] {
  if (!current.exists) return [{ uid, action: 'shared', at }];
  const old = current.data() as Record<string, unknown>;
  const changed = Object.keys(next).filter(key => !isDeepStrictEqual(next[key] ?? null, old[key] ?? null));
  const actions: FamilyChange['action'][] = [];
  if (changed.includes('done')) actions.push(next.done ? 'done' : 'undone');
  const doneCount = (v: unknown) => (Array.isArray(v) ? v.length : 0);
  if (changed.includes('doneDates')) actions.push(doneCount(next.doneDates) > doneCount(old.doneDates) ? 'done' : 'undone');
  if (changed.includes('dueDate') || changed.includes('dueTime')) actions.push('rescheduled');
  // The end moving with the start is the same change.
  const followsStart = actions.includes('rescheduled') ? ['endDate', 'endTime'] : [];
  if (changed.some(key => !['done', 'doneDates', 'dueDate', 'dueTime', ...followsStart].includes(key))) actions.push('edited');
  return [...((old.history as FamilyChange[] | undefined) ?? []), ...actions.map(action => ({ uid, action, at }))].slice(-MAX_HISTORY);
}

/** Whoever is responsible must be in the family now; otherwise it goes to `fallback`. */
async function activeAssignee(tx: Transaction, family: DocumentReference, assigneeUid: string | null, fallback: string): Promise<string> {
  if (!assigneeUid || !/^[A-Za-z0-9_-]{1,128}$/.test(assigneeUid)) return fallback;
  return (await tx.get(family.collection('members').doc(assigneeUid))).get('status') === 'active' ? assigneeUid : fallback;
}

/** Only people in the family now can be invited. */
async function activeParticipants(tx: Transaction, family: DocumentReference, uids: string[] | null): Promise<string[] | null> {
  if (!uids) return null;
  const members = await Promise.all(uids.map(uid => tx.get(family.collection('members').doc(uid))));
  const active = uids.filter((_, i) => members[i].get('status') === 'active');
  return active.length ? active : null;
}

/** Replies stay with who is still invited; a new day, time or repetition asks everybody again. */
function responsesAfter(current: DocumentSnapshot, next: FamilyEventInput): Record<string, Response> {
  if (!current.exists) return {};
  const changed = (['dueDate', 'dueTime', 'repeat'] as const).some(k => (current.get(k) ?? null) !== (next[k] ?? null));
  if (changed) return {};
  const old = (current.get('responses') as Record<string, Response> | undefined) ?? {};
  return Object.fromEntries(Object.entries(old).filter(([uid]) => next.participants?.includes(uid)));
}

const eventsSince = (now: number) => new Date(now - FAMILY_EVENT_PAST_DAYS * 24 * HOUR).toISOString().slice(0, 10);

/** Shares one of the caller's own records, or sends its new version. */
export async function saveEvent(args: { db: Firestore; uid: string; recordId: unknown; event: unknown; now?: number }): Promise<{ eventId: string; rev: number }> {
  const { db, uid, recordId } = args;
  const now = args.now ?? Date.now();
  if (typeof recordId !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(recordId)) return invalid();
  const event = parseFamilyEvent(args.event);
  const eventId = `${uid}-${recordId}`;
  return db.runTransaction(async tx => {
    const { family, role } = await requireMembership(db, uid, tx);
    requireAction(role, 'edit');
    const ref = family.collection('events').doc(eventId);
    const current = await tx.get(ref);
    const merged = keepSchedule(current.data(), args.event, event);
    const next = {
      ...merged,
      assigneeUid: await activeAssignee(tx, family, event.assigneeUid, uid),
      participants: await activeParticipants(tx, family, merged.participants)
    };
    if (!current.exists) {
      const count = await tx.get(family.collection('events').where('dueDate', '>=', eventsSince(now)).count());
      if (count.data().count >= MAX_FAMILY_EVENTS) throw new FamilyError('too-many-events');
    }
    const rev = Number(current.get('rev') ?? 0) + 1;
    tx.set(ref, {
      ...next,
      lastDate: lastDateOf(next),
      responses: responsesAfter(current, next),
      ...commentFields(commentsOf(current)),
      history: historyAfter(current, next, uid, now),
      sharedBy: uid, recordId, status: 'confirmed', rev, updatedBy: uid, updatedAt: now
    });
    return { eventId, rev };
  });
}

const checkEventId = (id: unknown): string => (typeof id === 'string' && /^[A-Za-z0-9_-]{1,240}$/.test(id) ? id : invalid());

/** Who edits (editor or above) can change any shared item. Fields that are not sent stay as they are. */
export async function updateEvent(args: { db: Firestore; uid: string; eventId: unknown; changes: unknown; now?: number }): Promise<{ rev: number }> {
  const { db, uid } = args;
  const now = args.now ?? Date.now();
  const eventId = checkEventId(args.eventId);
  const raw = (args.changes ?? {}) as Record<string, unknown>;
  if (typeof raw !== 'object' || (raw.done !== undefined && typeof raw.done !== 'boolean')) return invalid();
  return db.runTransaction(async tx => {
    const { family, role } = await requireMembership(db, uid, tx);
    requireAction(role, 'edit');
    const ref = family.collection('events').doc(eventId);
    const current = await tx.get(ref);
    if (!current.exists || !current.get('sharedBy')) throw new FamilyError('event-not-found');
    const event = parseFamilyEvent({ ...current.data(), ...raw });
    const merged = keepSchedule(current.data(), raw, event);
    const next = {
      ...merged,
      assigneeUid: await activeAssignee(tx, family, event.assigneeUid, current.get('sharedBy')),
      participants: await activeParticipants(tx, family, merged.participants)
    };
    const rev = Number(current.get('rev') ?? 0) + 1;
    tx.update(ref, { ...next, lastDate: lastDateOf(next), responses: responsesAfter(current, next), history: historyAfter(current, next, uid, now), rev, updatedBy: uid, updatedAt: now });
    return { rev };
  });
}

/** An invited member says whether they go. Any role can: it is about their own time. */
export async function respondEvent(args: { db: Firestore; uid: string; eventId: unknown; response: unknown }): Promise<void> {
  const { db, uid } = args;
  const eventId = checkEventId(args.eventId);
  if (!RESPONSES.includes(args.response as Response)) return invalid();
  await db.runTransaction(async tx => {
    const { family } = await requireMembership(db, uid, tx);
    const current = await tx.get(family.collection('events').doc(eventId));
    if (!current.exists || !current.get('sharedBy')) throw new FamilyError('event-not-found');
    if (!(current.get('participants') as string[] | undefined)?.includes(uid)) throw new FamilyError('not-participant');
    tx.update(current.ref, { [`responses.${uid}`]: args.response });
  });
}

/** Adds a comment that the whole family sees. It does not change the item itself (`rev`). */
export async function addComment(args: { db: Firestore; uid: string; eventId: unknown; text: unknown; now?: number }): Promise<{ commentId: string }> {
  const { db, uid } = args;
  const eventId = checkEventId(args.eventId);
  if (!text(MAX_COMMENT_CHARS)(args.text)) throw new FamilyError('comment-invalid');
  const comment: FamilyComment = { id: randomUUID(), uid, text: args.text.trim(), at: args.now ?? Date.now() };
  await db.runTransaction(async tx => {
    const { family, role } = await requireMembership(db, uid, tx);
    requireAction(role, 'comment');
    const current = await tx.get(family.collection('events').doc(eventId));
    if (!current.exists || !current.get('sharedBy')) throw new FamilyError('event-not-found');
    const comments = commentsOf(current);
    if (comments.length >= MAX_COMMENTS) throw new FamilyError('too-many-comments');
    tx.update(current.ref, commentFields([...comments, comment]));
  });
  return { commentId: comment.id };
}

/** Each person deletes their own comments; the owner and administrators delete any. */
export async function deleteComment(args: { db: Firestore; uid: string; eventId: unknown; commentId: unknown }): Promise<void> {
  const { db, uid, commentId } = args;
  const eventId = checkEventId(args.eventId);
  await db.runTransaction(async tx => {
    const { family, role } = await requireMembership(db, uid, tx);
    const current = await tx.get(family.collection('events').doc(eventId));
    const comments = current.exists ? commentsOf(current) : [];
    const comment = comments.find(c => c.id === commentId);
    if (!comment) return;
    if (comment.uid !== uid) requireAction(role, 'manage');
    tx.update(current.ref, commentFields(comments.filter(c => c !== comment)));
  });
}

/** Stops sharing. Who shared it always can, whatever their role; the owner and administrators can too; the record on the person's phone is not touched. */
export async function deleteEvent(args: { db: Firestore; uid: string; eventId: unknown }): Promise<void> {
  const { db, uid } = args;
  const eventId = checkEventId(args.eventId);
  await db.runTransaction(async tx => {
    const { family, role } = await requireMembership(db, uid, tx);
    const ref = family.collection('events').doc(eventId);
    const current = await tx.get(ref);
    // Documents without `sharedBy` belong to the document flow and have their own deletion.
    if (!current.exists || !current.get('sharedBy')) return;
    if (current.get('sharedBy') !== uid) requireAction(role, 'manage');
    tx.delete(ref);
  });
}

// ---------------------------------------------------------------------------
// What the phone shows
// ---------------------------------------------------------------------------

/** The caller's family with its members and shared items, or null. Invites come without their codes, only for who manages. */
export async function readFamily(args: { db: Firestore; uid: string; billingEnforced: boolean; now?: number }) {
  const { db, uid } = args;
  const now = args.now ?? Date.now();
  const membership = await membershipOf(db, uid);
  if (!membership) {
    const sub = (await db.doc(subscriptionDocPath(uid)).get()).data();
    return { family: null, canCreate: familyCapacity(sub, now, args.billingEnforced) >= 2, events: [], eventsSince: null };
  }
  const { family, fid, role, ownerUid } = membership;
  const since = eventsSince(now);
  const shared = family.collection('events');
  const [availability, external, members, invites, recent, running] = await Promise.all([
    family.collection('availability').get(),
    family.collection('external').get(),
    activeMembers(family).get(),
    CAN[role].includes('manage') ? pendingInvites(family).get() : null,
    shared.where('dueDate', '>=', since).get(),
    // Series that started long ago and are still happening.
    shared.where('lastDate', '>=', since).get()
  ]);
  const events = [...new Map([...recent.docs, ...running.docs].map(d => [d.id, d])).values()];
  const sub = (await db.doc(subscriptionDocPath(ownerUid)).get()).data();
  const capacity = familyCapacity(sub, now, args.billingEnforced);
  /** When each member who authorized it last sent their busy times. */
  const availableAt = new Map(availability.docs.map(d => [d.id, d.get('updatedAt') as number]));
  const seenOutside = new Set(external.docs.map(d => d.id));
  return {
    family: {
      fid,
      role,
      maxMembers: capacity,
      /** Members use the owner's allowance (same rule as quota.ts). */
      sharedAi: isEntitlementActive(sub, now) && sub?.plan === 'familia',
      members: members.docs
        .map(m => ({ uid: m.id, role: roleOf(m.get('role')), displayName: (m.get('displayName') as string | null) ?? null, availabilityAt: availableAt.get(m.id) ?? null, externalOk: seenOutside.has(m.id) }))
        .sort((a, b) => Number(b.role === 'owner') - Number(a.role === 'owner') || a.uid.localeCompare(b.uid)),
      invites: (invites?.docs ?? [])
        .filter(i => i.get('expiresAt') > now)
        .map(i => ({ id: i.id, role: roleOf(i.get('role') ?? 'editor'), expiresAt: i.get('expiresAt') as number }))
        .sort((a, b) => a.expiresAt - b.expiresAt)
    },
    canCreate: false,
    eventsSince: since,
    events: events.filter(d => d.get('sharedBy')).map(d => {
      const { status: _status, updatedBy: _by, commentUids: _uids, lastDate: _last, ...event } = d.data();
      return { ...event, id: d.id };
    })
  };
}
