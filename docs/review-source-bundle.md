# LifeSnap — Arquivos principais para revisão

**Autor:** ChatGPT  
**Data:** 03/12/2026  
**Versão:** 0.3

Fontes da branch `codex/initial-emulator-scaffold`, atualizados após as correções C1–C3 da revisão Claude v0.1. Escopo exclusivo de emulador e dados fictícios. O relatório de validação separado registra comandos e saídas.


## Firestore Rules — `firebase/firestore.rules`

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


## Storage Rules — `firebase/storage.rules`

```rules
rules_version = '2';
service firebase.storage {
  match /b/{bucket}/o {
    // No direct client reads or writes; all access must go through authorized backend functions.
    match /{path=**} { allow read, write: if false; }
  }
}
```


## Callable Functions — `functions/src/index.ts`

```ts
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { isExtractionV1, type ExtractionV1 } from '@lifesnap/shared';
import { commitExtractionIfCurrent, confirmIfCurrent, markDeletingIfCurrent } from './lifecycle';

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
  return confirmIfCurrent({ familyRef, memberRef, documentRef, eventRef, expectedGeneration, reviewedUncertainFields: reviewed, uid });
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
  return { did: documentRef.id, status: 'deleting', generation };
});

export const listDemoDocuments = onCall(async request => {
  const { fid } = await authorize(request.auth?.uid, request.data?.fid);
  const snap = await db.collection(`families/${fid}/documents`).orderBy('createdAt', 'desc').limit(50).get();
  const docs = snap.docs.filter(d => d.get('status') !== 'deleting').map(d => ({ id: d.id, status: d.get('status'), createdAt: d.get('createdAt') ?? null }));
  return { documents: docs };
});
```


## Transações de extração, confirmação e exclusão — `functions/src/lifecycle.ts`

```ts
import { FieldValue, type DocumentReference } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { buildConfirmedEvent, canConfirm, isExtractionV1, type ExtractionV1 } from '@lifesnap/shared';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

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
      throw new HttpsError('failed-precondition', 'Document changed or is being deleted.');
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
  expectedGeneration: number;
  reviewedUncertainFields: string[];
  uid: string;
}): Promise<{ status: 'confirmed' | 'already-confirmed'; eventId: string }> {
  return db.runTransaction(async tx => {
    const [family, member, doc, existing] = await Promise.all([
      tx.get(args.familyRef), tx.get(args.memberRef), tx.get(args.documentRef), tx.get(args.eventRef)
    ]);
    requireActive(family, member);
    if (!doc.exists || doc.get('status') === 'deleting' || generationOf(doc) !== args.expectedGeneration) {
      throw new HttpsError('failed-precondition', 'Document changed or is being deleted.');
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
    const event = buildConfirmedEvent(extraction, doc.id, timezone, args.uid);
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
      throw new HttpsError('failed-precondition', 'Document changed or is already being deleted.');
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
```


## Contrato, validação e construção do evento — `shared/src/index.ts`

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
  assigneeUid: string | null;
  assigneeHint: string | null;
  action: string | null;
  status: 'confirmed';
  confirmedBy: string;
}

export function buildConfirmedEvent(
  x: ExtractionV1,
  sourceDocumentId: string,
  timezone: string,
  confirmedBy: string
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
    assigneeUid: null,
    assigneeHint: x.assigneeHint.value,
    action: x.action.value,
    status: 'confirmed',
    confirmedBy
  };
}
```


## Testes unitários do contrato — `shared/tests/contracts.test.cjs`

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
  const confirmed = buildConfirmedEvent(sample, 'doc-synthetic', 'America/Sao_Paulo', 'user-synthetic');
  assert.equal(confirmed.title, 'Conta fictícia');
  assert.equal(confirmed.dueDate, '2026-12-20');
  assert.equal(confirmed.amountMinor, 1200);
  assert.equal(confirmed.currency, 'BRL');
  assert.equal(confirmed.assigneeHint, null);
  assert.equal(confirmed.status, 'confirmed');
});
```


## Testes de regras Firestore/Storage — `tests/rules.test.mjs`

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
  assert.equal(members.size, 2);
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


## Testes de transações no emulador — `tests/functions.integration.test.mjs`

```js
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
```
