import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp, deleteApp, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

const app = getApps()[0] ?? initializeApp({ projectId: 'demo-lifesnap' });
const db = getFirestore(app);
const require = createRequire(import.meta.url);
const api = require('../functions/lib/index.js');
const family = require('../functions/lib/family.js');
const { subscriptionDocPath } = require('../functions/lib/billing.js');
const { deleteAccountData } = require('../functions/lib/account.js');

const users = [];
const newUid = () => { const uid = `f-${randomUUID().replaceAll('-', '')}`; users.push(uid); return uid; };
const call = (name, uid, data = {}) =>
  api[name].run({ data, auth: uid ? { uid, token: { uid, name: `Nome ${uid.slice(2, 6)}`, email: 'segredo@example.com' } } : null, rawRequest: {} });
const reason = expected => error => {
  assert.equal(error.details?.reason, expected);
  return true;
};
const plan = (uid, values = {}) =>
  db.doc(subscriptionDocPath(uid)).set({ entitled: true, expiryTimeMillis: Date.now() + 864e5, plan: 'familia', monthlyQuota: 750, maxMembers: 4, ...values });
const owner = async values => { const uid = newUid(); await plan(uid, values); return uid; };
const invite = uid => call('createFamilyInvite', uid);
/** A family with one member who joined through a real invite. */
const pair = async values => {
  const boss = await owner(values);
  const member = newUid();
  const { fid } = await call('acceptFamilyInvite', member, { code: (await invite(boss)).code });
  return { boss, member, fid };
};
const event = { title: 'Dentista', category: 'other', dueDate: '2099-01-10', dueTime: '15:00', timezone: 'America/Sao_Paulo', done: false };

after(async () => {
  for (const uid of users) {
    await family.leaveFamily({ db, uid });
    await db.recursiveDelete(db.doc(`users/${uid}`));
  }
  if (getApps().length) await deleteApp(app);
});

test('every family function requires sign-in, and items require a family', async () => {
  for (const name of ['getMyFamily', 'createFamilyInvite', 'revokeFamilyInvite', 'acceptFamilyInvite', 'removeFamilyMember', 'leaveFamily', 'saveFamilyEvent', 'updateFamilyEvent', 'deleteFamilyEvent']) {
    await assert.rejects(call(name, null), { code: 'unauthenticated' }, name);
  }
  const uid = newUid();
  await assert.rejects(call('saveFamilyEvent', uid, { recordId: 'r1', event }), reason('not-in-family'));
  await assert.rejects(call('updateFamilyEvent', uid, { eventId: 'x-1', changes: { done: true } }), reason('not-in-family'));
  await assert.rejects(call('deleteFamilyEvent', uid, { eventId: 'x-1' }), reason('not-in-family'));
  assert.deepEqual(await call('getMyFamily', uid), { family: null, canCreate: false, events: [], eventsSince: null });
});

test('only an active Família plan (or the reviewer access) can invite', async () => {
  await assert.rejects(invite(newUid()), reason('family-plan-required'));
  await assert.rejects(invite(await owner({ plan: 'gold', maxMembers: 1 })), reason('family-plan-required'));
  await assert.rejects(invite(await owner({ expiryTimeMillis: Date.now() - 1 })), reason('family-plan-required'));
  assert.ok((await invite(await owner({ plan: 'reviewer', maxMembers: 1 }))).code);
});

test('the invite code is never stored, only its hash, and neither is any email', async () => {
  const { boss, member, fid } = await pair();
  const { code, inviteId, expiresAt } = await invite(boss);
  assert.match(code, /^[2-9A-Z]{4}-[2-9A-Z]{4}-[2-9A-Z]{4}$/);
  assert.ok(Math.abs(expiresAt - Date.now() - 48 * 36e5) < 60000);
  const stored = (await db.doc(`families/${fid}/invites/${inviteId}`).get()).data();
  assert.equal(stored.tokenHash, family.inviteCodeHash(code));
  const everything = JSON.stringify([stored, (await db.doc(`families/${fid}`).get()).data(), (await db.doc(`families/${fid}/members/${member}`).get()).data()]);
  assert.equal(everything.includes(code) || everything.includes(code.replaceAll('-', '')) || everything.includes('segredo'), false);
  const seen = await call('getMyFamily', boss);
  assert.deepEqual(seen.family.invites, [{ id: inviteId, expiresAt }]);
  assert.deepEqual((await call('getMyFamily', member)).family.invites, []);
});

