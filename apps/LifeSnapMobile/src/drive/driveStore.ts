/**
 * DriveDocumentStore — key/value document repository backed by Google Drive.
 *
 * On connect() the store creates (if missing) the folder tree:
 *   Lifesnap_db/            <- root, created in My Drive
 *     └── <YYYY>/           <- one folder per year
 *         └── <MM>/         <- one folder per month
 *             └── <key>.json
 *
 * Every document is uploaded as a standalone JSON file and its location is
 * indexed locally in SQLite (see sqliteIndex.ts), so reads resolve the Drive
 * file id from the local DB instead of scanning Drive.
 */

import { Linking } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  beginAuthorization,
  completeAuthorization,
  getAccessToken,
  loadTokens,
  clearTokens,
  subscribeToRedirects,
  type DriveTokens,
} from './googleAuth';
import {
  DRIVE_ROOT_FOLDER,
  LIFESNAP_DOC_MIME,
  drivePath,
  yearMonthOf,
  type YearMonth,
} from './pathUtils';
import {
  upsertEntry,
  findEntryByKey,
  deleteEntry,
  listEntries,
  type DriveIndexEntry,
} from './sqliteIndex';

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';

const FOLDER_MIME = 'application/vnd.google-apps.folder';
const ROOT_ID_KEY = 'lifesnap.drive.rootFolderId';
const FOLDER_ID_PREFIX = 'lifesnap.drive.folderId.'; // + "2026" or "2026/03"

export interface StoredDocument<T = unknown> {
  key: string;
  value: T;
  fileId: string;
  drivePath: string;
  updatedAt: number;
}

interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  parents?: string[];
  size?: string;
}

// ---------------------------------------------------------------------------
// Low-level Drive helpers
// ---------------------------------------------------------------------------

async function driveFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const token = await getAccessToken();
  const resp = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.headers ?? {}),
    },
  });
  if (resp.status === 401) {
    await clearTokens();
    throw new Error('Google session expired — reconnect your account');
  }
  return resp;
}

async function searchFile(q: string): Promise<DriveFile | null> {
  const url = `${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id,name,mimeType)&pageSize=1`;
  const resp = await driveFetch(url);
  if (!resp.ok) throw new Error(`Drive search failed (${resp.status})`);
  const json = (await resp.json()) as { files?: DriveFile[] };
  return json.files && json.files.length > 0 ? json.files[0] : null;
}

async function createFolder(name: string, parentId: string): Promise<DriveFile> {
  const resp = await driveFetch(`${DRIVE_API}/files`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name,
      mimeType: FOLDER_MIME,
      parents: [parentId],
    }),
  });
  if (!resp.ok) throw new Error(`Drive folder create failed (${resp.status})`);
  return (await resp.json()) as DriveFile;
}

async function ensureFolderCached(name: string, parentRef: string | null): Promise<string> {
  // parentRef: null => root of My Drive; otherwise a cache key suffix whose
  // resolved folder id is used as parent.
  const cacheKey = `${FOLDER_ID_PREFIX}${parentRef ?? 'root'}/${name}`;
  const cached = await AsyncStorage.getItem(cacheKey);
  if (cached) {
    // Validate the cached folder still exists (user may have deleted it).
    const exists = await driveFetch(`${DRIVE_API}/files/${cached}?fields=id`, {}).then(
      (r) => r.ok,
      () => false,
    );
    if (exists) return cached;
    await AsyncStorage.removeItem(cacheKey);
  }

  const parentQ = parentRef
    ? `'${parentRef}' in parents`
    : `'me' in owners`;
  const query =
    parentRef == null
      ? `mimeType='${FOLDER_MIME}' and name='${name}' and trashed=false`
      : `mimeType='${FOLDER_MIME}' and name='${name}' and ${parentQ} and trashed=false`;
  void query; // (kept for readability; we use the explicit q below)

  let found: DriveFile | null;
  if (parentRef == null) {
    found = await searchFile(
      `mimeType='${FOLDER_MIME}' and name='${name}' and trashed=false`,
    );
  } else {
    found = await searchFile(
      `mimeType='${FOLDER_MIME}' and name='${name}' and '${parentRef}' in parents and trashed=false`,
    );
  }

  const folder = found ?? (await createFolder(name, parentRef ?? 'root'));
  await AsyncStorage.setItem(cacheKey, folder.id);
  return folder.id;
}

