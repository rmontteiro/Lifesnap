import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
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
import { AptoideApiError, AptoidePurchaseError, createAptoideApi, verifyAptoidePurchase as grantAptoidePurchase } from './aptoide';
import { ANDROID_PUBLISHER_SCOPE, CreditPurchaseError, PlayApiError, ReviewerCodeError, creditsDocPath, verifyAndGrantCredits, createPlayApi, isEntitlementActive, redeemReviewerCode, refreshFromNotification, subscriptionDocPath, verifyAndStore, type PlayApi } from './billing';
import { deleteAccountData } from './account';
import { FamilyError, acceptInvite, addComment, createInvite, deleteComment, deleteEvent, leaveFamily as leaveFamilyOf, readFamily, removeMember, respondEvent, revokeInvite, saveEvent, setMemberRole, updateEvent, type FamilyFailure } from './family';
import { acceptViewerInvite, changeViewer, createViewerInvite, leaveViewing, listViewers, listViewing, readViewing, setExternalConsent } from './viewers';
import { findTime, parseSearch, setAvailability } from './findTime';
import { createTransport } from 'nodemailer';
import { EmailAlertError, sendDueEmails, setEmailReminders } from './emailAlerts';
import { UsageError, saveUsage, summarizeUsage } from './usage';
import { MAX_PREFERENCE_CHARS, rankSlotsWithGemini, validZone } from './slotRanking';
import { InvalidRecordError, parseRecordInput, quotaDay } from './analyze';
import { organizeNoteWithGemini, parseNoteInput } from './note';
import { CREDIT_PRODUCTS, SUBSCRIPTION_PRODUCT_IDS, quotaMonth } from './plans';
import { MediaLimitError, enforceMediaLimits } from './mediaLimits';
import { QuotaError, freeReadingsUsed, monthlyUsagePath, parseDeviceHash, recordTokenUsage, refundAnalysis, reserveAnalysis, type QuotaFailure } from './quota';
import * as logger from 'firebase-functions/logger';
import { getStorage } from 'firebase-admin/storage';
import { GoogleGenAI } from '@google/genai';
import { DEFAULT_GEMINI_MODEL, MAX_INLINE_BYTES, MAX_TEXT_CHARS, SUPPORTED_MIME_TYPES, emptyExtraction, extractWithGeminiDetailed, type ExtractionInput, type GenerateContentClient, type TokenUsage } from './extractor';
import { isExtractionV1, type ExtractionV1 } from '@lifesnap/shared';
import { cleanupDeletionCascade, commitExtractionIfCurrent, confirmIfCurrent, markDeletingIfCurrent, retryPendingDeletionCleanup } from './lifecycle';
import { parseLang, type Lang } from './lang';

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

type GeminiCall<T> = (client: GenerateContentClient, model: string, today: string) => Promise<T>;

