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
