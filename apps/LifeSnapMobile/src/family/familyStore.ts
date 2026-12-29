import AsyncStorage from '@react-native-async-storage/async-storage';
import type { DemoMember, FamilyChange, FamilyComment, FamilyEventInput, FamilyInfo } from '../api';
import { listLocalRecords, type LocalRecord } from '../records/localRecords';

/**
 * The family as last seen from the server, kept on the phone so the agenda works offline.
 * familySync.ts is the only one that writes it.
 */

const KEY = 'lifesnap.family.v1';

/** What the server had of one of my shared records after the last sync. */
export interface PushedRecord {
  hash: string;
  rev: number;
  dueDate: string;
}

export interface FamilyState {
  uid: string;
  info: FamilyInfo | null;
  /** The plan of this account lets it invite people. */
  canCreate: boolean;
  /** Items the others shared, in the shape of a record. */
  records: LocalRecord[];
  /** By record id. */
  pushed: Record<string, PushedRecord>;
  /** Comments and last changes, by id of the shared item. */
  activity?: Record<string, { comments: FamilyComment[]; history: FamilyChange[] }>;
}

export async function readFamilyState(): Promise<FamilyState | null> {
  try {
    const parsed = JSON.parse((await AsyncStorage.getItem(KEY)) ?? 'null');
    return parsed && typeof parsed.uid === 'string' ? parsed : null;
  } catch {
    return null;
  }
}

export const writeFamilyState = (state: FamilyState): Promise<void> => AsyncStorage.setItem(KEY, JSON.stringify(state));
export const clearFamilyState = (): Promise<void> => AsyncStorage.removeItem(KEY);

export async function familyMembers(): Promise<DemoMember[]> {
  return (await readFamilyState())?.info?.members ?? [];
}

/** My records plus what the family shared with me: what the agenda, the summary, the widget and the reminders show. */
export async function listAllRecords(): Promise<LocalRecord[]> {
  const [mine, state] = await Promise.all([listLocalRecords(), readFamilyState()]);
  return [...mine, ...(state?.records ?? [])];
}

export async function getAnyRecord(id: string): Promise<LocalRecord | null> {
  return (await listAllRecords()).find(r => r.id === id) ?? null;
}

/** True when this record of mine is shared with the family I am in now. */
export function isShared(record: LocalRecord, state: Pick<FamilyState, 'uid' | 'info'> | null): boolean {
  return !!state?.info && record.family?.fid === state.info.fid && record.family.uid === state.uid;
}

/** Only these fields leave the phone: notes, "Informações complementares" and reminders do not. */
export function eventFromRecord(r: LocalRecord): FamilyEventInput {
  return {
    title: r.title,
    category: r.category ?? null,
    dueDate: r.dueDate,
    dueTime: r.dueTime ?? null,
    timezone: r.timezone ?? 'America/Sao_Paulo',
    amountMinor: r.amountMinor ?? null,
    currency: r.currency ?? null,
    assigneeUid: r.assigneeUid ?? null,
    assigneeHint: r.assigneeHint ?? null,
    action: r.action ?? null,
    location: r.location ?? null,
    done: !!r.done,
    // Only when set, so records from before these fields do not look changed.
    ...(r.endDate ? { endDate: r.endDate } : {}),
    ...(r.endTime ? { endTime: r.endTime } : {}),
    ...(r.startZone ? { startZone: r.startZone } : {}),
    ...(r.endZone ? { endZone: r.endZone } : {}),
    ...(r.repeat ? { repeat: r.repeat } : {}),
    ...(r.exdates?.length ? { exdates: r.exdates } : {}),
    ...(r.doneDates?.length ? { doneDates: r.doneDates } : {}),
  };
}

const listeners = new Set<() => void>();

/** Called after each sync. Returns a function that unregisters it. */
export function onFamilyChanged(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export const notifyFamilyChanged = (): void => listeners.forEach(fn => fn());
