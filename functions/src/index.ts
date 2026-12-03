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
