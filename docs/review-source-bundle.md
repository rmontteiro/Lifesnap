# LifeSnap — Arquivos principais para revisão v0.4

**Autor:** ChatGPT  
**Data:** 03/12/2026  
**Versão:** 0.4

Fontes incluídas na branch `codex/initial-emulator-scaffold`, após a revisão Claude scaffold v0.2. Escopo de desenvolvimento local, emuladores e dados fictícios. O relatório separado contém a saída de validação e os limites.


## `firebase/firestore.rules`

```rules
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function signedIn() { return request.auth != null; }
    function familyActive(fid) {
      return signedIn() &&
        get(/databases/$(database)/documents/families/$(fid)).data.status == 'active';
    }
    function activeMember(fid) {
      return familyActive(fid) &&
        exists(/databases/$(database)/documents/families/$(fid)/members/$(request.auth.uid)) &&
        get(/databases/$(database)/documents/families/$(fid)/members/$(request.auth.uid)).data.status == 'active';
    }
    match /families/{fid} {
      allow get: if activeMember(fid);
      allow list, create, update, delete: if false;
      match /members/{uid} {
        allow get, list: if activeMember(fid) && resource.data.status == 'active';
        allow create, update, delete: if false;
      }
      // Sensitive document/event content and invites are backend-only.
      match /{collection}/{docId} {
        allow read, write: if false;
      }
      match /{path=**} { allow read, write: if false; }
    }
    match /{path=**} { allow read, write: if false; }
  }
}

```


## `firebase/storage.rules`

```rules
rules_version = '2';
service firebase.storage {
  match /b/{bucket}/o {
    // No direct client reads or writes; all access must go through authorized backend functions.
    match /{path=**} { allow read, write: if false; }
  }
}

```


## `functions/src/index.ts`