async function runGemini<T>(key: string, call: GeminiCall<T>): Promise<T> {
  if (!geminiClient || geminiClient.key !== key) geminiClient = { key, client: new GoogleGenAI({ apiKey: key }) };
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
  try {
    return await call(geminiClient.client as unknown as GenerateContentClient, geminiModel.value(), today);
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
  return (await analyzeWithQuota(uid, fid, input, input.kind === 'text' ? 'text' : kindOfMime(input.mimeType), readRecord(input))).extraction;
}

// ---------------------------------------------------------------------------
// Subscription (Google Play Billing) and server-side AI analysis.
// Only the AI request reaches the server; the rest of each record stays on the phone.
// ---------------------------------------------------------------------------
const billingMode = defineString('BILLING_MODE', { default: 'play' });
const playPackageName = defineString('PLAY_PACKAGE_NAME', { default: 'lifesnap.apt' });
const playProducts = defineString('PLAY_SUBSCRIPTION_PRODUCTS', { default: SUBSCRIPTION_PRODUCT_IDS.join(',') });
// Safety ceiling per person per day, above every plan's normal use (Gold = 750/month ≈ 25/day).
const aiDailyLimit = defineInt('AI_DAILY_LIMIT', { default: 100 });
// Free readings for who has no plan: per person and phone, with a ceiling for everybody together.
const freeAiLimit = defineInt('FREE_AI_MONTHLY_LIMIT', { default: 5 });
const freeAiCeiling = defineInt('FREE_AI_MONTHLY_CEILING', { default: 20000 });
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
/** A missing or invalid value (0 outside a deployed function) falls back to the default ceiling. */
const dailyLimit = () => {
  const value = Number(aiDailyLimit.value());
  return Number.isSafeInteger(value) && value > 0 ? value : 100;
};

const freeAllowance = () => {
  const whole = (value: number, fallback: number) => (Number.isSafeInteger(value) && value > 0 ? value : fallback);
  return { limit: whole(Number(freeAiLimit.value()), 5), ceiling: whole(Number(freeAiCeiling.value()), 20000) };
};

/**
 * Sessions without a Google account exist only to use the free readings. Anyone can create
 * them without limit, so they may not guess codes, buy or join families.
 */
function requireAccount(auth: { uid: string; token?: { firebase?: { sign_in_provider?: string } } }): void {
  if (process.env.FUNCTIONS_EMULATOR === 'true') return;
  if (auth.token?.firebase?.sign_in_provider === 'anonymous') {
    throw new HttpsError('failed-precondition', 'Sign in with Google to continue.', { reason: 'account-required' });
  }
}

const quotaMessages: Record<QuotaFailure, string> = {
  'subscription-required': 'An active LifeSnap plan or analysis credits are required.',
  'free-limit': 'The free readings of this month are used up.',
  'free-unavailable': 'Free readings are not available right now.',
  'monthly-limit': 'Your plan allowance for this month is used up. Buy extra analyses or upgrade your plan.',
  'daily-limit': 'Daily AI limit reached. Try again tomorrow.',
  'family-full': 'This family has more members than the plan covers. Add a member to the plan.'
};

function quotaHttpsError(error: QuotaError): HttpsError {
  const code = ['subscription-required', 'free-limit', 'free-unavailable', 'family-full'].includes(error.reason) ? 'permission-denied' : 'resource-exhausted';
  return new HttpsError(code, quotaMessages[error.reason], { reason: error.reason });
}

const kindOfMime = (mime: string) => (mime.startsWith('audio/') ? 'audio' : mime === 'application/pdf' ? 'document' : 'photo');

const readRecord = (input: ExtractionInput, lang: Lang = 'pt'): GeminiCall<{ extraction: ExtractionV1; usage: TokenUsage }> =>
  (client, model, today) => extractWithGeminiDetailed(client, model, input, today, lang);

/** Reserves one analysis (plan allowance or credit), runs the AI, refunds it if the AI fails. */
async function analyzeWithQuota<T extends { usage: TokenUsage }>(uid: string, fid: unknown, input: ExtractionInput, kind: string, call: GeminiCall<T>, device?: unknown): Promise<T> {
  try {
    await enforceMediaLimits(input);
  } catch (error) {
    if (error instanceof MediaLimitError) throw new HttpsError('invalid-argument', error.message, { reason: error.reason });
    throw error;
  }
  let reservation;
  try {
    reservation = await reserveAnalysis({
      db, uid, fid, billingEnforced: billingEnforced(), dailyLimit: dailyLimit(),
      deviceHash: parseDeviceHash(device), free: freeAllowance()
    });
  } catch (error) {
    if (error instanceof QuotaError) throw quotaHttpsError(error);
    throw error;
  }
  const key = configuredGeminiKey();
  if (!key) {
    await refundAnalysis(db, uid, reservation).catch(() => undefined);
    throw new HttpsError('failed-precondition', 'AI is not configured on the server.');
  }
  try {
    const result = await runGemini(key, call);
    await recordTokenUsage(db, reservation, kind, result.usage).catch(() => undefined);
    return result;
  } catch (error) {
    await refundAnalysis(db, uid, reservation).catch(() => undefined);
    throw error;
  }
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
  const { extraction } = await analyzeWithQuota(uid, request.data?.fid, parsed.input, parsed.kind, readRecord(parsed.input, parseLang(request.data?.lang)), request.data?.device);
  return { kind: parsed.kind, extraction };
});

