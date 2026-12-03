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
