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
  for (const name of ['getMyFamily', 'createFamilyInvite', 'revokeFamilyInvite', 'acceptFamilyInvite', 'removeFamilyMember', 'leaveFamily', 'saveFamilyEvent', 'updateFamilyEvent', 'deleteFamilyEvent', 'setFamilyMemberRole', 'addFamilyComment', 'deleteFamilyComment']) {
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
  assert.deepEqual(seen.family.invites, [{ id: inviteId, role: 'editor', expiresAt }]);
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
  assert.deepEqual([mine.role, mine.sharedAi, mine.members.map(m => [m.uid, m.role])], ['editor', true, [[boss, 'owner'], [member, 'editor']]]);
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
  await assert.rejects(invite(member), reason('role-not-allowed'));
  await assert.rejects(call('removeFamilyMember', member, { uid: boss }), reason('role-not-allowed'));
  const pending = await invite(boss);
  await assert.rejects(call('revokeFamilyInvite', member, { inviteId: pending.inviteId }), reason('role-not-allowed'));
  const other = await invite(await owner());
  await assert.rejects(call('acceptFamilyInvite', member, { code: other.code }), reason('already-in-family'));
  await assert.rejects(call('acceptFamilyInvite', boss, { code: other.code }), reason('already-in-family'));
  await assert.rejects(call('removeFamilyMember', boss, { uid: boss }), reason('role-not-allowed'));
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
  assert.deepEqual(await call('updateFamilyEvent', member, { eventId, changes: { done: true, sharedBy: member, extra: 'x' } }), { rev: 2 });
  await call('updateFamilyEvent', member, { eventId, changes: { dueDate: '2099-02-01', dueTime: null } });
  const [moved] = (await call('getMyFamily', boss)).events;
  assert.deepEqual([moved.title, moved.done, moved.dueDate, moved.dueTime, moved.rev, moved.sharedBy, moved.extra], ['Dentista', true, '2099-02-01', null, 3, boss, undefined]);
  await assert.rejects(call('updateFamilyEvent', stranger, { eventId, changes: { done: false } }), reason('event-not-found'));
  assert.deepEqual((await call('getMyFamily', stranger)).events, []);
  await assert.rejects(call('deleteFamilyEvent', member, { eventId }), reason('role-not-allowed'));
  // Another member's record id never overwrites someone else's item.
  const own = await call('saveFamilyEvent', member, { recordId: 'rec-1', event });
  assert.notEqual(own.eventId, eventId);
  await call('deleteFamilyEvent', boss, { eventId: own.eventId });
  await call('deleteFamilyEvent', boss, { eventId });
  assert.deepEqual((await call('getMyFamily', member)).events, []);
});

