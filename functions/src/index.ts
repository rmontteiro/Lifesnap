import { getApps, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore, type DocumentSnapshot } from 'firebase-admin/firestore';
declare namespace FirebaseFirestore {
  export type { DocumentSnapshot };
}
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { defineInt, defineSecret, defineString } from 'firebase-functions/params';
import { onMessagePublished } from 'firebase-functions/v2/pubsub';
import { GoogleAuth } from 'google-auth-library';
import { ANDROID_PUBLISHER_SCOPE, PlayApiError, ReviewerCodeError, createPlayApi, isEntitlementActive, redeemReviewerCode, refreshFromNotification, subscriptionDocPath, verifyAndStore, type PlayApi } from './billing';
import { InvalidRecordError, parseRecordInput, quotaDay } from './analyze';
import * as logger from 'firebase-functions/logger';
import { getStorage } from 'firebase-admin/storage';
import { GoogleGenAI } from '@google/genai';
import { DEFAULT_GEMINI_MODEL, MAX_INLINE_BYTES, MAX_TEXT_CHARS, SUPPORTED_MIME_TYPES, emptyExtraction, extractWithGemini, type ExtractionInput, type GenerateContentClient } from './extractor';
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
const geminiApiKey = defineSecret('GEMINI_API_KEY');
const geminiModel = defineString('GEMINI_MODEL', { default: DEFAULT_GEMINI_MODEL });
let geminiClient: { key: string; client: GoogleGenAI } | null = null;

function configuredGeminiKey(): string | null {
  try {
    const key = geminiApiKey.value();
    return typeof key === 'string' && key.trim() ? key.trim() : null;
  } catch {
    return null;
  }
}

async function resolveInput(fid: string, did: string, text: unknown): Promise<ExtractionInput | null> {
  if (text !== undefined && text !== null) {
    if (typeof text !== 'string' || !text.trim()) throw new HttpsError('invalid-argument', 'Text must be a non-empty string.');
    if (text.length > MAX_TEXT_CHARS) throw new HttpsError('invalid-argument', `Text is limited to ${MAX_TEXT_CHARS} characters.`);
    return { kind: 'text', text };
  }
  const file = getStorage().bucket().file(`families/${fid}/documents/${did}/original`);
  const [exists] = await file.exists();
  if (!exists) return null;
  const [metadata] = await file.getMetadata();
  const mimeType = String(metadata.contentType ?? '').toLowerCase();
  const size = Number(metadata.size ?? 0);
  if (!SUPPORTED_MIME_TYPES.has(mimeType)) throw new HttpsError('failed-precondition', 'Unsupported file type.');
  if (!Number.isFinite(size) || size <= 0 || size > MAX_INLINE_BYTES) throw new HttpsError('failed-precondition', 'File is empty or too large.');
  const [bytes] = await file.download();
  return { kind: 'file', bytes, mimeType };
}

async function runGemini(key: string, input: ExtractionInput): Promise<ExtractionV1> {
  if (!geminiClient || geminiClient.key !== key) geminiClient = { key, client: new GoogleGenAI({ apiKey: key }) };
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
  try {
    return await extractWithGemini(geminiClient.client as unknown as GenerateContentClient, geminiModel.value(), input, today);
  } catch (error) {
    // Never log document content; only the error class/status.
    const status = (error as { status?: unknown })?.status;
    logger.warn('gemini extraction failed', { status: typeof status === 'number' ? status : 'unknown' });
    throw new HttpsError('unavailable', 'Could not read the document right now. Try again or fill it in manually.');
  }
}

async function extract(uid: string, fid: string, did: string, text: unknown): Promise<ExtractionV1> {
  const key = configuredGeminiKey();
  // Without a configured key (emulators, tests) the deterministic empty extraction is used,
  // so the person fills the fields by hand. No external call is made in that case.
  if (!key) return emptyExtraction();
  const input = await resolveInput(fid, did, text);
  if (!input) return emptyExtraction();
  await requireSubscription(uid);
  await consumeDailyQuota(uid);
  return runGemini(key, input);
}

// ---------------------------------------------------------------------------
// Subscription (Google Play Billing) and server-side AI analysis.
// Only the AI request reaches the server; the rest of each record stays on the phone.
// ---------------------------------------------------------------------------
const billingMode = defineString('BILLING_MODE', { default: 'play' });
const playPackageName = defineString('PLAY_PACKAGE_NAME', { default: 'com.lifesnapmobile' });
const playProducts = defineString('PLAY_SUBSCRIPTION_PRODUCTS', { default: 'lifesnap_premium' });
const aiDailyLimit = defineInt('AI_DAILY_LIMIT', { default: 50 });
const playRtdnTopic = defineString('PLAY_RTDN_TOPIC', { default: 'play-billing' });

let playApi: PlayApi | null = null;
function getPlayApi(): PlayApi {
  if (!playApi) {
    const auth = new GoogleAuth({ scopes: [ANDROID_PUBLISHER_SCOPE] });
    playApi = createPlayApi(async () => {
      const token = await auth.getAccessToken();
      if (!token) throw new PlayApiError(401);
      return token;
    });
  }
  return playApi;
}
const allowedProducts = () => new Set(playProducts.value().split(',').map(p => p.trim()).filter(Boolean));
const billingEnforced = () => billingMode.value() !== 'disabled';

async function requireSubscription(uid: string): Promise<void> {
  if (!billingEnforced()) return;
  const sub = await db.doc(subscriptionDocPath(uid)).get();
  if (!isEntitlementActive(sub.data(), Date.now())) {
    throw new HttpsError('permission-denied', 'An active LifeSnap subscription is required.', { reason: 'subscription-required' });
  }
}

