import type { FreeTimeResult } from '@lifesnap/shared';
import { httpsCallable } from 'firebase/functions';
import { getFirebaseFunctions, ensureSignedIn } from './firebase';
import type { Category, ConfirmedEventV1, ExtractionV1, RecordLocation } from '@lifesnap/shared';
import { readFamilyState } from './family/familyStore';
import { ensureAiUser } from './auth/session';
import { deviceHash } from './share/incoming';
import type { FamilyRole } from './family/roles';
import { lang } from './i18n';

export interface DemoDocument {
  id: string;
  status: 'uploading' | 'extracting' | 'pending' | 'confirmed' | 'deleting' | string;
  cleanupStatus: string | null;
  createdAt: unknown;
}

export interface DemoMember {
  uid: string;
  role: FamilyRole;
  displayName: string | null;
  /** When this member last sent their busy times; null or absent = has not authorized it. */
  availabilityAt?: number | null;
  /** This member accepts being seen by viewers from outside the family. */
  externalOk?: boolean;
}

export interface FamilyInvite {
  id: string;
  role: FamilyRole;
  expiresAt: number;
}

export interface FamilyInfo {
  fid: string;
  role: FamilyRole;
  /** People the owner's plan covers; 0 when the plan is not active. */
  maxMembers: number;
  /** Members use the AI allowance of the owner's plan. */
  sharedAi: boolean;
  members: DemoMember[];
  /** Invites not used yet, only for the owner and administrators. Never with the code. */
  invites: FamilyInvite[];
}

/** What is sent to the family about one record. */
export interface FamilyEventInput {
  title: string;
  category: Category | null;
  dueDate: string;
  dueTime: string | null;
  timezone: string;
  amountMinor: number | null;
  currency: string | null;
  assigneeUid: string | null;
  assigneeHint: string | null;
  action: string | null;
  location: RecordLocation | null;
  done: boolean;
  endDate?: string | null;
  endTime?: string | null;
  startZone?: string | null;
  endZone?: string | null;
  repeat?: string | null;
  exdates?: string[] | null;
  doneDates?: string[] | null;
  participants?: string[] | null;
}

export type ParticipantResponse = 'yes' | 'no' | 'maybe';

export type ViewLevel = 'details' | 'busy';
/** Both null = for an undetermined time. */
export interface ViewPeriod { from: number | null; to: number | null }
/** An access given to someone outside the family, as who manages sees it. */
export interface Viewer extends ViewPeriod {
  id: string;
  status: 'pending' | 'active';
  name: string | null;
  members: string[];
  level: ViewLevel;
  inviteExpiresAt: number;
}
/** An agenda this person was invited to follow. */
export interface Viewing extends ViewPeriod {
  id: string;
  familyOf: string | null;
  level: ViewLevel;
}
export interface ViewedAgenda extends ViewPeriod {
  familyOf: string | null;
  level: ViewLevel;
  members: Array<{ name: string | null; authorized: boolean }>;
  items: Array<{ who: number[]; from: number; to: number; date?: string; endDate?: string; allDay?: boolean; title?: string; location?: string }>;
}

export interface FindTimeRequest {
  /** The other members chosen; who searches always takes part. */
  people: string[];
  windows: Array<{ from: number; to: number }>;
  minutes: number;
  mine: Array<{ from: number; to: number }>;
  extra: Record<string, Array<{ from: number; to: number }>>;
  preference?: string;
  timezone?: string;
}

export interface FamilyComment {
  id: string;
  uid: string;
  text: string;
  at: number;
}

export interface FamilyChange {
  uid: string;
  action: 'shared' | 'edited' | 'rescheduled' | 'done' | 'undone';
  at: number;
}

export interface FamilyEvent extends FamilyEventInput {
  id: string;
  recordId: string;
  sharedBy: string;
  /** Goes up at each change. */
  rev: number;
  updatedAt: number;
  comments?: FamilyComment[];
  /** Oldest first. */
  history?: FamilyChange[];
  /** Answers of the invited members, by uid. */
  responses?: Record<string, ParticipantResponse>;
}

// Family id used by the mobile demo client. The emulator seed script creates
// this family with the signed-in anonymous user as owner (see scripts/seed.mjs).
export const DEMO_FAMILY_ID = 'demo-family';

async function call<T>(name: string, data: Record<string, unknown>): Promise<T> {
  await ensureSignedIn();
  const fn = httpsCallable<Record<string, unknown>, T>(getFirebaseFunctions(), name);
  const result = await fn(data);
  return result.data;
}