/**
 * Turns a typed draft or a dictated audio into a clear note about a scheduled item. Same rules as
 * analyzeRecord: sign-in, an active plan or credit (uses one analysis), and nothing is stored.
 */
export const organizeNote = onCall({ secrets: [geminiApiKey], memory: '512MiB', timeoutSeconds: 120 }, async request => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Authentication required.');
  let parsed: ReturnType<typeof parseNoteInput>;
  try {
    parsed = parseNoteInput(request.data);
  } catch (error) {
    if (error instanceof InvalidRecordError) throw new HttpsError('invalid-argument', error.message);
    throw error;
  }
  const { input, event } = parsed;
  const { note } = await analyzeWithQuota(uid, request.data?.fid, input, 'note',
    (client, model, today) => organizeNoteWithGemini(client, model, input, event, today, parseLang(request.data?.lang)), request.data?.device);
  return { note };
});

export const getSubscriptionStatus = onCall(async request => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Authentication required.');
  const now = Date.now();
  const deviceHash = parseDeviceHash(request.data?.device);
  const freeUsed = deviceHash ? await freeReadingsUsed(db, uid, deviceHash, quotaMonth(now)) : null;
  const [sub, usage, credits] = await Promise.all([
    db.doc(subscriptionDocPath(uid)).get(),
    db.doc(monthlyUsagePath(uid, quotaMonth(now))).get(),
    db.doc(creditsDocPath(uid)).get()
  ]);
  const data = sub.data();
  const active = isEntitlementActive(data, now);
  return {
    required: billingEnforced(),
    active: !billingEnforced() || active,
    productId: (data?.productId as string | undefined) ?? null,
    plan: active ? ((data?.plan as string | undefined) ?? null) : null,
    monthlyQuota: active ? Number(data?.monthlyQuota ?? 0) : 0,
    usedThisMonth: Number(usage.get('aiRequests') ?? 0),
    maxMembers: active ? Number(data?.maxMembers ?? 1) : 1,
    credits: Number(credits.get('balance') ?? 0),
    ...(freeUsed === null ? {} : { freeLimit: freeAllowance().limit, freeUsed }),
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
  requireAccount(request.auth!);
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
  requireAccount(request.auth!);
  const purchaseToken = request.data?.purchaseToken;
  if (typeof purchaseToken !== 'string' || purchaseToken.length < 10 || purchaseToken.length > 4096) {
    throw new HttpsError('invalid-argument', 'Invalid purchase token.');
  }
  try {
    const entitlement = await verifyAndStore({
      db, play: getPlayApi(), uid, packageName: playPackageName.value(), purchaseToken, allowedProducts: allowedProducts()
    });
    return {
      active: entitlement.entitled, productId: entitlement.productId, plan: entitlement.plan,
      monthlyQuota: entitlement.monthlyQuota, maxMembers: entitlement.maxMembers,
      expiryTimeMillis: entitlement.expiryTimeMillis, state: entitlement.state
    };
  } catch (error) {
    if (error instanceof PlayApiError) {
      logger.warn('play verification failed', { status: error.status });
      if (error.status === 400 || error.status === 404 || error.status === 410) throw new HttpsError('invalid-argument', 'Purchase not found.');
      throw new HttpsError('unavailable', 'Could not reach Google Play. Try again.');
    }
    throw error;
  }
});

/** Called by the app after buying a pay-as-you-go pack (one-time product), and on restore. */
export const verifyPlayCredits = onCall(async request => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Authentication required.');
  requireAccount(request.auth!);
  const { purchaseToken, productId } = request.data ?? {};
  if (typeof purchaseToken !== 'string' || purchaseToken.length < 10 || purchaseToken.length > 4096 || typeof productId !== 'string') {
    throw new HttpsError('invalid-argument', 'Invalid purchase.');
  }
  try {
    return await verifyAndGrantCredits({
      db, play: getPlayApi(), uid, packageName: playPackageName.value(), productId, purchaseToken, creditProducts: CREDIT_PRODUCTS
    });
  } catch (error) {
    if (error instanceof CreditPurchaseError) throw new HttpsError('invalid-argument', 'Purchase not valid.', { reason: error.reason });
    if (error instanceof PlayApiError) {
      logger.warn('play credit verification failed', { status: error.status });
      if (error.status === 400 || error.status === 404 || error.status === 410) throw new HttpsError('invalid-argument', 'Purchase not found.');
      throw new HttpsError('unavailable', 'Could not reach Google Play. Try again.');
    }
    throw error;
  }
});

