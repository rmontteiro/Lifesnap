import { FieldValue, Timestamp, type DocumentReference, type DocumentSnapshot, type QueryDocumentSnapshot, type Transaction } from 'firebase-admin/firestore';
declare namespace FirebaseFirestore {
  export type { DocumentSnapshot, Transaction };
}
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
  await db.runTransaction(async (tx: Transaction) => {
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
  return db.runTransaction(async (tx: Transaction) => {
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
  return db.runTransaction(async (tx: Transaction) => {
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
    const jobRef = args.familyRef.collection('deletionJobs').doc(doc.id);
    const [event, existingJob] = await Promise.all([tx.get(eventRef), tx.get(jobRef)]);
    tx.update(args.documentRef, {
      status: 'deleting', generation: nextGeneration, cleanupStatus: 'queued', cleanupAttempts: 0,
      cleanupQueuedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp()
    });
    if (event.exists) tx.update(eventRef, { status: 'deleting', generation: nextGeneration });
    tx.set(jobRef, {
      documentId: doc.id, generation: nextGeneration, state: 'queued', attempts: 0,
      nextAttemptAt: Timestamp.now(), createdAt: existingJob.exists ? existingJob.get('createdAt') : FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(), lastErrorCode: null
    });
    return nextGeneration;
  });
}


const errorCodeOf = (error: unknown): string => {
  const candidate = error && typeof error === 'object' && 'code' in error ? String((error as { code: unknown }).code) : 'unknown';
  return /^[A-Za-z0-9_-]{1,40}$/.test(candidate) ? candidate : 'unknown';
};

async function deleteStoragePrefix(bucketName: string, prefix: string): Promise<void> {
  const [files] = await getStorage().bucket(bucketName).getFiles({ prefix });
  await Promise.all(files.map((file: { delete: (o: unknown) => Promise<unknown> }) => file.delete({ ignoreNotFound: true })));
}

/** Claims and idempotently cleans one durable deletion job. Failures remain queued for the scheduled retry sweep. */
export async function cleanupDeletionCascade(args: {
  familyId: string;
  documentId: string;
  generation: number;
  deleteStorageObjects?: (prefix: string) => Promise<void>;
}): Promise<boolean> {
  const familyRef = db.doc(`families/${args.familyId}`);
  const documentRef = familyRef.collection('documents').doc(args.documentId);
  const jobRef = familyRef.collection('deletionJobs').doc(args.documentId);
  const leaseUntilMs = Date.now() + 60_000;
  const claim = await db.runTransaction(async (tx: Transaction) => {
    const [job, doc] = await Promise.all([tx.get(jobRef), tx.get(documentRef)]);
    if (!job.exists) return 'missing' as const;
    if (!doc.exists) {
      tx.update(jobRef, { state: 'completed', completedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
      return 'completed' as const;
    }
    if (doc.get('status') !== 'deleting' || generationOf(doc) !== args.generation || job.get('generation') !== args.generation) {
      tx.update(jobRef, { state: 'superseded', updatedAt: FieldValue.serverTimestamp() });
      return 'stale' as const;
    }
    const currentLease = job.get('leaseUntil');
    if (job.get('state') === 'processing' && currentLease instanceof Timestamp && currentLease.toMillis() > Date.now()) return 'busy' as const;
    if (!['queued', 'retrying', 'processing'].includes(String(job.get('state')))) return 'completed' as const;
    const attempts = Number(job.get('attempts') ?? 0) + 1;
    tx.update(jobRef, { state: 'processing', attempts, leaseUntil: Timestamp.fromMillis(leaseUntilMs), updatedAt: FieldValue.serverTimestamp() });
    tx.update(documentRef, { cleanupStatus: 'processing', cleanupAttempts: attempts, cleanupUpdatedAt: FieldValue.serverTimestamp() });
    return 'claimed' as const;
  });
  if (claim !== 'claimed') return claim === 'completed';

  const prefix = `families/${args.familyId}/documents/${args.documentId}/`;
  try {
    const projectId = getApp().options.projectId ?? process.env.GCLOUD_PROJECT ?? 'demo-lifesnap';
    const bucketName = getApp().options.storageBucket ?? `${projectId}.appspot.com`;
    await (args.deleteStorageObjects ?? (p => deleteStoragePrefix(bucketName, p)))(prefix);

    // Recheck immediately before Firestore removal; stale jobs must not remove a later generation.
    const latest = await documentRef.get();
    if (!latest.exists || latest.get('status') !== 'deleting' || generationOf(latest) !== args.generation) {
      await jobRef.set({ state: 'superseded', updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      return false;
    }
    await db.recursiveDelete(familyRef.collection('events').doc(args.documentId));
    await db.recursiveDelete(documentRef);
    await jobRef.set({ state: 'completed', completedAt: FieldValue.serverTimestamp(), leaseUntil: FieldValue.delete(), updatedAt: FieldValue.serverTimestamp(), lastErrorCode: null }, { merge: true });
    return true;
  } catch (error) {
    const job = await jobRef.get();
    const attempts = Number(job.get('attempts') ?? 1);
    const delayMs = Math.min(60 * 60_000, 1000 * 2 ** Math.min(attempts, 12));
    const lastErrorCode = errorCodeOf(error);
    await jobRef.set({ state: 'retrying', nextAttemptAt: Timestamp.fromMillis(Date.now() + delayMs), leaseUntil: FieldValue.delete(), lastErrorCode, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    const latest = await documentRef.get();
    if (latest.exists && latest.get('status') === 'deleting' && generationOf(latest) === args.generation) {
      await documentRef.update({ cleanupStatus: 'retrying', cleanupLastErrorCode: lastErrorCode, cleanupUpdatedAt: FieldValue.serverTimestamp() });
    }
    return false;
  }
}

/** Scans a bounded set of persistent jobs so transient trigger failures are recovered without losing deletion intent. */
export async function retryPendingDeletionCleanup(): Promise<{ inspected: number; completed: number }> {
  const jobs = await db.collectionGroup('deletionJobs').where('state', 'in', ['queued', 'retrying', 'processing']).limit(100).get();
  const due = jobs.docs.filter((job: QueryDocumentSnapshot) => {
    const next = job.get('nextAttemptAt');
    const lease = job.get('leaseUntil');
    return (job.get('state') !== 'processing' || !(lease instanceof Timestamp) || lease.toMillis() <= Date.now()) &&
      (!(next instanceof Timestamp) || next.toMillis() <= Date.now());
  });
  let completed = 0;
  for (const job of due as QueryDocumentSnapshot[]) {
    const family = job.ref.parent.parent;
    if (!family) continue;
    const ok = await cleanupDeletionCascade({ familyId: family.id, documentId: job.id, generation: Number(job.get('generation')) });
    if (ok) completed++;
  }
  return { inspected: due.length, completed };
}