/** One record captured on the phone. Only this payload is sent to the server, for AI analysis. */
export type RecordForAnalysis =
  | { kind: 'photo' | 'audio' | 'document'; mimeType: string; dataBase64: string }
  | { kind: 'text'; text: string }
  | {
      kind: 'manual';
      fields: Partial<Record<'title' | 'category' | 'dueDate' | 'amount' | 'person' | 'action' | 'notes', string>>;
    };

/** A draft (typed or dictated) of a note about a scheduled item, sent for the AI to write it clearly. */
export type NoteDraft = ({ kind: 'text'; text: string } | { kind: 'audio'; mimeType: string; dataBase64: string }) & {
  event: { title: string; dueDate: string; dueTime: string | null };
};

export interface SubscriptionStatus {
  required: boolean;
  active: boolean;
  productId: string | null;
  /** basic | pleno | gold | familia | reviewer, when a plan is active. */
  plan?: string | null;
  monthlyQuota?: number;
  usedThisMonth?: number;
  maxMembers?: number;
  /** Pay-as-you-go analyses left. */
  credits?: number;
  /** Free readings of the month for who has no plan, counted for this phone. */
  freeLimit?: number;
  freeUsed?: number;
  expiryTimeMillis: number | null;
  state: string | null;
}

export { isSubscriptionRequired } from './serverErrors';

/** Tells the server which family the person is in, so members use the allowance of the Família plan. */
async function withFamily(data: object): Promise<Record<string, unknown>> {
  const fid = (await readFamilyState())?.info?.fid;
  return fid ? { ...data, fid } : { ...data };
}

/** The language the AI and the e-mails answer in. Portuguese is what the server assumes. */
const withLang = (data: object): Record<string, unknown> => (lang === 'pt' ? { ...data } : { ...data, lang });

/** The phone, for the free readings of who has no plan. */
async function withDevice(data: object): Promise<Record<string, unknown>> {
  const device = await deviceHash();
  return device ? { ...data, device } : { ...data };
}

/** A call that reads with the AI: it works without a Google account. */
async function aiCall<T>(name: string, data: object): Promise<T> {
  await ensureAiUser();
  return call<T>(name, await withDevice(await withFamily(withLang(data))));
}

