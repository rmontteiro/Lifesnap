/**
 * Local index for the LifeSnap Drive-backed document store.
 *
 * Maps each logical key to the Google Drive file id + path where the document
 * lives, so lookups never need a Drive listing round-trip. Stored in
 * AsyncStorage (a few hundred small entries at most); it can always be rebuilt
 * from Drive with driveStore.reindex().
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'lifesnap.drive.index.v1';

export interface DriveIndexEntry {
  key: string;
  fileId: string;
  drivePath: string;
  sizeBytes?: number;
  updatedAt: number; // epoch ms
}

type IndexMap = Record<string, DriveIndexEntry>;

async function load(): Promise<IndexMap> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

async function save(map: IndexMap): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify(map));
}

/** Insert or replace the mapping key -> drive file. */
export async function upsertEntry(entry: DriveIndexEntry): Promise<void> {
  const map = await load();
  map[entry.key] = { ...entry };
  await save(map);
}

export async function findEntryByKey(key: string): Promise<DriveIndexEntry | null> {
  return (await load())[key] ?? null;
}

/** Entries newest first, optionally only keys starting with `prefix`. */
export async function listEntries(prefix?: string): Promise<DriveIndexEntry[]> {
  return Object.values(await load())
    .filter((e) => !prefix || e.key.startsWith(prefix))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function deleteEntry(key: string): Promise<void> {
  const map = await load();
  if (!(key in map)) return;
  delete map[key];
  await save(map);
}

export async function countEntries(): Promise<number> {
  return Object.keys(await load()).length;
}
