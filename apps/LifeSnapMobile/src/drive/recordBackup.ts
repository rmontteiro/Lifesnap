/**
 * Backup of the confirmed records (stored on the phone) to the person's own
 * Google Drive, in Lifesnap_db/<ano>/<mês>/registro_<id>.json.
 *
 * - Only new or changed records are uploaded.
 * - A record deleted on the phone is also deleted from the backup.
 * - Restore brings back records that are in Drive but not on the phone
 *   (new phone, reinstall). It never overwrites what is on the phone.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { listLocalRecords, mergeLocalRecords, type LocalRecord } from '../records/localRecords';

export const RECORD_KEY_PREFIX = 'registro_';
const UPLOADED_KEY = 'lifesnap.backup.uploaded.v1'; // { [recordId]: fingerprint }
const LAST_BACKUP_KEY = 'lifesnap.backup.lastAt';

/** The part of driveStore that the backup uses (injected in tests). */
export interface BackupStore {
  put(key: string, value: unknown, when?: Date): Promise<unknown>;
  get<T>(key: string): Promise<{ value: T } | null>;
  remove(key: string): Promise<boolean>;
  keys(prefix?: string): Promise<Array<{ key: string }>>;
  reindex(): Promise<number>;
}

export interface BackupResult {
  uploaded: number;
  removed: number;
  unchanged: number;
  failed: number;
  /** Why the first failure happened, to show to the person. */
  error?: string;
}

export function recordKey(id: string): string {
  return `${RECORD_KEY_PREFIX}${id.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
}

/** Cheap fingerprint to tell whether a record changed since the last upload. */
export function fingerprint(record: LocalRecord): string {
  const json = JSON.stringify(record);
  let h = 5381;
  for (let i = 0; i < json.length; i++) h = ((h << 5) + h + json.charCodeAt(i)) | 0;
  return `${json.length}:${(h >>> 0).toString(36)}`;
}

async function loadUploaded(): Promise<Record<string, string>> {
  try {
    const raw = await AsyncStorage.getItem(UPLOADED_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export async function lastBackupAt(): Promise<Date | null> {
  const raw = await AsyncStorage.getItem(LAST_BACKUP_KEY);
  return raw ? new Date(raw) : null;
}

/** Forgets which records were uploaded. The files in Drive stay as they are. */
export async function clearBackupState(): Promise<void> {
  await AsyncStorage.multiRemove([UPLOADED_KEY, LAST_BACKUP_KEY]);
}

/** Sends new and changed records to Drive and removes the ones deleted on the phone. */
export async function backupRecords(store: BackupStore, now: Date = new Date()): Promise<BackupResult> {
  const records = await listLocalRecords();
  const uploaded = await loadUploaded();
  const result: BackupResult = { uploaded: 0, removed: 0, unchanged: 0, failed: 0 };
  const localIds = new Set(records.map(r => r.id));

  for (const record of records) {
    const fp = fingerprint(record);
    if (uploaded[record.id] === fp) {
      result.unchanged++;
      continue;
    }
    try {
      const when = record.confirmedAt ? new Date(record.confirmedAt) : now;
      await store.put(recordKey(record.id), record, Number.isNaN(when.getTime()) ? now : when);
      uploaded[record.id] = fp;
      result.uploaded++;
    } catch (e) {
      result.failed++;
      result.error ??= e instanceof Error ? e.message : undefined;
    }
  }

  for (const id of Object.keys(uploaded)) {
    if (localIds.has(id)) continue;
    try {
      await store.remove(recordKey(id));
      delete uploaded[id];
      result.removed++;
    } catch (e) {
      result.failed++;
      result.error ??= e instanceof Error ? e.message : undefined;
    }
  }

  await AsyncStorage.setItem(UPLOADED_KEY, JSON.stringify(uploaded));
  if (result.failed === 0) await AsyncStorage.setItem(LAST_BACKUP_KEY, now.toISOString());
  return result;
}

/** Brings back from Drive the records that are not on this phone. Returns how many were added. */
export async function restoreRecords(store: BackupStore): Promise<number> {
  await store.reindex();
  const entries = await store.keys(RECORD_KEY_PREFIX);
  const found: LocalRecord[] = [];
  for (const entry of entries) {
    const doc = await store.get<LocalRecord>(entry.key);
    if (doc?.value && typeof doc.value.id === 'string') found.push(doc.value);
  }
  const added = await mergeLocalRecords(found);
  // Restored records are already in Drive: mark them so they are not uploaded again.
  const uploaded = await loadUploaded();
  for (const r of found) uploaded[r.id] = fingerprint(r);
  await AsyncStorage.setItem(UPLOADED_KEY, JSON.stringify(uploaded));
  return added;
}
