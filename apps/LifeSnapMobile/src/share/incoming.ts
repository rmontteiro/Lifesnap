import { NativeModules } from 'react-native';
import type { RecordForAnalysis } from '../api';
import { CaptureError, MAX_TEXT_CHARS, fileRecord, textRecord } from '../capture/recordPayload';
import { t } from '../i18n';

/** What the native side read from a "Compartilhar" (see LifeSnapShareModule.kt). */
export interface SharedItem {
  text?: string;
  base64?: string;
  mimeType?: string;
  name?: string;
  /** Items sent together that were not read. */
  others: number;
}

export function sharedRecord(item: SharedItem): RecordForAnalysis {
  if (item.base64 !== undefined) return fileRecord({ base64: item.base64, mimeType: item.mimeType, fileName: item.name });
  // A long conversation is cut at the limit instead of refused.
  return textRecord((item.text ?? '').slice(0, MAX_TEXT_CHARS));
}

/** The record another app just shared, or null when there is none. */
export async function takeShared(): Promise<{ record: RecordForAnalysis; others: number } | null> {
  let item: SharedItem | null;
  try {
    item = (await NativeModules.LifeSnapShare?.take()) ?? null;
  } catch (e: any) {
    throw new CaptureError(e?.message ?? t('Não foi possível ler o que foi compartilhado.'));
  }
  return item ? { record: sharedRecord(item), others: item.others } : null;
}

/** Hash that identifies this phone for the free readings; undefined when Android gives none. */
export async function deviceHash(): Promise<string | undefined> {
  try {
    return (await NativeModules.LifeSnapShare?.deviceHash()) ?? undefined;
  } catch {
    return undefined;
  }
}
