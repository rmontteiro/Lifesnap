import { initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { HttpsError, onCall } from "firebase-functions/v2/https";

initializeApp();
const db = getFirestore();

type Request = { familyId?: unknown; documentId?: unknown };
function requiredId(value: unknown, name: string): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) {
    throw new HttpsError("invalid-argument", `Invalid ${name}`);
  }
  return value;
}
async function authorize(familyId: string) {
  const uid = process.env.FUNCTIONS_EMULATOR ? "emulator-user" : "";
  // Callable context auth is validated by each endpoint before this helper.
  void uid;
  const family = await db.doc(`families/${familyId}`).get();
  if (!family.exists || family.get("status") !== "active") {
    throw new HttpsError("permission-denied", "Family unavailable");
  }
  return family;
}
function callerUid(request: Parameters<Parameters<typeof onCall>[1]>[0]): string {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Sign-in required");
  return uid;
}
async function requireMember(familyId: string, uid: string) {
  await authorize(familyId);
  const member = await db.doc(`families/${familyId}/members/${uid}`).get();
  if (!member.exists || member.get("status") !== "active") {
    throw new HttpsError("permission-denied", "Active family membership required");
  }
  return member;
}

export const listDocuments = onCall(async (request) => {
  const uid = callerUid(request);
  const data = request.data as Request;
  const familyId = requiredId(data.familyId, "familyId");
  await requireMember(familyId, uid);
  const snap = await db.collection(`families/${familyId}/documents`)
    .where("status", "in", ["pending", "confirmed", "rejected", "failed"])
    .limit(50).get();
  return { documents: snap.docs.map((doc) => ({ id: doc.id, status: doc.get("status"), createdAt: doc.get("createdAt"), updatedAt: doc.get("updatedAt") })) };
});

export const getDocument = onCall(async (request) => {
  const uid = callerUid(request);
  const data = request.data as Request;
  const familyId = requiredId(data.familyId, "familyId");
  const documentId = requiredId(data.documentId, "documentId");
  await requireMember(familyId, uid);
  const ref = db.doc(`families/${familyId}/documents/${documentId}`);
  const doc = await ref.get();
  if (!doc.exists || ["deleting", "deleted"].includes(doc.get("status"))) {
    throw new HttpsError("not-found", "Document unavailable");
  }
  return { id: doc.id, uploaderUid: doc.get("uploaderUid"), status: doc.get("status"), extraction: doc.get("extraction"), createdAt: doc.get("createdAt"), updatedAt: doc.get("updatedAt") };
});

export const getDocumentImage = onCall(async (request) => {
  const uid = callerUid(request);
  const data = request.data as Request;
  const familyId = requiredId(data.familyId, "familyId");
  const documentId = requiredId(data.documentId, "documentId");
  await requireMember(familyId, uid);
  const doc = await db.doc(`families/${familyId}/documents/${documentId}`).get();
  if (!doc.exists || ["deleting", "deleted"].includes(doc.get("status"))) {
    throw new HttpsError("not-found", "Document unavailable");
  }
  const path = doc.get("storagePath");
  if (typeof path !== "string" || path !== `families/${familyId}/documents/${documentId}/original`) {
    throw new HttpsError("failed-precondition", "Invalid storage reference");
  }
  const [bytes] = await getStorage().bucket().file(path).download();
  return { contentType: doc.get("contentType") ?? "application/octet-stream", base64: bytes.toString("base64") };
});

export const confirmDocument = onCall(async (request) => {
  const uid = callerUid(request);
  const data = request.data as Request & { title?: unknown; dueDate?: unknown; assigneeUid?: unknown };
  const familyId = requiredId(data.familyId, "familyId");
  const documentId = requiredId(data.documentId, "documentId");
  await requireMember(familyId, uid);
  if (typeof data.title !== "string" || !data.title.trim() || typeof data.dueDate !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(data.dueDate)) {
    throw new HttpsError("invalid-argument", "A title and ISO due date are required");
  }
  const docRef = db.doc(`families/${familyId}/documents/${documentId}`);
  const eventRef = db.doc(`families/${familyId}/events/${documentId}`);
  return db.runTransaction(async (tx) => {
    const [doc, existing] = await Promise.all([tx.get(docRef), tx.get(eventRef)]);
    if (!doc.exists || ["deleting", "deleted"].includes(doc.get("status"))) {
      throw new HttpsError("not-found", "Document unavailable");
    }
    if (existing.exists) return { eventId: existing.id, duplicate: true };
    tx.create(eventRef, {
      sourceDocumentId: documentId, title: data.title.trim(), dueDate: data.dueDate,
      assigneeUid: typeof data.assigneeUid === "string" ? data.assigneeUid : null,
      status: "confirmed", confirmedBy: uid, confirmedAt: FieldValue.serverTimestamp(),
    });
    tx.update(docRef, { status: "confirmed", generation: (doc.get("generation") ?? 0) + 1, updatedAt: FieldValue.serverTimestamp() });
    return { eventId: eventRef.id, duplicate: false };
  });
});

export const requestDocumentDeletion = onCall(async (request) => {
  const uid = callerUid(request);
  const data = request.data as Request;
  const familyId = requiredId(data.familyId, "familyId");
  const documentId = requiredId(data.documentId, "documentId");
  const member = await requireMember(familyId, uid);
  const ref = db.doc(`families/${familyId}/documents/${documentId}`);
  const result = await db.runTransaction(async (tx) => {
    const doc = await tx.get(ref);
    if (!doc.exists) return { alreadyMissing: true };
    const role = member.get("role");
    if (doc.get("uploaderUid") !== uid && role !== "owner") {
      throw new HttpsError("permission-denied", "Only uploader or owner may delete");
    }
    tx.update(ref, { status: "deleting", generation: (doc.get("generation") ?? 0) + 1, deletionRequestedAt: FieldValue.serverTimestamp() });
    const event = db.doc(`families/${familyId}/events/${documentId}`);
    tx.set(event, { status: "deleting" }, { merge: true });
    return { alreadyMissing: false };
  });
  return result;
});
