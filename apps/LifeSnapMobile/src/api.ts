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

export const api = {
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