export const api = {
  // Server-side AI for every kind of record. The result comes back to the phone, which stores it locally.
  analyzeRecord: (record: RecordForAnalysis) => aiCall<{ kind: string; extraction: ExtractionV1 }>('analyzeRecord', record),
  // Suggests the text of a note. `note` is null when the AI understood nothing. Nothing is stored on the server.
  organizeNote: (draft: NoteDraft) => aiCall<{ note: string | null }>('organizeNote', draft),
  getSubscriptionStatus: async () => call<SubscriptionStatus>('getSubscriptionStatus', await withDevice({})),
  // Send the Google Play purchase token after buying (or when restoring purchases).
  verifyPlaySubscription: (purchaseToken: string) =>
    call<Omit<SubscriptionStatus, 'required'>>('verifyPlaySubscription', { purchaseToken }),
  // Access code for Google Play reviewers (given in Play Console); the server checks it.
  // Send the Google Play token of a pay-as-you-go pack; the server adds the credits once.
  verifyPlayCredits: (productId: string, purchaseToken: string) =>
    call<{ granted: number; balance: number }>('verifyPlayCredits', { productId, purchaseToken }),
  // The same for a purchase made in the Aptoide edition: a 30-day plan or a pack.
  verifyAptoidePurchase: (productId: string, purchaseToken: string) =>
    call<{ kind: 'pass' | 'credits'; granted: boolean }>('verifyAptoidePurchase', { productId, purchaseToken }),
  redeemReviewerAccess: (code: string) =>
    call<Omit<SubscriptionStatus, 'required'>>('redeemReviewerAccess', { code }),
  // Erases the account and its data on the server. Records on the phone are not touched.
  reportUsage: (data: object) => call<{ saved: boolean }>('reportUsage', { ...data }),
  deleteMyAccount: () => call<{ deleted: boolean }>('deleteMyAccount', { confirm: true }),
  // The caller's family, its members and shared items (null when the person is in none).
  getMyFamily: () =>
    call<{ family: FamilyInfo | null; canCreate: boolean; events: FamilyEvent[]; eventsSince: string | null }>('getMyFamily', {}),
  // The first invite also creates the family. The code comes only in this answer.
  createFamilyInvite: (role: FamilyRole) =>
    call<{ inviteId: string; code: string; expiresAt: number; role: FamilyRole }>('createFamilyInvite', { role }),
  setFamilyMemberRole: (uid: string, role: FamilyRole) => call<{ role: FamilyRole }>('setFamilyMemberRole', { uid, role }),
  revokeFamilyInvite: (inviteId: string) => call<{ revoked: boolean }>('revokeFamilyInvite', { inviteId }),
  acceptFamilyInvite: (code: string) => call<{ fid: string }>('acceptFamilyInvite', { code }),
  removeFamilyMember: (uid: string) => call<{ removed: boolean }>('removeFamilyMember', { uid }),
  // For the owner, this ends the family for everybody.
  leaveFamily: () => call<{ left: boolean }>('leaveFamily', { confirm: true }),
  saveFamilyEvent: (recordId: string, event: FamilyEventInput) =>
    // Empty end and zones are sent as null: the server keeps what it has when they are missing (old apps).
    call<{ eventId: string; rev: number }>('saveFamilyEvent', {
      recordId,
      event: { endDate: null, endTime: null, startZone: null, endZone: null, repeat: null, exdates: null, doneDates: null, participants: null, ...event },
    }),
  updateFamilyEvent: (eventId: string, changes: Partial<FamilyEventInput>) =>
    call<{ rev: number }>('updateFamilyEvent', { eventId, changes }),
  deleteFamilyEvent: (eventId: string) => call<{ deleted: boolean }>('deleteFamilyEvent', { eventId }),
  respondFamilyEvent: (eventId: string, response: ParticipantResponse) =>
    call<{ saved: boolean }>('respondFamilyEvent', { eventId, response }),
  // Authorizes (or, with null, withdraws) showing the family when this person is busy. Only start and end.
  /** Replaces the e-mail reminders still to come (see reminders/emailAlerts.ts). */
  setEmailAlerts: (items: Array<{ at: number; title: string; body: string }>) => call<{ count: number }>('setEmailAlerts', withLang({ items })),
  setFamilyAvailability: (blocks: Array<{ from: number; to: number }> | null) =>
    call<{ enabled: boolean }>('setFamilyAvailability', { blocks }),
  // Free times for the chosen people; a written preference has the AI put them in order.
  findFamilyTime: async (request: FindTimeRequest) =>
    call<FreeTimeResult & { updatedAt: Record<string, number | null>; ranked: boolean; reason?: string; slots: Array<{ from: number; to: number; why?: string }> }>('findFamilyTime', await withFamily(withLang(request))),
  // Viewers from outside the family: who manages invites and ends; each member authorizes only themselves.
  setExternalViewConsent: (enabled: boolean) => call<{ enabled: boolean }>('setExternalViewConsent', { enabled }),
  createViewerCode: (members: string[], level: ViewLevel, period: ViewPeriod) =>
    call<{ viewerId: string; code: string; expiresAt: number }>('createViewerCode', { members, level, period }),
  getViewers: () => call<{ viewers: Viewer[] }>('getViewers', {}),
  updateViewer: (viewerId: string, change: { period?: ViewPeriod; end?: boolean }) =>
    call<{ saved: boolean }>('updateViewer', { viewerId, ...change }),
  acceptViewerCode: (code: string) => call<{ viewingId: string }>('acceptViewerCode', { code }),
  getViewing: () => call<{ viewing: Viewing[] }>('getViewing', {}),
  getViewedAgenda: (viewingId: string) => call<ViewedAgenda>('getViewedAgenda', { viewingId }),
  stopViewing: (viewingId: string) => call<{ stopped: boolean }>('stopViewing', { viewingId }),
  addFamilyComment: (eventId: string, text: string) => call<{ commentId: string }>('addFamilyComment', { eventId, text }),
  deleteFamilyComment: (eventId: string, commentId: string) =>
    call<{ deleted: boolean }>('deleteFamilyComment', { eventId, commentId }),
  // With `text`, Gemini reads the typed document; without it, the backend reads the uploaded
  // file at families/{fid}/documents/{did}/original (or returns empty fields to fill by hand).
  extractDemo: (did: string, text?: string) =>
    call<{ did: string; status: string; generation: number; extraction: ExtractionV1 }>(
      'extractDemo',
      text ? { fid: DEMO_FAMILY_ID, did, text } : { fid: DEMO_FAMILY_ID, did }
    ),
  confirmDemo: (did: string, reviewedUncertainFields: string[], assigneeUid: string) =>
    call<ConfirmedEventV1 & { generation?: number }>('confirmDemo', {
      fid: DEMO_FAMILY_ID,
      did,
      reviewedUncertainFields,
      assigneeUid,
    }),
  deleteDemo: (did: string) =>
    call<{ did: string; status: string; cleanupStatus: string; generation: number }>(
      'deleteDemo',
      { fid: DEMO_FAMILY_ID, did }
    ),
  listDocuments: () =>
    call<{ documents: DemoDocument[] }>('listDemoDocuments', { fid: DEMO_FAMILY_ID }),
};

export type { Category, ExtractionV1 };
