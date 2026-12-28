import { httpsCallable } from 'firebase/functions';
import { getFirebaseFunctions, ensureSignedIn } from './firebase';
import type { Category, ConfirmedEventV1, ExtractionV1 } from '@lifesnap/shared';

export interface DemoDocument {
  id: string;
  status: 'uploading' | 'extracting' | 'pending' | 'confirmed' | 'deleting' | string;
  cleanupStatus: string | null;
  createdAt: unknown;
}

export interface DemoMember {
  uid: string;
  role: 'owner' | 'member';
  displayName: string | null;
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
  expiryTimeMillis: number | null;
  state: string | null;
}

export { isSubscriptionRequired } from './serverErrors';

export const api = {
  // Server-side AI for every kind of record. The result comes back to the phone, which stores it locally.
  analyzeRecord: (record: RecordForAnalysis) =>
    call<{ kind: string; extraction: ExtractionV1 }>('analyzeRecord', record as unknown as Record<string, unknown>),
  // Suggests the text of a note. `note` is null when the AI understood nothing. Nothing is stored on the server.
  organizeNote: (draft: NoteDraft) =>
    call<{ note: string | null }>('organizeNote', draft as unknown as Record<string, unknown>),
  getSubscriptionStatus: () => call<SubscriptionStatus>('getSubscriptionStatus', {}),
  // Send the Google Play purchase token after buying (or when restoring purchases).
  verifyPlaySubscription: (purchaseToken: string) =>
    call<Omit<SubscriptionStatus, 'required'>>('verifyPlaySubscription', { purchaseToken }),
  // Access code for Google Play reviewers (given in Play Console); the server checks it.
  // Send the Google Play token of a pay-as-you-go pack; the server adds the credits once.
  verifyPlayCredits: (productId: string, purchaseToken: string) =>
    call<{ granted: number; balance: number }>('verifyPlayCredits', { productId, purchaseToken }),
  redeemReviewerAccess: (code: string) =>
    call<Omit<SubscriptionStatus, 'required'>>('redeemReviewerAccess', { code }),
  // Erases the account and its data on the server. Records on the phone are not touched.
  deleteMyAccount: () => call<{ deleted: boolean }>('deleteMyAccount', { confirm: true }),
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
  listMembers: () =>
    call<{ members: DemoMember[] }>('listDemoMembers', { fid: DEMO_FAMILY_ID }),
};

export type { Category, ExtractionV1 };
