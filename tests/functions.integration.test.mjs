import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { Timestamp } from 'firebase-admin/firestore';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

const app = initializeApp({ projectId: 'demo-lifesnap', storageBucket: 'demo-lifesnap.appspot.com' });
const db = getFirestore(app);
const bucket = getStorage(app).bucket();
const require = createRequire(import.meta.url);
const { confirmIfCurrent, commitExtractionIfCurrent, markDeletingIfCurrent, cleanupDeletionCascade } = require('../functions/lib/lifecycle.js');
const { confirmDemo, deleteDemo, extractDemo, listDemoDocuments, listDemoMembers, retryDeletionCleanup } = require('../functions/lib/index.js');
const createdFamilies = [];
const extraction = {
  schemaVersion: 1,
  category: { value: 'bill', uncertainty: 'low' },
  title: { value: 'Conta fictícia', uncertainty: 'low' },
  dueDate: { value: '2026-12-20', uncertainty: 'low' },
  amountMinor: { value: 12345, uncertainty: 'high' },
  currency: { value: 'BRL', uncertainty: 'low' },
  assigneeHint: { value: 'Pessoa fictícia', uncertainty: 'low' },
  location: { city: { value: 'Vila Velha', uncertainty: 'low' } },
  action: { value: 'Revisar pagamento', uncertainty: 'low' }
};
async function seedDocument({ status = 'pending', generation = 0, extractionValue = extraction } = {}) {
  const fid = `fn-${randomUUID().replaceAll('-', '')}`;
  const did = `doc-${randomUUID().replaceAll('-', '')}`;
  const familyRef = db.doc(`families/${fid}`);
  const memberRef = familyRef.collection('members').doc('owner-test');
  const assigneeMemberRef = familyRef.collection('members').doc('member-test');
  const documentRef = familyRef.collection('documents').doc(did);
  const eventRef = familyRef.collection('events').doc(did);
  await familyRef.set({ status: 'active', timezone: 'America/Sao_Paulo' });
  await memberRef.set({ status: 'active', role: 'owner', displayName: 'Owner fictício' });
  await assigneeMemberRef.set({ status: 'active', role: 'member', displayName: 'Membro fictício' });
  await familyRef.collection('members').doc('revoked-test').set({ status: 'revoked', role: 'member' });
  await documentRef.set({ status, generation, uploaderUid: 'owner-test', extraction: extractionValue, createdAt: new Date() });
  createdFamilies.push(familyRef);
  return { familyRef, memberRef, assigneeMemberRef, documentRef, eventRef, did, fid, uid: 'owner-test', expectedGeneration: generation };
}
const request = (uid, data) => ({ data, auth: uid ? { uid, token: { uid } } : null, rawRequest: {} });
const waitFor = async (fn, timeoutMs = 10000) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await fn();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Timed out waiting for emulator cleanup.');
};
after(async () => {
  for (const familyRef of createdFamilies) await db.recursiveDelete(familyRef);
  await deleteApp(app);
});

