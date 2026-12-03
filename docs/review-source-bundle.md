# LifeSnap — Arquivos principais para revisão

**Autor:** ChatGPT  
**Data:** 03/12/2026  
**Versão:** 0.2

Este documento reúne os fontes de regras, Functions e testes da branch `codex/initial-emulator-scaffold`. O conteúdo é somente para ambiente de emulação e dados fictícios. O relatório de validação separado lista os comandos e saídas observadas.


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
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { canConfirm, isExtractionV1, type ExtractionV1 } from '@lifesnap/shared';

initializeApp();
const db = getFirestore();
type Role = 'owner' | 'member';
async function authorize(uid: string | undefined, fid: unknown, roles?: Role[]): Promise<{ uid: string; fid: string; role: Role }> {
  if (!uid) throw new HttpsError('unauthenticated', 'Authentication required.');
  if (typeof fid !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(fid)) throw new HttpsError('invalid-argument', 'Invalid family id.');
  const familyRef = db.doc(`families/${fid}`);
  const memberRef = familyRef.collection('members').doc(uid);
  const [family, member] = await Promise.all([familyRef.get(), memberRef.get()]);
  if (!family.exists || family.get('status') !== 'active') throw new HttpsError('permission-denied', 'Family is not active.');
  if (!member.exists || member.get('status') !== 'active') throw new HttpsError('permission-denied', 'Active membership required.');
  const role = member.get('role') as Role;
  if (!['owner', 'member'].includes(role) || (roles && !roles.includes(role))) throw new HttpsError('permission-denied', 'Insufficient role.');
  return { uid, fid, role };
}
function checkDocumentId(id: unknown): asserts id is string {
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new HttpsError('invalid-argument', 'Invalid document id.');
}
// Deterministic fake extractor only. No external AI, network calls, or real document data.
export const extractDemo = onCall(async request => {
  const { fid } = await authorize(request.auth?.uid, request.data?.fid);
  checkDocumentId(request.data?.did);
  const ref = db.doc(`families/${fid}/documents/${request.data.did}`);
  const snap = await ref.get();
  if (!snap.exists || snap.get('status') === 'deleting') throw new HttpsError('not-found', 'Document unavailable.');
  if (!['uploading', 'extracting', 'pending'].includes(snap.get('status'))) throw new HttpsError('failed-precondition', 'Document cannot be processed.');
  const extraction: ExtractionV1 = {
    schemaVersion: 1,
    category: { value: 'other', uncertainty: 'high' },
    title: { value: null, uncertainty: 'missing' },
    dueDate: { value: null, uncertainty: 'missing' },
    amountMinor: { value: null, uncertainty: 'missing' },
    currency: { value: null, uncertainty: 'missing' },
    assigneeHint: { value: null, uncertainty: 'missing' },
    action: { value: null, uncertainty: 'missing' }
  };
  if (!isExtractionV1(extraction)) throw new HttpsError('internal', 'Invalid demo extraction.');
  await ref.update({ status: 'pending', extraction, updatedAt: FieldValue.serverTimestamp() });
  return { did: request.data.did, status: 'pending', extraction };
});

export const confirmDemo = onCall(async request => {
  const { uid, fid } = await authorize(request.auth?.uid, request.data?.fid);
  checkDocumentId(request.data?.did);
  const reviewed = request.data?.reviewedUncertainFields;
  if (!Array.isArray(reviewed) || !reviewed.every((v: unknown) => typeof v === 'string')) throw new HttpsError('invalid-argument', 'Reviewed field list is required.');
  const docRef = db.doc(`families/${fid}/documents/${request.data.did}`);
  const eventRef = db.doc(`families/${fid}/events/${request.data.did}`);
  return db.runTransaction(async tx => {
    const [doc, existing] = await Promise.all([tx.get(docRef), tx.get(eventRef)]);
    if (!doc.exists || doc.get('status') === 'deleting') throw new HttpsError('not-found', 'Document unavailable.');
    if (existing.exists) return { status: 'already-confirmed', eventId: existing.id };
    const extraction = doc.get('extraction') as ExtractionV1 | undefined;
    if (doc.get('status') !== 'pending' || !extraction || !isExtractionV1(extraction)) throw new HttpsError('failed-precondition', 'Document is not awaiting review.');
    if (!canConfirm(extraction, reviewed)) throw new HttpsError('failed-precondition', 'Required fields or uncertainty review are incomplete.');
    // The demo extractor intentionally leaves required values missing; confirmation therefore cannot create an event yet.
    tx.create(eventRef, { status: 'confirmed', sourceDocumentId: doc.id, confirmedBy: uid, confirmedAt: FieldValue.serverTimestamp() });
    tx.update(docRef, { status: 'confirmed', updatedAt: FieldValue.serverTimestamp() });
    return { status: 'confirmed', eventId: doc.id };
  });
});

export const listDemoDocuments = onCall(async request => {
  const { fid } = await authorize(request.auth?.uid, request.data?.fid);
  const snap = await db.collection(`families/${fid}/documents`).orderBy('createdAt', 'desc').limit(50).get();
  const docs = snap.docs.filter(d => d.get('status') !== 'deleting').map(d => ({ id: d.id, status: d.get('status'), createdAt: d.get('createdAt') ?? null }));
  return { documents: docs };
});
```


## Contrato e validação compartilhados — `shared/src/index.ts`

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
export function canConfirm(x: ExtractionV1, reviewedUncertainFields: string[]): boolean {
  const required = [x.title, x.dueDate];
  if (required.some(f => f.value === null || f.uncertainty === 'missing')) return false;
  const fields = Object.entries(x).filter(([key]) => key !== 'schemaVersion');
  return fields.every(([key, value]) => {
    const field = value as Field<unknown>;
    return field.uncertainty !== 'high' || reviewedUncertainFields.includes(key);
  });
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