```ts
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { onDocumentUpdated } from 'firebase-functions/v2/firestore';
import { isExtractionV1, type ExtractionV1 } from '@lifesnap/shared';
import { cleanupDeletionCascade, commitExtractionIfCurrent, confirmIfCurrent, markDeletingIfCurrent } from './lifecycle';

if (getApps().length === 0) initializeApp();
const db = getFirestore();
type Role = 'owner' | 'member';
function checkFamilyId(fid: unknown): asserts fid is string {
  if (typeof fid !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(fid)) throw new HttpsError('invalid-argument', 'Invalid family id.');
}
function checkDocumentId(id: unknown): asserts id is string {
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new HttpsError('invalid-argument', 'Invalid document id.');
}
async function authorize(uid: string | undefined, fid: unknown): Promise<{ uid: string; fid: string; role: Role }> {
  if (!uid) throw new HttpsError('unauthenticated', 'Authentication required.');
  checkFamilyId(fid);
  const familyRef = db.doc(`families/${fid}`);
  const memberRef = familyRef.collection('members').doc(uid);
  const [family, member] = await Promise.all([familyRef.get(), memberRef.get()]);
  if (!family.exists || family.get('status') !== 'active' || !member.exists || member.get('status') !== 'active') {
    throw new HttpsError('permission-denied', 'Access denied.');
  }
  const role = member.get('role') as Role;
  if (!['owner', 'member'].includes(role)) throw new HttpsError('permission-denied', 'Access denied.');
  return { uid, fid, role };
}
function currentGeneration(snapshot: FirebaseFirestore.DocumentSnapshot): number {
  if (!snapshot.exists || snapshot.get('status') === 'deleting') throw new HttpsError('not-found', 'Document unavailable.');
  const generation = snapshot.get('generation');
  if (generation === undefined) return 0;
  if (!Number.isSafeInteger(generation) || generation < 0) throw new HttpsError('failed-precondition', 'Invalid document generation.');
  return generation;
}
function extractionForDemo(): ExtractionV1 {
  return {
    schemaVersion: 1,
    category: { value: 'other', uncertainty: 'high' },
    title: { value: null, uncertainty: 'missing' },
    dueDate: { value: null, uncertainty: 'missing' },
    amountMinor: { value: null, uncertainty: 'missing' },
    currency: { value: null, uncertainty: 'missing' },
    assigneeHint: { value: null, uncertainty: 'missing' },
    action: { value: null, uncertainty: 'missing' }
  };
}

// Deterministic fake extractor only. No external AI, network calls, or real document data.
export const extractDemo = onCall(async request => {
  const { uid, fid } = await authorize(request.auth?.uid, request.data?.fid);
  checkDocumentId(request.data?.did);
  const familyRef = db.doc(`families/${fid}`);
  const memberRef = familyRef.collection('members').doc(uid);
  const documentRef = familyRef.collection('documents').doc(request.data.did);
  const initial = await documentRef.get();
  const expectedGeneration = currentGeneration(initial);
  if (!['uploading', 'extracting', 'pending'].includes(initial.get('status'))) throw new HttpsError('failed-precondition', 'Document cannot be processed.');
  const extraction = extractionForDemo();
  if (!isExtractionV1(extraction)) throw new HttpsError('internal', 'Invalid demo extraction.');
  await commitExtractionIfCurrent({ familyRef, memberRef, documentRef, expectedGeneration, extraction });
  return { did: documentRef.id, status: 'pending', generation: expectedGeneration, extraction };
});

export const confirmDemo = onCall(async request => {
  const { uid, fid } = await authorize(request.auth?.uid, request.data?.fid);
  checkDocumentId(request.data?.did);
  const reviewed = request.data?.reviewedUncertainFields;
  if (!Array.isArray(reviewed) || !reviewed.every((v: unknown) => typeof v === 'string')) {
    throw new HttpsError('invalid-argument', 'Reviewed field list is required.');
  }
  const familyRef = db.doc(`families/${fid}`);
  const memberRef = familyRef.collection('members').doc(uid);
  const documentRef = familyRef.collection('documents').doc(request.data.did);
  const eventRef = familyRef.collection('events').doc(request.data.did);
  const initial = await documentRef.get();
  const expectedGeneration = currentGeneration(initial);
  const assigneeUid = request.data?.assigneeUid;
  if (typeof assigneeUid !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(assigneeUid)) {
    throw new HttpsError('invalid-argument', 'Choose an active family member as the assignee.');
  }
  const assigneeMemberRef = familyRef.collection('members').doc(assigneeUid);
  return confirmIfCurrent({ familyRef, memberRef, documentRef, eventRef, assigneeMemberRef, expectedGeneration, reviewedUncertainFields: reviewed, uid });
});

// Marks deletion and advances the generation atomically; asynchronous cleanup is a later module.
export const deleteDemo = onCall(async request => {
  const { uid, fid } = await authorize(request.auth?.uid, request.data?.fid);
  checkDocumentId(request.data?.did);
  const familyRef = db.doc(`families/${fid}`);
  const memberRef = familyRef.collection('members').doc(uid);
  const documentRef = familyRef.collection('documents').doc(request.data.did);
  const initial = await documentRef.get();
  const expectedGeneration = currentGeneration(initial);
  const generation = await markDeletingIfCurrent({ familyRef, memberRef, documentRef, expectedGeneration, uid });
  return { did: documentRef.id, status: 'deleting', generation, cleanup: 'scheduled' };
});

export const listDemoDocuments = onCall(async request => {
  const { fid } = await authorize(request.auth?.uid, request.data?.fid);
  const snap = await db.collection(`families/${fid}/documents`).orderBy('createdAt', 'desc').limit(50).get();
  const docs = snap.docs.filter(d => d.get('status') !== 'deleting').map(d => ({ id: d.id, status: d.get('status'), createdAt: d.get('createdAt') ?? null }));
  return { documents: docs };
});


export const listDemoMembers = onCall(async request => {
  const { fid } = await authorize(request.auth?.uid, request.data?.fid);
  const snap = await db.collection(`families/${fid}/members`).where('status', '==', 'active').get();
  return { members: snap.docs
    .filter(member => ['owner', 'member'].includes(String(member.get('role'))))
    .map(member => ({ uid: member.id, role: member.get('role'), displayName: typeof member.get('displayName') === 'string' ? member.get('displayName') : null }))
    .sort((a, b) => a.uid.localeCompare(b.uid)) };
});

// Firestore retries this idempotent worker after transient Storage or database failures.
export const cleanupDeletedDocument = onDocumentUpdated({
  document: 'families/{fid}/documents/{did}',
  retry: true
}, async event => {
  const before = event.data?.before;
  const after = event.data?.after;
  if (!before?.exists || !after?.exists || before.get('status') === 'deleting' || after.get('status') !== 'deleting') return;
  const generation = after.get('generation');
  if (!Number.isSafeInteger(generation) || generation < 0) throw new HttpsError('failed-precondition', 'Invalid deletion generation.');
  await cleanupDeletionCascade({ familyId: event.params.fid, documentId: event.params.did, generation });
});

```


