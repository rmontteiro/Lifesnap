/**
 * Helpers for the LifeSnap Google Drive layout.
 *
 * Root folder (created automatically on connect):  "Lifesnap_db"
 * Structure:                                        Lifesnap_db/<YYYY>/<MM>/<key>.json
 */

export const DRIVE_ROOT_FOLDER = 'Lifesnap_db';

/** MIME type used for every LifeSnap document stored in Drive. */
export const LIFESNAP_DOC_MIME = 'application/vnd.lifesnap.doc+json';

export interface YearMonth {
  year: number;
  month: number; // 1-12
}

export function yearMonthOf(date: Date = new Date()): YearMonth {
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 };
}

/** e.g. "2026", "03" — zero-padded segments used as folder names. */
export function folderSegments(ym: YearMonth): [string, string] {
  return [String(ym.year), String(ym.month).padStart(2, '0')];
}

/** Full logical path of a document key inside the Drive tree. */
export function drivePath(key: string, ym: YearMonth = yearMonthOf()): string {
  const [year, month] = folderSegments(ym);
  return `${DRIVE_ROOT_FOLDER}/${year}/${month}/${sanitizeKey(key)}.json`;
}

/** Sanitize an arbitrary string so it is safe to use as a Drive file name. */
export function sanitizeKey(key: string): string {
  return key.replace(/[^a-zA-Z0-9._-]/g, '_');
}
