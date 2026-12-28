import { readFile } from 'node:fs/promises';
import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, collection, getDocs, setDoc, query, where } from 'firebase/firestore';
import { ref, uploadBytes } from 'firebase/storage';

const projectId = 'demo-lifesnap';
let env;
let alice;
let bob;
let anonymous;
let former;

before(async () => {
  env = await initializeTestEnvironment({
    projectId,
    firestore: { rules: await readFile(new URL('../firebase/firestore.rules', import.meta.url), 'utf8') },
    storage: { rules: await readFile(new URL('../firebase/storage.rules', import.meta.url), 'utf8'), bucket: 'demo-lifesnap.appspot.com' }
  });
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await db.doc('families/fam-a').set({ status: 'active', ownerUid: 'alice' });
    await db.doc('families/fam-a/members/alice').set({ status: 'active', role: 'owner', displayName: 'Alice' });
    await db.doc('families/fam-a/members/other').set({ status: 'active', role: 'member', displayName: 'Other' });
    await db.doc('families/fam-a/members/former').set({ status: 'revoked', role: 'member' });
    await db.doc('families/fam-a/documents/doc-1').set({ status: 'confirmed', title: 'synthetic secret' });
    await db.doc('families/fam-a/events/event-1').set({ status: 'confirmed', title: 'synthetic secret' });
    await db.doc('families/fam-a/invites/invite-1').set({ tokenHash: 'hash', status: 'pending' });
    await db.doc('familyInviteCodes/hash').set({ fid: 'fam-a', iid: 'invite-1' });
    await db.doc('users/alice/family/current').set({ fid: 'fam-a' });
    await db.doc('families/fam-b').set({ status: 'active', ownerUid: 'bob' });
    await db.doc('families/fam-b/members/bob').set({ status: 'active', role: 'owner' });
    await db.doc('families/fam-c').set({ status: 'deleting', ownerUid: 'alice' });
    await db.doc('families/fam-c/members/alice').set({ status: 'active', role: 'owner' });
  });
  alice = env.authenticatedContext('alice').firestore();
  bob = env.authenticatedContext('bob').firestore();
  anonymous = env.unauthenticatedContext().firestore();
  former = env.authenticatedContext('former').firestore();
});

after(async () => { await env?.cleanup(); });

test('active member can read own active family and list own members', async () => {
  await assertSucceeds(getDoc(doc(alice, 'families/fam-a')));
  await assertFails(getDocs(collection(alice, 'families/fam-a/members')));
  const members = await assertSucceeds(getDocs(query(collection(alice, 'families/fam-a/members'), where('status', '==', 'active'))));
  assert.deepEqual(members.docs.map(member => member.id).sort(), ['alice', 'other']);
  await assertFails(getDoc(doc(alice, 'families/fam-a/members/former')));
});

test('unauthenticated, cross-family, revoked, missing-member, and inactive-family access is denied', async () => {
  await assertFails(getDoc(doc(anonymous, 'families/fam-a')));
  await assertFails(getDoc(doc(bob, 'families/fam-a')));
  await assertFails(getDoc(doc(former, 'families/fam-a')));
  await assertFails(getDoc(doc(alice, 'families/fam-b')));
  await assertFails(getDoc(doc(alice, 'families/fam-c')));
});

test('sensitive documents and events deny direct get and list even to active members', async () => {
  await assertFails(getDoc(doc(alice, 'families/fam-a/documents/doc-1')));
  await assertFails(getDocs(collection(alice, 'families/fam-a/documents')));
  await assertFails(getDoc(doc(alice, 'families/fam-a/events/event-1')));
  await assertFails(getDocs(collection(alice, 'families/fam-a/events')));
});

test('all direct writes and undeclared paths are denied', async () => {
  await assertFails(setDoc(doc(alice, 'families/fam-a/members/alice'), { status: 'revoked' }));
  await assertFails(getDoc(doc(alice, 'families/fam-a/invites/invite-1')));
  await assertFails(getDoc(doc(alice, 'unlisted/anything')));
});

test('Storage direct upload is denied for an authenticated family member', async () => {
  const storage = env.authenticatedContext('alice').storage();
  await assertFails(uploadBytes(ref(storage, 'families/fam-a/documents/doc-1/original'), new Blob(['synthetic'])));
});

test('invites and family links are backend-only, even for the family owner', async () => {
  await assertFails(getDoc(doc(alice, 'families/fam-a/invites/invite-1')));
  await assertFails(getDocs(collection(alice, 'families/fam-a/invites')));
  await assertFails(setDoc(doc(alice, 'families/fam-a/invites/mine'), { tokenHash: 'x', status: 'pending' }));
  await assertFails(getDoc(doc(alice, 'familyInviteCodes/hash')));
  await assertFails(setDoc(doc(alice, 'familyInviteCodes/x'), { fid: 'fam-b', iid: 'x' }));
  await assertFails(getDoc(doc(alice, 'users/alice/family/current')));
  await assertFails(setDoc(doc(bob, 'users/bob/family/current'), { fid: 'fam-a' }));
});

test('nobody can add themselves to a family, come back after being removed, or write shared items directly', async () => {
  await assertFails(setDoc(doc(bob, 'families/fam-a/members/bob'), { status: 'active', role: 'member' }));
  await assertFails(setDoc(doc(former, 'families/fam-a/members/former'), { status: 'active', role: 'member' }));
  await assertFails(setDoc(doc(alice, 'families/fam-a/events/new'), { title: 'x' }));
});