const aptoideApiKey = defineSecret('APTOIDE_API_KEY');

/** Called by the Aptoide edition after a purchase, and for the ones still waiting when the screen opens. */
export const verifyAptoidePurchase = onCall({ secrets: [aptoideApiKey] }, async request => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Authentication required.');
  requireAccount(request.auth!);
  const { purchaseToken, productId } = request.data ?? {};
  if (typeof purchaseToken !== 'string' || purchaseToken.length < 10 || purchaseToken.length > 4096 || typeof productId !== 'string') {
    throw new HttpsError('invalid-argument', 'Invalid purchase.');
  }
  try {
    return await grantAptoidePurchase({
      db, aptoide: createAptoideApi(() => aptoideApiKey.value().trim()), uid, packageName: playPackageName.value(), productId, purchaseToken
    });
  } catch (error) {
    if (error instanceof AptoidePurchaseError) throw new HttpsError('invalid-argument', 'Purchase not valid.', { reason: error.reason });
    if (error instanceof AptoideApiError) {
      logger.warn('aptoide verification failed', { status: error.status });
      if (error.status === 400 || error.status === 404 || error.status === 410) throw new HttpsError('invalid-argument', 'Purchase not found.');
      throw new HttpsError('unavailable', 'Could not reach Aptoide. Try again.');
    }
    throw error;
  }
});

/** "Excluir conta" in the app. `confirm: true` avoids an accidental call. It does not cancel the Play subscription. */
export const deleteMyAccount = onCall(async request => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Authentication required.');
  if (request.data?.confirm !== true) throw new HttpsError('invalid-argument', 'Confirmation is required.');
  await deleteAccountData({ db, uid, deleteLogin: id => getAuth().deleteUser(id) });
  return { deleted: true };
});

// ---------------------------------------------------------------------------
// Family: invites, members and shared items (see family.ts). The family always comes from the
// caller's own membership, never from an id sent by the phone.
// ---------------------------------------------------------------------------
const familyErrors: Record<FamilyFailure, [ConstructorParameters<typeof HttpsError>[0], string]> = {
  'family-plan-required': ['permission-denied', 'The family owner needs an active family plan.'],
  'family-full': ['permission-denied', quotaMessages['family-full']],
  'owner-only': ['permission-denied', 'Only the family owner can do this.'],
  'role-not-allowed': ['permission-denied', 'Your role in the family does not allow this.'],
  'role-invalid': ['invalid-argument', 'Invalid role.'],
  'already-in-family': ['failed-precondition', 'This account is already in a family.'],
  'not-in-family': ['permission-denied', 'This account is not in a family.'],
  'invite-invalid': ['not-found', 'Invalid invite code.'],
  'invite-used': ['failed-precondition', 'This invite was already used.'],
  'invite-expired': ['failed-precondition', 'This invite has expired.'],
  'too-many-attempts': ['resource-exhausted', 'Too many attempts. Try again tomorrow.'],
  'member-not-found': ['not-found', 'Member not found.'],
  'event-invalid': ['invalid-argument', 'Invalid item.'],
  'event-not-found': ['not-found', 'Item not found.'],
  'too-many-events': ['resource-exhausted', 'This family has too many shared items.'],
  'comment-invalid': ['invalid-argument', 'Invalid comment.'],
  'too-many-comments': ['resource-exhausted', 'This item has too many comments.'],
  'availability-invalid': ['invalid-argument', 'Invalid busy times.'],
  'search-invalid': ['invalid-argument', 'Invalid search.'],
  'not-participant': ['permission-denied', 'Only who was invited can answer.'],
  'viewer-invalid': ['invalid-argument', 'Invalid viewer access.'],
  'viewer-not-found': ['not-found', 'This access has ended.']
};