test('confirmation rejects extra or incomplete review fields and creates no event', async () => {
  const refs = await seedDocument();
  await assert.rejects(confirmIfCurrent({ ...refs, reviewedUncertainFields: ['amountMinor', 'unknown'], uid: refs.uid }));
  await assert.rejects(confirmIfCurrent({ ...refs, reviewedUncertainFields: [], uid: refs.uid }));
  assert.equal((await refs.eventRef.get()).exists, false);
});
test('confirmation creates a populated event assigned to the explicitly selected active family member', async () => {
  const refs = await seedDocument();
  const result = await confirmIfCurrent({ ...refs, reviewedUncertainFields: ['amountMinor'], uid: refs.uid });
  assert.equal(result.status, 'confirmed');
  const event = await refs.eventRef.get();
  assert.equal(event.get('title'), 'Conta fictícia');
  assert.equal(event.get('dueDate'), '2026-12-20');
  assert.equal(event.get('category'), 'bill');
  assert.equal(event.get('amountMinor'), 12345);
  assert.equal(event.get('currency'), 'BRL');
  assert.equal(event.get('assigneeHint'), 'Pessoa fictícia');
  assert.deepEqual(event.get('location'), { city: 'Vila Velha' });
  assert.equal(event.get('assigneeUid'), 'member-test');
  assert.equal(event.get('action'), 'Revisar pagamento');
  assert.equal(event.get('timezone'), 'America/Sao_Paulo');
  assert.equal(event.get('confirmedBy'), refs.uid);
});
test('confirmation rejects revoked or cross-family assignees', async () => {
  const refs = await seedDocument();
  const revoked = refs.familyRef.collection('members').doc('revoked-test');
  await assert.rejects(confirmIfCurrent({ ...refs, assigneeMemberRef: revoked, reviewedUncertainFields: ['amountMinor'], uid: refs.uid }));
  const otherFamily = db.doc(`families/elsewhere-${randomUUID()}`).collection('members').doc('other-user');
  await otherFamily.set({ status: 'active', role: 'member' });
  await assert.rejects(confirmIfCurrent({ ...refs, assigneeMemberRef: otherFamily, reviewedUncertainFields: ['amountMinor'], uid: refs.uid }));
  await otherFamily.parent.parent.delete();
});
test('stale transaction reports an actionable retry code instead of a generic failure', async () => {
  const refs = await seedDocument({ status: 'extracting', generation: 4 });
  await markDeletingIfCurrent({ ...refs, uid: refs.uid });
  await assert.rejects(commitExtractionIfCurrent({ ...refs, extraction }), error => {
    assert.equal(error.code, 'aborted');
    assert.match(error.message, /Reload it and try again/);
    return true;
  });
});
test('deletion is denied to an active member who did not upload the document', async () => {
  const refs = await seedDocument();
  const ordinaryMemberRef = refs.familyRef.collection('members').doc('member-test');
  await assert.rejects(markDeletingIfCurrent({ ...refs, memberRef: ordinaryMemberRef, uid: 'member-test' }), error => error.code === 'permission-denied');
  assert.equal((await refs.documentRef.get()).get('status'), 'pending');
});
test('deletion wins safely when extraction and deletion transactions race', async () => {
  const refs = await seedDocument({ status: 'extracting', generation: 9 });
  await Promise.allSettled([commitExtractionIfCurrent({ ...refs, extraction }), markDeletingIfCurrent({ ...refs, uid: refs.uid })]);
  const current = await refs.documentRef.get();
  if (current.exists) {
    assert.equal(current.get('status'), 'deleting');
    assert.equal(current.get('generation'), 10);
  } else {
    assert.equal((await refs.familyRef.collection('deletionJobs').doc(refs.did).get()).get('state'), 'completed');
  }
});
test('deletion racing confirmation cannot leave a visible confirmed event', async () => {
  const refs = await seedDocument({ status: 'pending', generation: 12 });
  await Promise.allSettled([
    confirmIfCurrent({ ...refs, reviewedUncertainFields: ['amountMinor'], uid: refs.uid }),
    markDeletingIfCurrent({ ...refs, uid: refs.uid })
  ]);
  const current = await refs.documentRef.get();
  if (current.exists) {
    assert.equal(current.get('status'), 'deleting');
    assert.equal(current.get('generation'), 13);
  } else {
    assert.equal((await refs.familyRef.collection('deletionJobs').doc(refs.did).get()).get('state'), 'completed');
  }
  const event = await refs.eventRef.get();
  if (current.exists && event.exists) assert.equal(event.get('status'), 'deleting');
  else assert.equal(event.exists, false);
});