## `functions/src/lifecycle.ts`

```ts
import { FieldValue, type DocumentReference } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { buildConfirmedEvent, canConfirm, isExtractionV1, type ExtractionV1 } from '@lifesnap/shared';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';

if (getApps().length === 0) initializeApp();
const db = getFirestore();
type Role = 'owner' | 'member';
function requireActive(family: FirebaseFirestore.DocumentSnapshot, member: FirebaseFirestore.DocumentSnapshot, role?: Role) {
  if (!family.exists || family.get('status') !== 'active' || !member.exists || member.get('status') !== 'active') {
    throw new HttpsError('permission-denied', 'Access denied.');
  }
  const actualRole = member.get('role') as Role;
  if (!['owner', 'member'].includes(actualRole) || (role && actualRole !== role)) {
    throw new HttpsError('permission-denied', 'Access denied.');
  }
  return actualRole;
}
function generationOf(snapshot: FirebaseFirestore.DocumentSnapshot): number {
  const value = snapshot.get('generation');
  if (value === undefined) return 0;
  if (!Number.isSafeInteger(value) || value < 0) throw new HttpsError('failed-precondition', 'Invalid document generation.');
  return value;
}

export async function commitExtractionIfCurrent(args: {
  familyRef: DocumentReference;
  memberRef: DocumentReference;
  documentRef: DocumentReference;
  expectedGeneration: number;
  extraction: ExtractionV1;
}): Promise<void> {
  await db.runTransaction(async tx => {
    const [family, member, doc] = await Promise.all([
      tx.get(args.familyRef), tx.get(args.memberRef), tx.get(args.documentRef)
    ]);
    requireActive(family, member);
    if (!doc.exists || doc.get('status') === 'deleting' || generationOf(doc) !== args.expectedGeneration) {
      throw new HttpsError('aborted', 'This item changed while you were working. Reload it and try again.');
    }
    if (!['uploading', 'extracting', 'pending'].includes(doc.get('status'))) {
      throw new HttpsError('failed-precondition', 'Document cannot be processed.');
    }
    tx.update(args.documentRef, {
      status: 'pending', extraction: args.extraction,
      generation: args.expectedGeneration, updatedAt: FieldValue.serverTimestamp()
    });
  });
}

export async function confirmIfCurrent(args: {
  familyRef: DocumentReference;
  memberRef: DocumentReference;
  documentRef: DocumentReference;
  eventRef: DocumentReference;
  assigneeMemberRef: DocumentReference;
  expectedGeneration: number;
  reviewedUncertainFields: string[];
  uid: string;
}): Promise<{ status: 'confirmed' | 'already-confirmed'; eventId: string }> {
  return db.runTransaction(async tx => {
    const [family, member, doc, existing, assignee] = await Promise.all([
      tx.get(args.familyRef), tx.get(args.memberRef), tx.get(args.documentRef), tx.get(args.eventRef), tx.get(args.assigneeMemberRef)
    ]);
    requireActive(family, member);
    if (args.assigneeMemberRef.parent.parent?.path !== args.familyRef.path ||
        !assignee.exists || assignee.get('status') !== 'active' || !['owner', 'member'].includes(String(assignee.get('role')))) {
      throw new HttpsError('invalid-argument', 'Choose an active member of this family as the assignee.');
    }
    if (!doc.exists || doc.get('status') === 'deleting' || generationOf(doc) !== args.expectedGeneration) {
      throw new HttpsError('aborted', 'This item changed while you were working. Reload it and try again.');
    }
    if (existing.exists && doc.get('status') === 'confirmed') {
      return { status: 'already-confirmed', eventId: existing.id };
    }
    if (existing.exists) throw new HttpsError('failed-precondition', 'Event exists without a confirmed source document.');
    const extraction = doc.get('extraction') as ExtractionV1 | undefined;
    if (doc.get('status') !== 'pending' || !extraction || !isExtractionV1(extraction)) {
      throw new HttpsError('failed-precondition', 'Document is not awaiting review.');
    }
    if (!canConfirm(extraction, args.reviewedUncertainFields)) {
      throw new HttpsError('failed-precondition', 'Required fields or exact uncertainty review are incomplete.');
    }
    const timezone = family.get('timezone');
    if (typeof timezone !== 'string' || !timezone) throw new HttpsError('failed-precondition', 'Family timezone is not configured.');
    const event = buildConfirmedEvent(extraction, doc.id, timezone, args.uid, args.assigneeMemberRef.id);
    tx.create(args.eventRef, { ...event, confirmedAt: FieldValue.serverTimestamp() });
    tx.update(args.documentRef, { status: 'confirmed', generation: args.expectedGeneration, updatedAt: FieldValue.serverTimestamp() });
    return { status: 'confirmed', eventId: args.eventRef.id };
  });
}

export async function markDeletingIfCurrent(args: {
  familyRef: DocumentReference;
  memberRef: DocumentReference;
  documentRef: DocumentReference;
  expectedGeneration: number;
  uid: string;
}): Promise<number> {
  return db.runTransaction(async tx => {
    const [family, member, doc] = await Promise.all([
      tx.get(args.familyRef), tx.get(args.memberRef), tx.get(args.documentRef)
    ]);
    const role = requireActive(family, member);
    if (!doc.exists || doc.get('status') === 'deleting' || generationOf(doc) !== args.expectedGeneration) {
      throw new HttpsError('aborted', 'This item changed while you were working. Reload it and try again.');
    }
    if (role !== 'owner' && doc.get('uploaderUid') !== args.uid) throw new HttpsError('permission-denied', 'Access denied.');
    const nextGeneration = args.expectedGeneration + 1;
    const eventRef = args.familyRef.collection('events').doc(doc.id);
    const event = await tx.get(eventRef);
    tx.update(args.documentRef, { status: 'deleting', generation: nextGeneration, updatedAt: FieldValue.serverTimestamp() });
    if (event.exists) tx.update(eventRef, { status: 'deleting', generation: nextGeneration });
    return nextGeneration;
  });
}


/** Idempotently removes owned Storage objects, the event, and the source-document tree after deletion is marked. */
export async function cleanupDeletionCascade(args: { familyId: string; documentId: string; generation: number }): Promise<boolean> {
  const familyRef = db.doc(`families/${args.familyId}`);
  const documentRef = familyRef.collection('documents').doc(args.documentId);
  const current = await documentRef.get();
  if (!current.exists || current.get('status') !== 'deleting' || generationOf(current) !== args.generation) return false;

  const prefix = `families/${args.familyId}/documents/${args.documentId}/`;
  const projectId = getApp().options.projectId ?? process.env.GCLOUD_PROJECT ?? 'demo-lifesnap';
  const bucketName = getApp().options.storageBucket ?? `${projectId}.appspot.com`;
  const [files] = await getStorage().bucket(bucketName).getFiles({ prefix });
  await Promise.all(files.map(file => file.delete({ ignoreNotFound: true })));

  // Recheck so a stale retry cannot delete a later generation.
  const latest = await documentRef.get();
  if (!latest.exists || latest.get('status') !== 'deleting' || generationOf(latest) !== args.generation) return false;
  await db.recursiveDelete(familyRef.collection('events').doc(args.documentId));
  await db.recursiveDelete(documentRef);
  return true;
}

```