const asHttps = (error: unknown): never => {
  if (!(error instanceof FamilyError)) throw error;
  const [code, message] = familyErrors[error.reason];
  throw new HttpsError(code, message, { reason: error.reason });
};

/** A signed-in callable whose refusals reach the app as `details.reason`. */
const familyCall = <T>(run: (uid: string, data: Record<string, unknown>, name: unknown) => Promise<T>, needsAccount = false) =>
  onCall({ maxInstances: 10 }, async request => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'Authentication required.');
    if (needsAccount) requireAccount(request.auth!);
    try {
      return await run(uid, (request.data ?? {}) as Record<string, unknown>, request.auth?.token?.name);
    } catch (error) {
      return asHttps(error);
    }
  });

export const getMyFamily = familyCall(uid => readFamily({ db, uid, billingEnforced: billingEnforced() }));

/** Returns the invite code. It is shown once: the server keeps only its hash. */
export const createFamilyInvite = familyCall((uid, data, displayName) =>
  createInvite({ db, uid, displayName, role: data.role, billingEnforced: billingEnforced() }), true);

export const revokeFamilyInvite = familyCall(async (uid, data) => {
  await revokeInvite({ db, uid, inviteId: data.inviteId });
  return { revoked: true };
});

export const acceptFamilyInvite = familyCall((uid, data, displayName) =>
  acceptInvite({ db, uid, displayName, code: data.code, day: quotaDay(Date.now()), billingEnforced: billingEnforced() }), true);

export const removeFamilyMember = familyCall(async (uid, data) => {
  await removeMember({ db, uid, memberUid: data.uid });
  return { removed: true };
});

export const setFamilyMemberRole = familyCall((uid, data) => setMemberRole({ db, uid, memberUid: data.uid, role: data.role }));

/** A member leaves; the owner ends the family. `confirm: true` avoids an accidental call. */
export const leaveFamily = familyCall(async (uid, data) => {
  if (data.confirm !== true) throw new HttpsError('invalid-argument', 'Confirmation is required.');
  await leaveFamilyOf({ db, uid });
  return { left: true };
});

export const saveFamilyEvent = familyCall((uid, data) => saveEvent({ db, uid, recordId: data.recordId, event: data.event }));

export const updateFamilyEvent = familyCall((uid, data) => updateEvent({ db, uid, eventId: data.eventId, changes: data.changes }));

export const deleteFamilyEvent = familyCall(async (uid, data) => {
  await deleteEvent({ db, uid, eventId: data.eventId });
  return { deleted: true };
});

export const addFamilyComment = familyCall((uid, data) => addComment({ db, uid, eventId: data.eventId, text: data.text }));

export const deleteFamilyComment = familyCall(async (uid, data) => {
  await deleteComment({ db, uid, eventId: data.eventId, commentId: data.commentId });
  return { deleted: true };
});

/** An invited member answers yes, no or maybe. */
export const respondFamilyEvent = familyCall(async (uid, data) => {
  await respondEvent({ db, uid, eventId: data.eventId, response: data.response });
  return { saved: true };
});

/** A member authorizes (sends busy times) or withdraws (`blocks: null`). Only start and end are stored. */
export const setFamilyAvailability = familyCall((uid, data) => setAvailability({ db, uid, blocks: data.blocks }));

/**
 * Free times for the chosen people. The calculation is exact and needs no AI; a written preference
 * uses one analysis to put the free times in order. If the AI fails, the times come unordered.
 */
export const findFamilyTime = onCall({ secrets: [geminiApiKey], maxInstances: 10 }, async request => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Authentication required.');
  const data = (request.data ?? {}) as Record<string, unknown>;
  const now = Date.now();
  let found: Awaited<ReturnType<typeof findTime>>;
  try {
    found = await findTime({ db, uid, input: parseSearch(data, now), billingEnforced: billingEnforced(), now });
  } catch (error) {
    return asHttps(error);
  }
  const preference = typeof data.preference === 'string' ? data.preference.trim().slice(0, MAX_PREFERENCE_CHARS) : '';
  if (!preference || found.slots.length < 2) return { ...found, ranked: false };
  try {
    const result = await analyzeWithQuota(uid, data.fid, { kind: 'text', text: preference }, 'findtime',
      (client, model) => rankSlotsWithGemini(client, model, found.slots, preference, validZone(data.timezone), parseLang(data.lang)));
    return { ...found, slots: result.slots, ranked: true };
  } catch (error) {
    logger.warn('findFamilyTime: preference not applied', error);
    return { ...found, ranked: false, reason: error instanceof HttpsError ? (error.details as { reason?: string } | undefined)?.reason ?? 'ai-unavailable' : 'ai-unavailable' };
  }
});