test('a code typed in lower case, with spaces, adds an active member and is consumed', async () => {
  const boss = await owner();
  const member = newUid();
  const { code, inviteId } = await invite(boss);
  const typed = ` ${code.toLowerCase().replaceAll('-', ' ')} `;
  const { fid } = await call('acceptFamilyInvite', member, { code: typed });
  const saved = (await db.doc(`families/${fid}/invites/${inviteId}`).get()).data();
  assert.equal(saved.status, 'consumed');
  assert.equal(saved.consumedBy, member);
  assert.ok(saved.consumedAt);
  const mine = (await call('getMyFamily', member)).family;
  assert.deepEqual([mine.role, mine.sharedAi, mine.members.map(m => [m.uid, m.role])], ['member', true, [[boss, 'owner'], [member, 'member']]]);
  // Repeating after a lost answer works for the same person only.
  assert.deepEqual(await call('acceptFamilyInvite', member, { code }), { fid });
  await assert.rejects(call('acceptFamilyInvite', newUid(), { code }), reason('invite-used'));
});

test('two people racing for one invite: only one gets in', async () => {
  const { code } = await invite(await owner());
  const people = [newUid(), newUid(), newUid()];
  const results = await Promise.allSettled(people.map(uid => call('acceptFamilyInvite', uid, { code })));
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
});

test('expired, revoked and unknown codes are refused, and guessing is limited', async () => {
  const boss = await owner();
  const old = await family.createInvite({ db, uid: boss, displayName: null, billingEnforced: true, now: Date.now() - 49 * 36e5 });
  const uid = newUid();
  await assert.rejects(call('acceptFamilyInvite', uid, { code: old.code }), reason('invite-expired'));
  const revoked = await invite(boss);
  await call('revokeFamilyInvite', boss, { inviteId: revoked.inviteId });
  await assert.rejects(call('acceptFamilyInvite', uid, { code: revoked.code }), reason('invite-invalid'));
  for (let i = 0; i < family.MAX_INVITE_ATTEMPTS; i++) {
    await assert.rejects(call('acceptFamilyInvite', uid, { code: i % 2 ? '2222-2222-2222' : 'nada' }), reason('invite-invalid'));
  }
  const good = await invite(boss);
  await assert.rejects(call('acceptFamilyInvite', uid, { code: good.code }), reason('too-many-attempts'));
});

test('the plan size counts members and pending invites, and is checked again when joining', async () => {
  const boss = await owner({ maxMembers: 3 });
  const first = await invite(boss);
  const second = await invite(boss);
  await assert.rejects(invite(boss), reason('family-full'));
  await call('acceptFamilyInvite', newUid(), { code: first.code });
  await plan(boss, { maxMembers: 2 });
  await assert.rejects(call('acceptFamilyInvite', newUid(), { code: second.code }), reason('family-full'));
  await plan(boss, { entitled: false });
  await assert.rejects(call('acceptFamilyInvite', newUid(), { code: second.code }), reason('family-plan-required'));
});

test('members cannot invite, remove or cancel invites, and one person has one family', async () => {
  const { boss, member } = await pair();
  await plan(member);
  await assert.rejects(invite(member), reason('owner-only'));
  await assert.rejects(call('removeFamilyMember', member, { uid: boss }), reason('owner-only'));
  const pending = await invite(boss);
  await assert.rejects(call('revokeFamilyInvite', member, { inviteId: pending.inviteId }), reason('owner-only'));
  const other = await invite(await owner());
  await assert.rejects(call('acceptFamilyInvite', member, { code: other.code }), reason('already-in-family'));
  await assert.rejects(call('acceptFamilyInvite', boss, { code: other.code }), reason('already-in-family'));
  await assert.rejects(call('removeFamilyMember', boss, { uid: boss }), reason('member-not-found'));
});

test('members see and change shared items; other families cannot', async () => {
  const { boss, member } = await pair();
  const stranger = (await pair()).member;
  const { eventId, rev } = await call('saveFamilyEvent', boss, {
    recordId: 'rec-1', event: { ...event, assigneeUid: member, notes: ['particular'], additionalInfo: 'particular', location: { city: 'Vitória', other: 'x' } }
  });
  assert.equal(rev, 1);
  const [seen] = (await call('getMyFamily', member)).events;
  assert.equal(JSON.stringify(seen).includes('particular'), false);
  assert.deepEqual([seen.id, seen.sharedBy, seen.recordId, seen.assigneeUid, seen.location], [eventId, boss, 'rec-1', member, { city: 'Vitória' }]);
  assert.deepEqual(await call('updateFamilyEvent', member, { eventId, changes: { done: true, title: 'outro' } }), { rev: 2 });
  await call('updateFamilyEvent', member, { eventId, changes: { dueDate: '2099-02-01' } });
  const [moved] = (await call('getMyFamily', boss)).events;
  assert.deepEqual([moved.title, moved.done, moved.dueDate, moved.dueTime, moved.rev], ['Dentista', true, '2099-02-01', null, 3]);
  await assert.rejects(call('updateFamilyEvent', stranger, { eventId, changes: { done: false } }), reason('event-not-found'));
  assert.deepEqual((await call('getMyFamily', stranger)).events, []);
  await assert.rejects(call('deleteFamilyEvent', member, { eventId }), reason('owner-only'));
  // Another member's record id never overwrites someone else's item.
  const own = await call('saveFamilyEvent', member, { recordId: 'rec-1', event });
  assert.notEqual(own.eventId, eventId);
  await call('deleteFamilyEvent', boss, { eventId: own.eventId });
  await call('deleteFamilyEvent', boss, { eventId });
  assert.deepEqual((await call('getMyFamily', member)).events, []);
});