/** Ensure Lifesnap_db/<year>/<month> exists; returns the month folder id. */
export async function ensureMonthFolder(ym: YearMonth = yearMonthOf()): Promise<string> {
  const rootId = await ensureRootFolder();
  const yearId = await ensureFolderCached(String(ym.year), rootId);
  return ensureFolderCached(String(ym.month).padStart(2, '0'), yearId);
}

async function ensureRootFolder(): Promise<string> {
  const cached = await AsyncStorage.getItem(ROOT_ID_KEY);
  if (cached) {
    const ok = await driveFetch(`${DRIVE_API}/files/${cached}?fields=id`, {}).then(
      (r) => r.ok,
      () => false,
    );
    if (ok) return cached;
    await AsyncStorage.removeItem(ROOT_ID_KEY);
  }
  const found = await searchFile(
    `mimeType='${FOLDER_MIME}' and name='${DRIVE_ROOT_FOLDER}' and trashed=false`,
  );
  const folder = found ?? (await createFolder(DRIVE_ROOT_FOLDER, 'root'));
  await AsyncStorage.setItem(ROOT_ID_KEY, folder.id);
  return folder.id;
}

// ---------------------------------------------------------------------------
// Public store API
// ---------------------------------------------------------------------------

export const driveStore = {
  /** Whether a Google account is currently connected. */
  async isConnected(): Promise<boolean> {
    const tokens = await loadTokens();
    return tokens != null;
  },

  async accountEmail(): Promise<string | undefined> {
    const tokens = await loadTokens();
    return tokens?.email;
  },

  /**
   * Starts the OAuth flow. Returns the consent URL to open in an in-app
   * browser. Call waitForRedirect() (or wire Linking events) and then
   * finishConnect(url) with the deep-link callback.
   */
  async startConnect(): Promise<string> {
    return beginAuthorization();
  },

  /** Opens the system browser with the consent screen. */
  async connectInBrowser(): Promise<void> {
    const url = await beginAuthorization();
    await Linking.openURL(url);
  },

  /** Completes the flow given the lifesnap://oauth/callback deep link. */
  async finishConnect(redirectUrl: string): Promise<DriveTokens> {
    const tokens = await completeAuthorization(redirectUrl);
    // Create/maintain the Lifesnap_db tree immediately after connecting.
    await ensureRootFolder();
    await ensureMonthFolder();
    return tokens;
  },

  /** Resolves once the oauth redirect arrives; returns the callback URL. */
  waitForRedirect(timeoutMs = 300_000): Promise<string> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        unsub();
        reject(new Error('Timed out waiting for Google authorization'));
      }, timeoutMs);
      const unsub = subscribeToRedirects((url) => {
        clearTimeout(timer);
        unsub();
        resolve(url);
      });
    });
  },

  async disconnect(): Promise<void> {
    await clearTokens();
    await AsyncStorage.removeItem(ROOT_ID_KEY);
    const keys = await AsyncStorage.getAllKeys();
    const folderKeys = keys.filter((k) => k.startsWith(FOLDER_ID_PREFIX));
    if (folderKeys.length) await AsyncStorage.multiRemove(folderKeys);
  },

  /** Store a document under `key`; payload becomes a JSON file in Drive. */
  async put<T>(key: string, value: T, when: Date = new Date()): Promise<StoredDocument<T>> {
    const ym = yearMonthOf(when);
    const folderId = await ensureMonthFolder(ym);
    const path = drivePath(key, ym);
    const fileName = path.split('/').pop() as string;
    const payload = JSON.stringify(value);

    const existing = await findEntryByKey(key);
    let fileId: string;

    if (existing) {
      const resp = await driveFetch(
        `${DRIVE_UPLOAD_API}/files/${existing.fileId}?uploadType=media`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
        },
      );
      if (!resp.ok) throw new Error(`Drive update failed (${resp.status})`);
      fileId = existing.fileId;
    } else {
      const resp = await driveFetch(
        `${DRIVE_UPLOAD_API}/files?uploadType=multipart`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'multipart/related; boundary=lifesnap' },
          body: buildMultipart(
            {
              name: fileName,
              mimeType: LIFESNAP_DOC_MIME,
              parents: [folderId],
            },
            payload,
          ),
        },
      );
      if (!resp.ok) throw new Error(`Drive upload failed (${resp.status})`);
      const created = (await resp.json()) as DriveFile;
      fileId = created.id;
    }

    const entry: DriveIndexEntry = {
      key,
      fileId,
      drivePath: path,
      sizeBytes: payload.length,
      updatedAt: Date.now(),
    };
    await upsertEntry(entry);
    return { key, value, fileId, drivePath: path, updatedAt: entry.updatedAt };
  },

  /** Fetch a document by key (SQLite lookup -> Drive download). */
  async get<T>(key: string): Promise<StoredDocument<T> | null> {
    const entry = await findEntryByKey(key);
    if (!entry) return null;
    const resp = await driveFetch(
      `${DRIVE_API}/files/${entry.fileId}?alt=media`,
      {},
    );
    if (resp.status === 404) {
      // File was removed directly on Drive; drop the stale index row.
      await deleteEntry(key);
      return null;
    }
    if (!resp.ok) throw new Error(`Drive download failed (${resp.status})`);
    const value = (await resp.json()) as T;
    return {
      key,
      value,
      fileId: entry.fileId,
      drivePath: entry.drivePath,
      updatedAt: entry.updatedAt,
    };
  },

  /** List indexed documents (newest first). Optionally filter by key prefix. */
  async keys(prefix?: string): Promise<DriveIndexEntry[]> {
    return listEntries(prefix);
  },

  /** Delete a document from Drive and remove it from the local index. */
  async remove(key: string): Promise<boolean> {
    const entry = await findEntryByKey(key);
    if (!entry) return false;
    const resp = await driveFetch(`${DRIVE_API}/files/${entry.fileId}`, {
      method: 'DELETE',
    });
    if (!resp.ok && resp.status !== 404) {
      throw new Error(`Drive delete failed (${resp.status})`);
    }
    await deleteEntry(key);
    return true;
  },

  /** Rebuild the local SQLite index by scanning the Lifesnap_db tree in Drive. */
  async reindex(): Promise<number> {
    const rootId = await ensureRootFolder();
    let count = 0;
    const stack: Array<{ id: string; path: string }> = [{ id: rootId, path: DRIVE_ROOT_FOLDER }];
    while (stack.length > 0) {
      const folder = stack.pop() as { id: string; path: string };
      const url =
        `${DRIVE_API}/files?q=${encodeURIComponent(`'${folder.id}' in parents and trashed=false`)}` +
        `&fields=files(id,name,mimeType,size,modifiedTime)&pageSize=1000`;
      const resp = await driveFetch(url);
      if (!resp.ok) throw new Error(`Drive listing failed (${resp.status})`);
      const json = (await resp.json()) as { files?: DriveFile[] };
      for (const f of json.files ?? []) {
        if (f.mimeType === FOLDER_MIME) {
          stack.push({ id: f.id, path: `${folder.path}/${f.name}` });
        } else if (f.name.endsWith('.json')) {
          const key = f.name.slice(0, -'.json'.length);
          await upsertEntry({
            key,
            fileId: f.id,
            drivePath: `${folder.path}/${f.name}`,
            sizeBytes: f.size ? Number(f.size) : undefined,
            updatedAt: Date.now(),
          });
          count++;
        }
      }
    }
    return count;
  },
};

// ---------------------------------------------------------------------------
// Multipart helper (RN's fetch has no FormData support for raw bytes reliably)
// ---------------------------------------------------------------------------

function buildMultipart(metadata: Record<string, unknown>, content: string): string {
  const boundary = 'lifesnap_boundary';
  return (
    `--${boundary}\r\n` +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    JSON.stringify(metadata) +
    `\r\n--${boundary}\r\n` +
    'Content-Type: application/json\r\n\r\n' +
    content +
    `\r\n--${boundary}--\r\n`
  );
}