// E-mail reminders (see emailAlerts.ts). The account that sends them is kept in two secrets.
const smtpUser = defineSecret('SMTP_USER');
const smtpPassword = defineSecret('SMTP_PASSWORD');
const smtpHost = defineString('SMTP_HOST', { default: 'smtp.gmail.com' });

export const setEmailAlerts = onCall({ maxInstances: 10 }, async request => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Authentication required.');
  try {
    const data = (request.data ?? {}) as { items?: unknown; lang?: unknown };
    return await setEmailReminders({ db, uid, items: data.items, lang: data.lang, now: Date.now() });
  } catch (error) {
    if (error instanceof EmailAlertError) throw new HttpsError('invalid-argument', error.message);
    throw error;
  }
});

export const sendEmailAlerts = onSchedule({ schedule: 'every 5 minutes', secrets: [smtpUser, smtpPassword], maxInstances: 1 }, async () => {
  const user = smtpUser.value().trim();
  const transport = createTransport({ host: smtpHost.value(), port: 465, secure: true, auth: { user, pass: smtpPassword.value().trim() } });
  const sent = await sendDueEmails({
    db,
    now: Date.now(),
    emailOf: async uid => {
      const account = await getAuth().getUser(uid).catch(() => null);
      return account?.emailVerified && account.email ? account.email : null;
    },
    send: async (to, subject, text) => {
      await transport.sendMail({ from: { name: 'LifeSnap', address: user }, to, subject, text });
    }
  });
  if (sent) logger.info(`sendEmailAlerts: ${sent} sent`);
});

// Usage measurement, with the person's consent (see usage.ts).
export const reportUsage = onCall({ maxInstances: 10 }, async request => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Authentication required.');
  try {
    await saveUsage({ db, uid, data: request.data });
  } catch (error) {
    if (error instanceof UsageError) throw new HttpsError('invalid-argument', error.message);
    throw error;
  }
  return { saved: true };
});

export const dailyUsageSummary = onSchedule({ schedule: 'every day 06:00', timeZone: 'America/Sao_Paulo', maxInstances: 1 }, async () => {
  await summarizeUsage(db, Date.now(), quotaDay(Date.now()));
});

// Viewers from outside the family (see viewers.ts).
export const setExternalViewConsent = familyCall((uid, data) => setExternalConsent({ db, uid, enabled: data.enabled }));

/** Returns the code once: the server keeps only its hash. */
export const createViewerCode = familyCall((uid, data) => createViewerInvite({
  db, uid, members: data.members, level: data.level, period: data.period, day: quotaDay(Date.now()), billingEnforced: billingEnforced()
}), true);

export const acceptViewerCode = familyCall((uid, data, displayName) =>
  acceptViewerInvite({ db, uid, displayName, code: data.code, day: quotaDay(Date.now()) }), true);

export const getViewers = familyCall(uid => listViewers({ db, uid, billingEnforced: billingEnforced() }));

export const updateViewer = familyCall((uid, data) =>
  changeViewer({ db, uid, viewerId: data.viewerId, period: data.period, end: data.end, billingEnforced: billingEnforced() }));

export const getViewing = familyCall(uid => listViewing({ db, uid, billingEnforced: billingEnforced() }));

export const getViewedAgenda = familyCall((uid, data) => readViewing({ db, uid, viewingId: data.viewingId, billingEnforced: billingEnforced() }));

export const stopViewing = familyCall(async (uid, data) => {
  if (typeof data.viewingId !== 'string') throw new HttpsError('invalid-argument', 'Invalid id.');
  await leaveViewing({ db, uid, viewingId: data.viewingId });
  return { stopped: true };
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
      location: d.get('location') ?? null,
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