test('an older app, which does not send the end or the zones, keeps them and moves the end with the start', async () => {
  const { boss, member } = await pair();
  const full = { ...event, endDate: null, endTime: '16:00', startZone: 'Europe/Lisbon', endZone: 'Europe/Lisbon' };
  const { eventId } = await call('saveFamilyEvent', boss, { recordId: 'r', event: full });
  const read = async () => (await call('getMyFamily', boss)).events[0];
  const schedule = e => [e.dueDate, e.dueTime, e.endDate, e.endTime, e.startZone];
  await call('saveFamilyEvent', boss, { recordId: 'r', event: { ...event, title: 'Outro' } });
  assert.deepEqual(schedule(await read()), ['2099-01-10', '15:00', null, '16:00', 'Europe/Lisbon']);
  await call('updateFamilyEvent', member, { eventId, changes: { dueTime: '23:30' } });
  assert.deepEqual(schedule(await read()), ['2099-01-10', '23:30', '2099-01-11', '00:30', 'Europe/Lisbon']);
  assert.equal((await read()).history.at(-1).action, 'rescheduled');
  // From a time to whole days there is no duration to keep.
  await call('updateFamilyEvent', member, { eventId, changes: { dueTime: null } });
  assert.deepEqual(schedule(await read()), ['2099-01-10', null, null, null, 'Europe/Lisbon']);
  // The new app clears a field by sending null.
  await call('updateFamilyEvent', member, { eventId, changes: { startZone: null, endZone: null } });
  assert.equal((await read()).startZone, null);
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

/** A family with one member of each role, all through real invites. */
const everyRole = async () => {
  const boss = await owner({ maxMembers: 6 });
  const people = { owner: boss };
  for (const role of ['admin', 'editor', 'commenter', 'viewer']) {
    people[role] = newUid();
    const { code } = await call('createFamilyInvite', boss, { role });
    await call('acceptFamilyInvite', people[role], { code });
  }
  return people;
};
const allowed = async (promise) => {
  try { await promise; return true; } catch (error) { assert.equal(error.details?.reason, 'role-not-allowed'); return false; }
};

test('each role can do exactly what the approved table says', async () => {
  const people = await everyRole();
  const { eventId } = await call('saveFamilyEvent', people.owner, { recordId: 'r', event });
  const table = {};
  for (const [role, uid] of Object.entries(people)) {
    const mine = await call('getMyFamily', uid);
    assert.deepEqual([mine.family.role, mine.events.length], [role, 1]);
    table[role] = [
      await allowed(call('addFamilyComment', uid, { eventId, text: 'oi' })),
      await allowed(call('updateFamilyEvent', uid, { eventId, changes: { done: true } })),
      await allowed(call('updateFamilyEvent', uid, { eventId, changes: { title: 'Novo título' } })),
      await allowed(call('saveFamilyEvent', uid, { recordId: 'mine', event })),
      await allowed(call('createFamilyInvite', uid, { role: 'viewer' })),
    ];
    if (table[role][4]) {
      const { invites } = (await call('getMyFamily', uid)).family;
      await call('revokeFamilyInvite', uid, { inviteId: invites[0].id });
    }
    if (table[role][3]) await call('deleteFamilyEvent', uid, { eventId: `${uid}-mine` });
  }
  assert.deepEqual(table, {
    owner: [true, true, true, true, true],
    admin: [true, true, true, true, true],
    editor: [true, true, true, true, false],
    commenter: [true, false, false, false, false],
    viewer: [false, false, false, false, false]
  });
});

test('roles: only the owner chooses administrators, and nobody touches the owner', async () => {
  const { owner: boss, admin, editor, viewer } = await everyRole();
  const set = (by, uid, role) => call('setFamilyMemberRole', by, { uid, role });
  await set(admin, viewer, 'commenter');
  assert.equal((await call('getMyFamily', viewer)).family.role, 'commenter');
  await assert.rejects(set(admin, viewer, 'admin'), reason('owner-only'));
  await assert.rejects(call('createFamilyInvite', admin, { role: 'admin' }), reason('owner-only'));
  await assert.rejects(set(admin, boss, 'viewer'), reason('role-not-allowed'));
  await assert.rejects(set(boss, boss, 'viewer'), reason('role-not-allowed'));
  await assert.rejects(set(editor, viewer, 'editor'), reason('role-not-allowed'));
  await assert.rejects(set(editor, editor, 'admin'), reason('role-not-allowed'));
  for (const bad of ['owner', 'member', 'x', undefined]) await assert.rejects(set(boss, viewer, bad), reason('role-invalid'));
  await assert.rejects(set(boss, newUid(), 'editor'), reason('member-not-found'));
  await set(boss, editor, 'admin');
  await assert.rejects(set(admin, editor, 'viewer'), reason('owner-only'));
  await assert.rejects(call('removeFamilyMember', admin, { uid: boss }), reason('role-not-allowed'));
  await call('removeFamilyMember', admin, { uid: editor });
  assert.equal((await call('getMyFamily', editor)).family, null);
});

test('invites of an administrator use the plan of the owner and die with the role', async () => {
  const { boss, member: admin } = await pair({ maxMembers: 4 });
  await call('setFamilyMemberRole', boss, { uid: admin, role: 'admin' });
  const first = await call('createFamilyInvite', admin, { role: 'viewer' });
  const guest = newUid();
  await call('acceptFamilyInvite', guest, { code: first.code });
  assert.equal((await call('getMyFamily', guest)).family.role, 'viewer');
  const second = await invite(admin);
  await call('setFamilyMemberRole', boss, { uid: admin, role: 'editor' });
  assert.deepEqual((await call('getMyFamily', boss)).family.invites, []);
  await assert.rejects(call('acceptFamilyInvite', newUid(), { code: second.code }), reason('invite-invalid'));
  await call('setFamilyMemberRole', boss, { uid: admin, role: 'admin' });
  const third = await invite(admin);
  await call('removeFamilyMember', boss, { uid: admin });
  await assert.rejects(call('acceptFamilyInvite', admin, { code: third.code }), reason('invite-invalid'));
});

test('members from before the roles existed are editors', async () => {
  const { boss, member, fid } = await pair();
  await db.doc(`families/${fid}/members/${member}`).update({ role: 'member' });
  assert.equal((await call('getMyFamily', member)).family.role, 'editor');
  assert.equal((await call('getMyFamily', boss)).family.members[1].role, 'editor');
  await call('saveFamilyEvent', member, { recordId: 'r', event });
});

test('someone who can no longer edit still takes back what they shared', async () => {
  const { boss, member } = await pair();
  const { eventId } = await call('saveFamilyEvent', member, { recordId: 'r', event });
  await call('setFamilyMemberRole', boss, { uid: member, role: 'viewer' });
  await assert.rejects(call('saveFamilyEvent', member, { recordId: 'r', event }), reason('role-not-allowed'));
  await call('deleteFamilyEvent', member, { eventId });
  assert.deepEqual((await call('getMyFamily', boss)).events, []);
});

test('comments: seen by all, survive edits, deleted by the author or who manages, and leave with the person', async () => {
  const { owner: boss, editor, commenter, viewer } = await everyRole();
  const { eventId } = await call('saveFamilyEvent', boss, { recordId: 'r', event });
  const a = await call('addFamilyComment', commenter, { eventId, text: ' Eu levo ' });
  const b = await call('addFamilyComment', editor, { eventId, text: 'Combinado' });
  await call('saveFamilyEvent', boss, { recordId: 'r', event: { ...event, title: 'Dentista da Ana' } });
  const read = async uid => (await call('getMyFamily', uid)).events[0];
  assert.deepEqual((await read(viewer)).comments.map(c => [c.uid, c.text]), [[commenter, 'Eu levo'], [editor, 'Combinado']]);
  assert.equal((await read(viewer)).rev, 2, 'a comment is not a change of the item');
  await assert.rejects(call('deleteFamilyComment', commenter, { eventId, commentId: b.commentId }), reason('role-not-allowed'));
  await call('deleteFamilyComment', commenter, { eventId, commentId: a.commentId });
  await call('addFamilyComment', commenter, { eventId, text: 'De novo' });
  await call('deleteFamilyComment', boss, { eventId, commentId: b.commentId });
  await call('removeFamilyMember', boss, { uid: commenter });
  assert.deepEqual((await read(viewer)).comments, []);
  for (const bad of ['', '  ', 'x'.repeat(501), 3, null]) await assert.rejects(call('addFamilyComment', boss, { eventId, text: bad }), reason('comment-invalid'));
  await assert.rejects(call('addFamilyComment', boss, { eventId: 'nada', text: 'oi' }), reason('event-not-found'));
});

test('the history says who did what, without repeating what did not change, and is limited', async () => {
  const { boss, member } = await pair();
  const { eventId } = await call('saveFamilyEvent', boss, { recordId: 'r', event });
  await call('saveFamilyEvent', boss, { recordId: 'r', event });
  await call('updateFamilyEvent', member, { eventId, changes: { done: true } });
  await call('updateFamilyEvent', member, { eventId, changes: { title: 'Outro', dueDate: '2099-03-01' } });
  const history = async () => (await call('getMyFamily', boss)).events[0].history;
  assert.deepEqual((await history()).map(h => [h.uid, h.action]), [[boss, 'shared'], [member, 'done'], [member, 'rescheduled'], [member, 'edited']]);
  for (let i = 0; i < family.MAX_HISTORY; i++) await call('updateFamilyEvent', member, { eventId, changes: { done: i % 2 === 1 } });
  assert.equal((await history()).length, family.MAX_HISTORY);
});

test('a repeating item keeps its rule, stays listed while it goes on and survives an older app', async () => {
  const { boss, member } = await pair();
  const weekly = { ...event, dueDate: '2020-01-06', endDate: '2020-01-06', endTime: '16:00', repeat: 'FREQ=WEEKLY' };
  const { eventId } = await call('saveFamilyEvent', boss, { recordId: 'w', event: weekly });
  const read = async () => (await call('getMyFamily', member)).events.find(e => e.id === eventId);
  assert.equal((await read()).repeat, 'FREQ=WEEKLY', 'it began long ago and has no end');
  assert.equal((await read()).lastDate, undefined);
  await call('updateFamilyEvent', member, { eventId, changes: { doneDates: ['2020-01-13'] } });
  await call('saveFamilyEvent', boss, { recordId: 'w', event: { ...event, dueDate: '2020-01-06', title: 'App antigo' } });
  const kept = await read();
  assert.equal(kept.repeat, 'FREQ=WEEKLY');
  assert.deepEqual(kept.doneDates, ['2020-01-13']);
  await call('updateFamilyEvent', member, { eventId, changes: { repeat: 'FREQ=WEEKLY;UNTIL=20200301' } });
  assert.equal(await read(), undefined, 'a series that ended long ago is history');
  await assert.rejects(call('saveFamilyEvent', boss, { recordId: 'x', event: { ...event, repeat: 'sempre' } }));
});

test('busy times are kept only while authorized and never include a title', async () => {
  const { boss, member, fid } = await pair();
  const hour = 36e5;
  const from = Math.ceil(Date.now() / hour) * hour + 24 * hour;
  const stored = db.doc(`families/${fid}/availability/${member}`);
  const availableAt = async () => (await call('getMyFamily', boss)).family.members.find(m => m.uid === member).availabilityAt;

  await call('setFamilyAvailability', member, { blocks: [{ from, to: from + 2 * hour, title: 'Segredo' }] });
  assert.deepEqual((await stored.get()).data().blocks, [{ from, to: from + 2 * hour }]);
  assert.ok(await availableAt());

  const search = { people: [member], windows: [{ from, to: from + 6 * hour }], minutes: 60, mine: [{ from: from + 2 * hour, to: from + 3 * hour }] };
  const found = await call('findFamilyTime', boss, search);
  assert.equal(found.slots[0].from, from + 3 * hour, 'after what both have');
  assert.equal(found.ranked, false);
  assert.ok(found.updatedAt[member]);

  await call('setFamilyAvailability', member, { blocks: null });
  assert.equal((await stored.get()).exists, false);
  assert.equal(await availableAt(), null);
  assert.equal((await call('findFamilyTime', boss, search)).updatedAt[member], null);

  await call('setFamilyAvailability', member, { blocks: [] });
  await call('removeFamilyMember', boss, { uid: member });
  assert.equal((await stored.get()).exists, false, 'leaving erases them');
  await assert.rejects(call('findFamilyTime', boss, search), reason('member-not-found'));
});

test('searching with others needs a family and a role that edits; alone needs neither', async () => {
  const { boss, member } = await pair();
  const from = Date.now() + 864e5;
  const search = people => ({ people, windows: [{ from, to: from + 36e5 }], minutes: 30, mine: [] });
  const alone = newUid();
  assert.ok((await call('findFamilyTime', alone, search([]))).slots.length);
  await assert.rejects(call('findFamilyTime', alone, search([boss])), reason('not-in-family'));
  await call('setFamilyMemberRole', boss, { uid: member, role: 'viewer' });
  await assert.rejects(call('findFamilyTime', member, search([boss])), reason('role-not-allowed'));
  await assert.rejects(call('findFamilyTime', boss, { ...search([member]), minutes: 0 }), reason('search-invalid'));
  await assert.rejects(call('findFamilyTime', null, search([])), { code: 'unauthenticated' });
});

test('invited members answer; answers last until the time changes', async () => {
  const { boss, member } = await pair();
  const shared = { ...event, participants: [member, 'someone-else'] };
  const { eventId } = await call('saveFamilyEvent', boss, { recordId: 'p', event: shared });
  const read = async () => (await call('getMyFamily', boss)).events.find(e => e.id === eventId);
  assert.deepEqual((await read()).participants, [member]);
  await assert.rejects(call('respondFamilyEvent', boss, { eventId, response: 'yes' }), reason('not-participant'));
  await call('respondFamilyEvent', member, { eventId, response: 'yes' });
  await call('saveFamilyEvent', boss, { recordId: 'p', event: { ...event, title: 'App antigo' } });
  assert.deepEqual([(await read()).participants, (await read()).responses], [[member], { [member]: 'yes' }]);
  await call('updateFamilyEvent', boss, { eventId, changes: { dueTime: '16:00' } });
  assert.deepEqual((await read()).responses, {});
});

const HOURS = 36e5;
const viewerSetup = async () => {
  const { boss, member, fid } = await pair();
  const guest = newUid();
  const day = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10);
  const at = time => Date.parse(`${day}T${time}:00-03:00`);
  const item = (title, assigneeUid, extra = {}) => ({ ...event, title, dueDate: day, dueTime: '10:00', endTime: '11:00', endDate: null, assigneeUid, amountMinor: 999, currency: 'BRL', action: 'segredo', ...extra });
  await call('saveFamilyEvent', boss, { recordId: 'a', event: item('Dentista', boss, { location: { city: 'Vitória' } }) });
  await call('saveFamilyEvent', member, { recordId: 'b', event: item('Reunião', member) });
  await call('saveFamilyEvent', boss, { recordId: 'c', event: item('Fora da janela', boss, { dueTime: '20:00', endTime: '21:00' }) });
  await call('setFamilyAvailability', boss, { blocks: [{ from: at('10:00'), to: at('11:00') }, { from: at('14:00'), to: at('15:00') }] });
  const period = { from: at('08:00'), to: at('18:00') };
  return { boss, member, fid, guest, at, period };
};
const invited = async (boss, guest, data) => {
  const { code, viewerId } = await call('createViewerCode', boss, data);
  const { viewingId } = await call('acceptViewerCode', guest, { code });
  return { code, viewerId, viewingId };
};

test('a viewer sees only the authorized members, the period and the level of the invite', async () => {
  const { boss, member, guest, at, period } = await viewerSetup();
  const { viewingId } = await invited(boss, guest, { members: [boss, member], level: 'details', period });
  const seen = await call('getViewedAgenda', guest, { viewingId });
  assert.deepEqual(seen.members.map(m => m.authorized), [true, false], 'who did not authorize shows nothing');
  assert.deepEqual(seen.items.map(i => [i.title, i.from, i.to, i.location]),
    [['Dentista', at('10:00'), at('11:00'), 'Vitória'], [undefined, at('14:00'), at('15:00'), undefined]]);
  assert.doesNotMatch(JSON.stringify(seen), /999|segredo|Reunião|Fora da janela/);

  await call('setExternalViewConsent', member, { enabled: true });
  assert.ok((await call('getViewedAgenda', guest, { viewingId })).items.some(i => i.title === 'Reunião'));

  const other = newUid();
  const busy = await invited(boss, other, { members: [boss], level: 'busy', period });
  const only = await call('getViewedAgenda', other, { viewingId: busy.viewingId });
  assert.deepEqual(only.items.map(i => [i.from, i.to, i.title]), [[at('10:00'), at('11:00'), undefined], [at('14:00'), at('15:00'), undefined]]);
  await assert.rejects(call('getViewedAgenda', other, { viewingId }), reason('viewer-not-found'));
});

test('the code is used once, stored as a hash, and the access ends by date, by the family or by the viewer', async () => {
  const { boss, fid, guest, period } = await viewerSetup();
  const data = { members: [boss], level: 'busy', period: { from: null, to: null } };
  const { code, viewerId, viewingId } = await invited(boss, guest, data);
  assert.doesNotMatch(JSON.stringify((await db.doc(`families/${fid}/viewers/${viewerId}`).get()).data()), new RegExp(code));
  await assert.rejects(call('acceptViewerCode', newUid(), { code }), reason('invite-used'));
  assert.equal((await call('getViewing', guest)).viewing.length, 1);
  assert.equal((await call('getMyFamily', guest)).family, null, 'a viewer does not join the family');
  assert.equal((await call('getViewers', boss)).viewers[0].status, 'active');

  await call('updateViewer', boss, { viewerId, period });
  await db.doc(`families/${fid}/viewers/${viewerId}`).update({ to: Date.now() - 1 });
  assert.deepEqual((await call('getViewing', guest)).viewing, []);
  await assert.rejects(call('getViewedAgenda', guest, { viewingId }), reason('viewer-not-found'));

  const second = await invited(boss, guest, data);
  await call('updateViewer', boss, { viewerId: second.viewerId, end: true });
  await assert.rejects(call('getViewedAgenda', guest, { viewingId: second.viewingId }), reason('viewer-not-found'));

  const third = await invited(boss, guest, data);
  await call('stopViewing', guest, { viewingId: third.viewingId });
  assert.equal((await db.doc(`families/${fid}/viewers/${third.viewerId}`).get()).exists, false);

  const fourth = await invited(boss, guest, data);
  await call('leaveFamily', boss, { confirm: true });
  await assert.rejects(call('getViewedAgenda', guest, { viewingId: fourth.viewingId }), reason('viewer-not-found'));
  assert.equal((await db.collection(`users/${guest}/viewing`).doc(fourth.viewingId).get()).exists, false);
});

test('only the owner and administrators invite viewers, and each member authorizes only themselves', async () => {
  const { boss, member, period } = await viewerSetup();
  const data = { members: [boss], level: 'busy', period };
  await assert.rejects(call('createViewerCode', member, data), reason('role-not-allowed'));
  await assert.rejects(call('getViewers', member), reason('role-not-allowed'));
  for (const bad of [{ members: [] }, { level: 'all' }, { period: { from: 1, to: 2 } }]) {
    await assert.rejects(call('createViewerCode', boss, { ...data, ...bad }), reason('viewer-invalid'));
  }
  const { code } = await call('createViewerCode', boss, data);
  await assert.rejects(call('acceptViewerCode', member, { code }), reason('already-in-family'));
  for (const name of ['createViewerCode', 'acceptViewerCode', 'getViewing', 'getViewedAgenda', 'setExternalViewConsent']) {
    await assert.rejects(call(name, null), { code: 'unauthenticated' }, name);
  }
});
