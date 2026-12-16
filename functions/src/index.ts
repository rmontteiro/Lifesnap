import { getApps, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore, type DocumentSnapshot } from 'firebase-admin/firestore';
declare namespace FirebaseFirestore {
  export type { DocumentSnapshot };
}
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { isExtractionV1, type ExtractionV1 } from '@lifesnap/shared';
import { cleanupDeletionCascade, commitExtractionIfCurrent, confirmIfCurrent, markDeletingIfCurrent, retryPendingDeletionCleanup } from './lifecycle';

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

// Marks deletion, advances the generation, and writes a durable cleanup job atomically.
export const deleteDemo = onCall(async request => {
  const { uid, fid } = await authorize(request.auth?.uid, request.data?.fid);
  checkDocumentId(request.data?.did);
  const familyRef = db.doc(`families/${fid}`);
  const memberRef = familyRef.collection('members').doc(uid);
  const documentRef = familyRef.collection('documents').doc(request.data.did);
  const initial = await documentRef.get();
  const expectedGeneration = currentGeneration(initial);
  const generation = await markDeletingIfCurrent({ familyRef, memberRef, documentRef, expectedGeneration, uid });
  return { did: documentRef.id, status: 'deleting', cleanupStatus: 'queued', generation };
});

export const listDemoDocuments = onCall(async request => {
  const { fid } = await authorize(request.auth?.uid, request.data?.fid);
  const snap = await db.collection(`families/${fid}/documents`).orderBy('createdAt', 'desc').limit(50).get();
  const docs = snap.docs.map((d: DocumentSnapshot) => ({
    id: d.id, status: d.get('status'), cleanupStatus: d.get('cleanupStatus') ?? null,
    createdAt: d.get('createdAt') ?? null
  }));
  return { documents: docs };
});

// Confirmed events for the agenda view. Includes the extraction payload so the
// client can render title/date/category without N+1 document fetches.
export const listDemoEvents = onCall(async request => {
  const { fid } = await authorize(request.auth?.uid, request.data?.fid);
  const snap = await db.collection(`families/${fid}/events`).limit(200).get();
  const events = snap.docs
    .filter((d: DocumentSnapshot) => d.get('status') === 'confirmed')
    .map((d: DocumentSnapshot) => ({
      id: d.id,
      title: d.get('title') ?? '',
      dueDate: d.get('dueDate') ?? '',
      category: d.get('category') ?? null,
      amountMinor: d.get('amountMinor') ?? null,
      currency: d.get('currency') ?? null,
      assigneeHint: d.get('assigneeHint') ?? null,
      sourceDocumentId: d.get('sourceDocumentId') ?? d.id,
    }));
  return { events };
});

// Google Calendar integration (mirrors the HTML prototype's gcalImport):
// stores imported events under families/{fid}/gcalEvents so they show up in
// every member's agenda alongside locally confirmed events.
export const importGoogleCalendarEvents = onCall(async request => {
  const { fid } = await authorize(request.auth?.uid, request.data?.fid);
  const raw = request.data?.events;
  if (!Array.isArray(raw)) throw new HttpsError('invalid-argument', 'events must be an array.');
  const dateRe = /^\d{4}-\d{2}-\d{2}$/;
  const incoming = raw
    .filter((e: unknown) => {
      const ev = e as Record<string, unknown>;
      return typeof ev.gcalId === 'string' && ev.gcalId.length <= 128 &&
        typeof ev.summary === 'string' && dateRe.test(String(ev.date));
    })
    .slice(0, 200);
  const col = db.collection(`families/${fid}/gcalEvents`);
  let imported = 0;
  for (const ev of incoming) {
    await col.doc(String(ev.gcalId)).set({
      gcalId: String(ev.gcalId),
      summary: String(ev.summary).slice(0, 300),
      date: String(ev.date),
      startTz: typeof ev.startTz === 'string' ? ev.startTz : null,
      htmlLink: typeof ev.htmlLink === 'string' ? ev.htmlLink : null,
      source: 'gcal',
      importedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    imported++;
  }
  return { imported };
});

export const listGcalEvents = onCall(async request => {
  const { fid } = await authorize(request.auth?.uid, request.data?.fid);
  const snap = await db.collection(`families/${fid}/gcalEvents`).limit(200).get();
  return {
    events: snap.docs.map((d: DocumentSnapshot) => ({
      id: d.id,
      summary: d.get('summary') ?? '',
      date: d.get('date') ?? '',
      source: d.get('source') ?? 'gcal',
    })),
  };
});


export const listDemoMembers = onCall(async request => {
  const { fid } = await authorize(request.auth?.uid, request.data?.fid);
  const snap = await db.collection(`families/${fid}/members`).where('status', '==', 'active').get();
  return { members: snap.docs
    .filter((member: DocumentSnapshot) => ['owner', 'member'].includes(String(member.get('role'))))
    .map((member: DocumentSnapshot) => ({ uid: member.id, role: member.get('role'), displayName: typeof member.get('displayName') === 'string' ? member.get('displayName') : null }))
    .sort((a: { uid: string }, b: { uid: string }) => a.uid.localeCompare(b.uid)) };
});

// The job is committed in the same transaction as the deleting state; this trigger starts the cascade.
export const cleanupDeletedDocument = onDocumentCreated({
  document: 'families/{fid}/deletionJobs/{did}',
  retry: true
}, async event => {
  const job = event.data;
  if (!job?.exists || job.get('state') !== 'queued') return;
  const generation = job.get('generation');
  if (!Number.isSafeInteger(generation) || generation < 0) throw new HttpsError('failed-precondition', 'Invalid deletion generation.');
  await cleanupDeletionCascade({ familyId: event.params.fid, documentId: event.params.did, generation });
});

// Durable retry path for jobs whose trigger failed or whose cleanup encountered a transient error.
export const retryDeletionCleanup = onSchedule('every 1 minutes', async () => {
  await retryPendingDeletionCleanup();
});