## `shared/src/index.ts`

```ts
export type Uncertainty = 'low' | 'high' | 'missing';
export interface Field<T> { value: T | null; uncertainty: Uncertainty }
export type Category = 'bill' | 'prescription' | 'school' | 'other';
export interface ExtractionV1 {
  schemaVersion: 1;
  category: Field<Category>;
  title: Field<string>;
  dueDate: Field<string>;
  amountMinor: Field<number>;
  currency: Field<string>;
  assigneeHint: Field<string>;
  action: Field<string>;
}
const categories = new Set<Category>(['bill', 'prescription', 'school', 'other']);
const validField = <T>(field: unknown, predicate: (value: unknown) => value is T): field is Field<T> => {
  if (!field || typeof field !== 'object') return false;
  const f = field as Record<string, unknown>;
  if (!['low', 'high', 'missing'].includes(String(f.uncertainty))) return false;
  if (f.uncertainty === 'missing') return f.value === null;
  return f.value !== null && predicate(f.value);
};
const stringValue = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const dateValue = (v: unknown): v is string => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [year, month, day] = v.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
};
const amountValue = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const currencyValue = (v: unknown): v is string => typeof v === 'string' && /^[A-Z]{3}$/.test(v);
export function isExtractionV1(input: unknown): input is ExtractionV1 {
  if (!input || typeof input !== 'object') return false;
  const x = input as Record<string, unknown>;
  return x.schemaVersion === 1 &&
    validField(x.category, (v): v is Category => typeof v === 'string' && categories.has(v as Category)) &&
    validField(x.title, stringValue) && validField(x.dueDate, dateValue) &&
    validField(x.amountMinor, amountValue) && validField(x.currency, currencyValue) &&
    validField(x.assigneeHint, stringValue) && validField(x.action, stringValue);
}
export function highUncertaintyFields(x: ExtractionV1): string[] {
  return Object.entries(x)
    .filter(([key, value]) => key !== 'schemaVersion' && (value as Field<unknown>).uncertainty === 'high')
    .map(([key]) => key)
    .sort();
}

export function canConfirm(x: ExtractionV1, reviewedUncertainFields: string[]): boolean {
  if (x.title.value === null || x.title.uncertainty === 'missing' ||
      x.dueDate.value === null || x.dueDate.uncertainty === 'missing') return false;
  if (new Set(reviewedUncertainFields).size !== reviewedUncertainFields.length) return false;
  const requiredReview = highUncertaintyFields(x);
  const submittedReview = [...reviewedUncertainFields].sort();
  return requiredReview.length === submittedReview.length &&
    requiredReview.every((field, index) => field === submittedReview[index]);
}

export interface ConfirmedEventV1 {
  sourceDocumentId: string;
  category: Category | null;
  title: string;
  dueDate: string;
  timezone: string;
  amountMinor: number | null;
  currency: string | null;
  assigneeUid: string;
  assigneeHint: string | null;
  action: string | null;
  status: 'confirmed';
  confirmedBy: string;
}

export function buildConfirmedEvent(
  x: ExtractionV1,
  sourceDocumentId: string,
  timezone: string,
  confirmedBy: string,
  assigneeUid: string
): ConfirmedEventV1 {
  if (x.title.value === null || x.dueDate.value === null) {
    throw new Error('Required title and date must be present before confirmation.');
  }
  return {
    sourceDocumentId,
    category: x.category.value,
    title: x.title.value,
    dueDate: x.dueDate.value,
    timezone,
    amountMinor: x.amountMinor.value,
    currency: x.currency.value,
    assigneeUid,
    assigneeHint: x.assigneeHint.value,
    action: x.action.value,
    status: 'confirmed',
    confirmedBy
  };
}

```