test('actual callable handlers authorize family membership and filter members by active status', async () => {
  const refs = await seedDocument();
  const result = await listDemoMembers.run(request(refs.uid, { fid: refs.fid }));
  assert.deepEqual(result.members.map(m => m.uid), ['member-test', 'owner-test']);
  await assert.rejects(listDemoMembers.run(request('member-test', { fid: 'some-other-family' })), error => error.code === 'permission-denied');
  await assert.rejects(listDemoMembers.run(request('revoked-test', { fid: refs.fid })), error => error.code === 'permission-denied');
  await assert.rejects(listDemoMembers.run(request('missing-test', { fid: refs.fid })), error => error.code === 'permission-denied');
  await assert.rejects(listDemoMembers.run(request(undefined, { fid: refs.fid })), error => error.code === 'unauthenticated');
});
test('actual confirmation callable validates the selected family member on the server', async () => {
  const refs = await seedDocument();
  await assert.rejects(confirmDemo.run(request(refs.uid, {
    fid: refs.fid, did: refs.did, reviewedUncertainFields: ['amountMinor'], assigneeUid: 'revoked-test'
  })), error => error.code === 'invalid-argument');
  const result = await confirmDemo.run(request(refs.uid, {
    fid: refs.fid, did: refs.did, reviewedUncertainFields: ['amountMinor'], assigneeUid: 'member-test'
  }));
  assert.equal(result.status, 'confirmed');
  assert.equal((await refs.eventRef.get()).get('assigneeUid'), 'member-test');
});
test('actual delete callable denies a non-uploader and its Firestore trigger completes the cascade', async () => {
  const refs = await seedDocument({ status: 'confirmed', generation: 2 });
  await refs.eventRef.set({ status: 'confirmed', title: 'synthetic private event' });
  await refs.eventRef.collection('reminders').doc('reminder-1').set({ text: 'synthetic nested event data' });
  await refs.documentRef.collection('derived').doc('text-1').set({ text: 'synthetic extracted text' });
  const objectPath = `families/${refs.fid}/documents/${refs.did}/original`;
  await bucket.file(objectPath).save(Buffer.from('synthetic private image'));
  const thumbnailPath = `families/${refs.fid}/documents/${refs.did}/thumbnail`;
  await bucket.file(thumbnailPath).save(Buffer.from('synthetic private thumbnail'));
  await assert.rejects(deleteDemo.run(request('member-test', { fid: refs.fid, did: refs.did })), error => error.code === 'permission-denied');
  const response = await deleteDemo.run(request(refs.uid, { fid: refs.fid, did: refs.did }));
  assert.equal(response.status, 'deleting');
  assert.equal(response.cleanupStatus, 'queued');
  await waitFor(async () => !(await refs.documentRef.get()).exists && (await refs.familyRef.collection('deletionJobs').doc(refs.did).get()).get('state') === 'completed');
  assert.equal((await refs.eventRef.get()).exists, false);
  assert.equal((await refs.eventRef.collection('reminders').doc('reminder-1').get()).exists, false);
  assert.equal((await refs.documentRef.collection('derived').doc('text-1').get()).exists, false);
  const [fileExists] = await bucket.file(objectPath).exists();
  const [thumbnailExists] = await bucket.file(thumbnailPath).exists();
  assert.equal(fileExists, false);
  assert.equal(thumbnailExists, false);
});

test('cleanup failures persist an actionable retry state and the retry sweep completes the cascade', async () => {
  const refs = await seedDocument({ status: 'deleting', generation: 7 });
  const jobRef = refs.familyRef.collection('deletionJobs').doc(refs.did);
  await jobRef.set({ documentId: refs.did, generation: 7, state: 'processing', attempts: 1,
    leaseUntil: Timestamp.fromMillis(Date.now() - 1000), nextAttemptAt: Timestamp.fromMillis(Date.now() - 1000) });
  const result = await cleanupDeletionCascade({
    familyId: refs.fid, documentId: refs.did, generation: 7,
    deleteStorageObjects: async () => { const error = new Error('synthetic storage outage'); error.code = 'unavailable'; throw error; }
  });
  assert.equal(result, false);
  assert.equal((await jobRef.get()).get('state'), 'retrying');
  assert.equal((await jobRef.get()).get('lastErrorCode'), 'unavailable');
  assert.equal((await refs.documentRef.get()).get('cleanupStatus'), 'retrying');
  await jobRef.update({ nextAttemptAt: Timestamp.fromMillis(Date.now() - 1000) });
  await retryDeletionCleanup.run({});
  assert.equal((await jobRef.get()).get('state'), 'completed');
  assert.equal((await refs.documentRef.get()).exists, false);
});

test('all callable wrappers apply the authorization filter before operating on a family', async () => {
  const refs = await seedDocument();
  const foreignId = `foreign-${randomUUID().replaceAll('-', '')}`;
  const foreignFamily = db.doc(`families/${foreignId}`);
  await foreignFamily.set({ status: 'active', timezone: 'America/Sao_Paulo' });
  await foreignFamily.collection('members').doc('foreign-user').set({ status: 'active', role: 'owner' });
  createdFamilies.push(foreignFamily);
  const handlers = [
    [extractDemo, { fid: refs.fid, did: refs.did }],
    [confirmDemo, { fid: refs.fid, did: refs.did, reviewedUncertainFields: ['amountMinor'], assigneeUid: 'member-test' }],
    [deleteDemo, { fid: refs.fid, did: refs.did }],
    [listDemoDocuments, { fid: refs.fid }],
    [listDemoMembers, { fid: refs.fid }]
  ];
  const identities = [
    [undefined, 'unauthenticated'],
    ['revoked-test', 'permission-denied'],
    ['missing-test', 'permission-denied'],
    ['foreign-user', 'permission-denied']
  ];
  for (const [handler, data] of handlers) {
    for (const [uid, code] of identities) {
      await assert.rejects(handler.run(request(uid, data)), error => error.code === code,
        `${handler.__endpoint ?? 'callable'} should reject ${uid ?? 'anonymous'}`);
    }
  }
  assert.equal((await refs.documentRef.get()).get('status'), 'pending');
  assert.equal((await refs.eventRef.get()).exists, false);
});

