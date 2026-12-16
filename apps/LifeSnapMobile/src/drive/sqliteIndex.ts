/**
 * SQLite index for the LifeSnap Drive-backed document store.
 *
 * The app keeps a tiny local database that maps each logical key to the
 * Google Drive file id + path where the document payload lives, so lookups
 * never require a Drive listing round-trip.
 */

import SQLite, { type SQLiteDatabase } from 'react-native-sqlite-storage';

const DB_NAME = 'lifesnap_drive_index.db';

export interface DriveIndexEntry {
  key: string;
  fileId: string;
  drivePath: string;
  sizeBytes?: number;
  updatedAt: number; // epoch ms
}

let dbPromise: Promise<SQLiteDatabase> | null = null;

SQLite.enablePromise(true);

export function getDb(): Promise<SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = SQLite.openDatabase({
      name: DB_NAME,
      location: 'default',
      createFromLocation: 1,
    }).then(async (db) => {
      await db.executeSql(
        `CREATE TABLE IF NOT EXISTS drive_index (
           key         TEXT PRIMARY KEY NOT NULL,
           file_id     TEXT NOT NULL,
           drive_path  TEXT NOT NULL,
           size_bytes  INTEGER,
           updated_at  INTEGER NOT NULL
         );`,
      );
      await db.executeSql(
        'CREATE INDEX IF NOT EXISTS idx_drive_path ON drive_index (drive_path);',
      );
      return db;
    });
  }
  return dbPromise;
}

/** Insert or replace the mapping key -> drive file. */
export async function upsertEntry(entry: DriveIndexEntry): Promise<void> {
  const db = await getDb();
  await db.executeSql(
    `INSERT INTO drive_index (key, file_id, drive_path, size_bytes, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET
       file_id = excluded.file_id,
       drive_path = excluded.drive_path,
       size_bytes = excluded.size_bytes,
       updated_at = excluded.updated_at;`,
    [entry.key, entry.fileId, entry.drivePath, entry.sizeBytes ?? null, entry.updatedAt],
  );
}

export async function findEntryByKey(key: string): Promise<DriveIndexEntry | null> {
  const db = await getDb();
  const [rs] = await db.executeSql('SELECT * FROM drive_index WHERE key = ? LIMIT 1;', [key]);
  if (rs.rows.length === 0) return null;
  return rowToEntry(rs.rows.item(0));
}

export async function listEntries(prefix?: string): Promise<DriveIndexEntry[]> {
  const db = await getDb();
  const [rs] = prefix
    ? await db.executeSql(
        'SELECT * FROM drive_index WHERE key LIKE ? ORDER BY updated_at DESC;',
        [`${prefix}%`],
      )
    : await db.executeSql('SELECT * FROM drive_index ORDER BY updated_at DESC;');
  const out: DriveIndexEntry[] = [];
  for (let i = 0; i < rs.rows.length; i++) out.push(rowToEntry(rs.rows.item(i)));
  return out;
}

export async function deleteEntry(key: string): Promise<void> {
  const db = await getDb();
  await db.executeSql('DELETE FROM drive_index WHERE key = ?;', [key]);
}

export async function countEntries(): Promise<number> {
  const db = await getDb();
  const [rs] = await db.executeSql('SELECT COUNT(*) AS n FROM drive_index;');
  return rs.rows.length > 0 ? Number(rs.rows.item(0).n) : 0;
}

function rowToEntry(row: any): DriveIndexEntry {
  return {
    key: row.key,
    fileId: row.file_id,
    drivePath: row.drive_path,
    sizeBytes: row.size_bytes == null ? undefined : Number(row.size_bytes),
    updatedAt: Number(row.updated_at),
  };
}