test('invalid items are refused and an outsider can never be responsible', async () => {
  const { boss } = await pair();
  for (const bad of [null, {}, { ...event, dueDate: '2026-02-30' }, { ...event, dueTime: '25:00' }, { ...event, title: ' ' }, { ...event, amountMinor: -1 }, { ...event, category: 'x' }, { ...event, location: 'casa' }]) {
    await assert.rejects(call('saveFamilyEvent', boss, { recordId: 'r', event: bad }), reason('event-invalid'));
  }
  await assert.rejects(call('saveFamilyEvent', boss, { recordId: 'a/b', event }), reason('event-invalid'));
  const { eventId } = await call('saveFamilyEvent', boss, { recordId: 'r', event: { ...event, assigneeUid: newUid() } });
  assert.equal((await call('getMyFamily', boss)).events.find(e => e.id === eventId).assigneeUid, boss);
});

test('a removed member loses access at once and what they shared leaves the family; they can be invited again', async () => {
  const { boss, member, fid } = await pair();
  await call('saveFamilyEvent', member, { recordId: 'r1', event });
  const kept = await call('saveFamilyEvent', boss, { recordId: 'r2', event });
  await call('removeFamilyMember', boss, { uid: member });
  const saved = (await db.doc(`families/${fid}/members/${member}`).get()).data();
  assert.equal(saved.status, 'revoked');
  assert.equal(saved.displayName, undefined);
  assert.equal((await call('getMyFamily', member)).family, null);
  await assert.rejects(call('updateFamilyEvent', member, { eventId: kept.eventId, changes: { done: true } }), reason('not-in-family'));
  await assert.rejects(api.listDemoEvents.run({ data: { fid }, auth: { uid: member, token: {} }, rawRequest: {} }), { code: 'permission-denied' });
  assert.deepEqual((await call('getMyFamily', boss)).events.map(e => e.id), [kept.eventId]);
  await call('acceptFamilyInvite', member, { code: (await invite(boss)).code });
  assert.equal((await call('getMyFamily', member)).family.fid, fid);
});

test('a member can leave; when the owner leaves, the family is erased for everybody', async () => {
  const { boss, member, fid } = await pair();
  await assert.rejects(call('leaveFamily', member), { code: 'invalid-argument' });
  await call('leaveFamily', member, { confirm: true });
  assert.equal((await db.doc(`families/${fid}/members/${member}`).get()).get('status'), 'revoked');
  await call('acceptFamilyInvite', member, { code: (await invite(boss)).code });
  const pending = await invite(boss);
  await call('saveFamilyEvent', member, { recordId: 'r1', event });
  await call('leaveFamily', boss, { confirm: true });
  assert.equal((await db.doc(`families/${fid}`).get()).exists, false);
  assert.equal((await db.collection(`families/${fid}/events`).get()).size, 0);
  assert.equal((await db.doc(family.familyPointerPath(member)).get()).exists, false);
  await assert.rejects(call('acceptFamilyInvite', newUid(), { code: pending.code }), reason('invite-invalid'));
});

test('a family that was being erased when the server failed is finished on the next try', async () => {
  const { boss, fid } = await pair();
  await db.doc(`families/${fid}`).update({ status: 'deleting' });
  assert.equal((await call('getMyFamily', boss)).family, null);
  await invite(boss);
  assert.equal((await db.doc(`families/${fid}`).get()).exists, false);
  assert.notEqual((await call('getMyFamily', boss)).family.fid, fid);
});

test('deleting an account leaves the family, or ends it when the person owns it', async () => {
  const { boss, member, fid } = await pair();
  await call('saveFamilyEvent', member, { recordId: 'r1', event });
  await deleteAccountData({ db, uid: member, deleteLogin: async () => {} });
  assert.deepEqual((await call('getMyFamily', boss)).events, []);
  await deleteAccountData({ db, uid: boss, deleteLogin: async () => {} });
  assert.equal((await db.doc(`families/${fid}`).get()).exists, false);
});
