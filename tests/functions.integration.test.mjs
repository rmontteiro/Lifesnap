import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { randomUUID } from 'node:crypto';

const app = initializeApp({ projectId: 'demo-lifesnap' });
const db = getFirestore(app);
const require = createRequire(import.meta.url);
const { confirmIfCurrent, commitExtractionIfCurrent, markDeletingIfCurrent } = require('../functions/lib/lifecycle.js');
const createdFamilies = [];
const extraction = {
  schemaVersion: 1,
  category: { value: 'bill', uncertainty: 'low' },
  title: { value: 'Conta fictícia', uncertainty: 'low' },
  dueDate: { value: '2026-12-20', uncertainty: 'low' },
  amountMinor: { value: 12345, uncertainty: 'high' },
  currency: { value: 'BRL', uncertainty: 'low' },
  assigneeHint: { value: 'Pessoa fictícia', uncertainty: 'low' },
  action: { value: 'Revisar pagamento', uncertainty: 'low' }
};
async function seedDocument({ status = 'pending', generation = 0, extractionValue = extraction } = {}) {
  const fid = `fn-${randomUUID().replaceAll('-', '')}`;
  const did = `doc-${randomUUID().replaceAll('-', '')}`;
  const familyRef = db.doc(`families/${fid}`);
  const memberRef = familyRef.collection('members').doc('owner-test');
  const documentRef = familyRef.collection('documents').doc(did);
  const eventRef = familyRef.collection('events').doc(did);
  await familyRef.set({ status: 'active', timezone: 'America/Sao_Paulo' });
  await memberRef.set({ status: 'active', role: 'owner' });
  await documentRef.set({ status, generation, uploaderUid: 'owner-test', extraction: extractionValue });
  createdFamilies.push(familyRef);
  return { familyRef, memberRef, documentRef, eventRef, did, uid: 'owner-test', expectedGeneration: generation };
}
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
test('confirmation creates a populated event from validated extraction values', async () => {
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
  assert.equal(event.get('action'), 'Revisar pagamento');
  assert.equal(event.get('timezone'), 'America/Sao_Paulo');
  assert.equal(event.get('confirmedBy'), refs.uid);
});
test('stale extraction generation cannot overwrite a document marked deleting', async () => {
  const refs = await seedDocument({ status: 'extracting', generation: 4 });
  const nextGeneration = await markDeletingIfCurrent({ ...refs, uid: refs.uid });
  assert.equal(nextGeneration, 5);
  await assert.rejects(commitExtractionIfCurrent({ ...refs, extraction }));
  const current = await refs.documentRef.get();
  assert.equal(current.get('status'), 'deleting');
  assert.equal(current.get('generation'), 5);
});
test('deletion wins safely when extraction and deletion transactions race', async () => {
  const refs = await seedDocument({ status: 'extracting', generation: 9 });
  const results = await Promise.allSettled([
    commitExtractionIfCurrent({ ...refs, extraction }),
    markDeletingIfCurrent({ ...refs, uid: refs.uid })
  ]);
  assert.ok(results.some(r => r.status === 'fulfilled'));
  const current = await refs.documentRef.get();
  assert.equal(current.get('status'), 'deleting');
  assert.equal(current.get('generation'), 10);
});
test('deletion racing confirmation cannot leave a visible confirmed event', async () => {
  const refs = await seedDocument({ status: 'pending', generation: 12 });
  await Promise.allSettled([
    confirmIfCurrent({ ...refs, reviewedUncertainFields: ['amountMinor'], uid: refs.uid }),
    markDeletingIfCurrent({ ...refs, uid: refs.uid })
  ]);
  const current = await refs.documentRef.get();
  assert.equal(current.get('status'), 'deleting');
  assert.equal(current.get('generation'), 13);
  const event = await refs.eventRef.get();
  if (event.exists) assert.equal(event.get('status'), 'deleting');
});