## `shared/tests/contracts.test.cjs`

```js
const test = require('node:test');
const assert = require('node:assert/strict');
const { isExtractionV1, canConfirm } = require('../dist/index.js');
const sample = {
  schemaVersion: 1,
  category: { value: 'bill', uncertainty: 'low' },
  title: { value: 'Conta fictícia', uncertainty: 'low' },
  dueDate: { value: '2026-12-20', uncertainty: 'low' },
  amountMinor: { value: 1200, uncertainty: 'high' },
  currency: { value: 'BRL', uncertainty: 'low' },
  assigneeHint: { value: null, uncertainty: 'missing' },
  action: { value: 'Revisar pagamento', uncertainty: 'low' }
};
test('validates a complete typed extraction with explicit uncertainty', () => assert.equal(isExtractionV1(sample), true));
test('rejects invented value for missing field', () => assert.equal(isExtractionV1({...sample, assigneeHint:{value:'Robson',uncertainty:'missing'}}), false));
test('confirmation requires explicit review of high uncertainty', () => {
  assert.equal(canConfirm(sample, []), false);
  assert.equal(canConfirm(sample, ['amountMinor']), true);
});
test('confirmation rejects missing required title or date', () => {
  assert.equal(canConfirm({...sample, title:{value:null,uncertainty:'missing'}}, ['amountMinor']), false);
});
test('confirmation rejects unknown, duplicate, or incomplete uncertainty review entries', () => {
  assert.equal(canConfirm(sample, ['amountMinor', 'madeUpField']), false);
  assert.equal(canConfirm(sample, ['amountMinor', 'amountMinor']), false);
  assert.equal(canConfirm(sample, []), false);
});
test('confirmed event copies validated values from extraction', () => {
  const { buildConfirmedEvent } = require('../dist/index.js');
  const confirmed = buildConfirmedEvent(sample, 'doc-synthetic', 'America/Sao_Paulo', 'user-synthetic', 'member-synthetic');
  assert.equal(confirmed.title, 'Conta fictícia');
  assert.equal(confirmed.dueDate, '2026-12-20');
  assert.equal(confirmed.amountMinor, 1200);
  assert.equal(confirmed.currency, 'BRL');
  assert.equal(confirmed.assigneeHint, null);
  assert.equal(confirmed.assigneeUid, 'member-synthetic');
  assert.equal(confirmed.status, 'confirmed');
});

```