async function consumeDailyQuota(uid: string): Promise<void> {
  const now = Date.now();
  const usageRef = db.doc(`users/${uid}/usage/${quotaDay(now)}`);
  const limit = aiDailyLimit.value();
  await db.runTransaction(async tx => {
    const usage = await tx.get(usageRef);
    const count = usage.exists ? Number(usage.get('aiRequests') ?? 0) : 0;
    if (count >= limit) throw new HttpsError('resource-exhausted', 'Daily AI limit reached. Try again tomorrow.', { reason: 'daily-limit' });
    tx.set(usageRef, { aiRequests: count + 1, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  });
}

/**
 * Analyzes one record (photo, audio, document, typed text or manual form) with the AI and
 * returns the extraction. Requires sign-in and an active subscription. Content is not stored.
 */
export const analyzeRecord = onCall({ secrets: [geminiApiKey], memory: '512MiB', timeoutSeconds: 120 }, async request => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Authentication required.');
  let parsed;
  try {
    parsed = parseRecordInput(request.data);
  } catch (error) {
    if (error instanceof InvalidRecordError) throw new HttpsError('invalid-argument', error.message);
    throw error;
  }
  await requireSubscription(uid);
  const key = configuredGeminiKey();
  if (!key) throw new HttpsError('failed-precondition', 'AI is not configured on the server.');
  await consumeDailyQuota(uid);
  const extraction = await runGemini(key, parsed.input);
  return { kind: parsed.kind, extraction };
});

export const getSubscriptionStatus = onCall(async request => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Authentication required.');
  const data = (await db.doc(subscriptionDocPath(uid)).get()).data();
  return {
    required: billingEnforced(),
    active: !billingEnforced() || isEntitlementActive(data, Date.now()),
    productId: (data?.productId as string | undefined) ?? null,
    expiryTimeMillis: (data?.expiryTimeMillis as number | undefined) ?? null,
    state: (data?.state as string | undefined) ?? null
  };
});

const reviewerAccessCode = defineSecret('REVIEWER_ACCESS_CODE');

/**
 * Google Play reviewers type the code from Play Console (Login details) to use the AI without
 * paying. The code is only in the REVIEWER_ACCESS_CODE secret; see docs/subscription-and-server-ai.md.
 */
export const redeemReviewerAccess = onCall({ secrets: [reviewerAccessCode] }, async request => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Authentication required.');
  let configured: string | null = null;
  try {
    configured = reviewerAccessCode.value() || null;
  } catch {
    configured = null;
  }
  try {
    return await redeemReviewerCode({ db, uid, code: request.data?.code, configuredCode: configured, day: quotaDay(Date.now()) });
  } catch (error) {
    if (error instanceof ReviewerCodeError) {
      if (error.reason === 'too-many-attempts') throw new HttpsError('resource-exhausted', 'Too many attempts. Try again tomorrow.', { reason: error.reason });
      throw new HttpsError('permission-denied', 'Invalid access code.', { reason: error.reason });
    }
    throw error;
  }
});

/** Called by the app after a Google Play purchase, and on "restore purchases". */
export const verifyPlaySubscription = onCall(async request => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Authentication required.');
  const purchaseToken = request.data?.purchaseToken;
  if (typeof purchaseToken !== 'string' || purchaseToken.length < 10 || purchaseToken.length > 4096) {
    throw new HttpsError('invalid-argument', 'Invalid purchase token.');
  }
  try {
    const entitlement = await verifyAndStore({
      db, play: getPlayApi(), uid, packageName: playPackageName.value(), purchaseToken, allowedProducts: allowedProducts()
    });
    return { active: entitlement.entitled, productId: entitlement.productId, expiryTimeMillis: entitlement.expiryTimeMillis, state: entitlement.state };
  } catch (error) {
    if (error instanceof PlayApiError) {
      logger.warn('play verification failed', { status: error.status });
      if (error.status === 400 || error.status === 404 || error.status === 410) throw new HttpsError('invalid-argument', 'Purchase not found.');
      throw new HttpsError('unavailable', 'Could not reach Google Play. Try again.');
    }
    throw error;
  }
});

/** Google Play real-time developer notifications (renewals, cancellations, refunds). */
export const playBillingNotifications = onMessagePublished(playRtdnTopic, async event => {
  const message = event.data.message.json as { packageName?: string; subscriptionNotification?: { purchaseToken?: string } } | undefined;
  const purchaseToken = message?.subscriptionNotification?.purchaseToken;
  if (!purchaseToken || message?.packageName !== playPackageName.value()) return;
  await refreshFromNotification({ db, play: getPlayApi(), packageName: playPackageName.value(), purchaseToken, allowedProducts: allowedProducts() });
});

// Extracts with Gemini when GEMINI_API_KEY is configured; otherwise returns an empty extraction.
// Input: optional `text` (typed document) or the Storage object families/{fid}/documents/{did}/original.
export const extractDemo = onCall({ secrets: [geminiApiKey] }, async request => {
  const { uid, fid } = await authorize(request.auth?.uid, request.data?.fid);
  checkDocumentId(request.data?.did);
  const familyRef = db.doc(`families/${fid}`);
  const memberRef = familyRef.collection('members').doc(uid);
  const documentRef = familyRef.collection('documents').doc(request.data.did);
  const initial = await documentRef.get();
  const expectedGeneration = currentGeneration(initial);
  if (!['uploading', 'extracting', 'pending'].includes(initial.get('status'))) throw new HttpsError('failed-precondition', 'Document cannot be processed.');
  const extraction = await extract(uid, fid, documentRef.id, request.data?.text);
  if (!isExtractionV1(extraction)) throw new HttpsError('internal', 'Invalid extraction.');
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