## `tests/rules.test.mjs`

```js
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

```


## `tests/functions.integration.test.mjs`

```js
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

const app = initializeApp({ projectId: 'demo-lifesnap', storageBucket: 'demo-lifesnap.appspot.com' });
const db = getFirestore(app);
const bucket = getStorage(app).bucket();
const require = createRequire(import.meta.url);
const { confirmIfCurrent, commitExtractionIfCurrent, markDeletingIfCurrent } = require('../functions/lib/lifecycle.js');
const { cleanupDeletedDocument, confirmDemo, deleteDemo, listDemoMembers } = require('../functions/lib/index.js');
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
test('actual delete callable denies a non-uploader and completes the deletion cascade for the owner', async () => {
  const refs = await seedDocument({ status: 'confirmed', generation: 2 });
  await refs.eventRef.set({ status: 'confirmed', title: 'synthetic private event' });
  await refs.eventRef.collection('reminders').doc('reminder-1').set({ text: 'synthetic nested event data' });
  await refs.documentRef.collection('derived').doc('text-1').set({ text: 'synthetic extracted text' });
  const objectPath = `families/${refs.fid}/documents/${refs.did}/original`;
  await bucket.file(objectPath).save(Buffer.from('synthetic private image'));
  const thumbnailPath = `families/${refs.fid}/documents/${refs.did}/thumbnail`;
  await bucket.file(thumbnailPath).save(Buffer.from('synthetic private thumbnail'));
  await assert.rejects(deleteDemo.run(request('member-test', { fid: refs.fid, did: refs.did })), error => error.code === 'permission-denied');
  const before = await refs.documentRef.get();
  const response = await deleteDemo.run(request(refs.uid, { fid: refs.fid, did: refs.did }));
  assert.equal(response.status, 'deleting');
  const afterSnapshot = await refs.documentRef.get();
  assert.equal(afterSnapshot.get('status'), 'deleting');
  await cleanupDeletedDocument.run({ data: { before, after: afterSnapshot }, params: { fid: refs.fid, did: refs.did } });
  await waitFor(async () => !(await refs.documentRef.get()).exists);
  assert.equal((await refs.eventRef.get()).exists, false);
  assert.equal((await refs.eventRef.collection('reminders').doc('reminder-1').get()).exists, false);
  assert.equal((await refs.documentRef.collection('derived').doc('text-1').get()).exists, false);
  const [fileExists] = await bucket.file(objectPath).exists();
  const [thumbnailExists] = await bucket.file(thumbnailPath).exists();
  assert.equal(fileExists, false);
  assert.equal(thumbnailExists, false);
});

```
