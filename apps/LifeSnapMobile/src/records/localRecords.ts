import AsyncStorage from '@react-native-async-storage/async-storage';
import { buildConfirmedEvent, canConfirm, type ConfirmedEventV1, type ExtractionV1 } from '@lifesnap/shared';
import { movedEnd } from '../agenda/schedule';
import type { ReminderAlert, ReminderOption } from '../reminders/reminderLogic';

/**
 * Confirmed records live on the phone. Only the AI analysis went to the server; the result the
 * person confirmed is stored here (and can be backed up to their own Google Drive).
 */

const KEY = 'lifesnap.records.v1';

/** One move to another day or time: where the record was before, and when the person moved it. */
export interface Reschedule {
  fromDate: string;
  fromTime: string | null;
  at: string;
}

/** Something that happened, or needs to happen, about the record. */
export interface RecordNote {
  id: string;
  text: string;
  createdAt: string;
  updatedAt?: string;
}

export interface LocalRecord extends ConfirmedEventV1 {
  id: string;
  /** 'family' = shared by someone else; it comes from the server and is never in this phone's own list. */
  source: 'photo' | 'audio' | 'document' | 'text' | 'manual' | 'family';
  confirmedAt: string;
  /** Optional time of day (HH:MM). Without it the record lasts the whole day. */
  dueTime?: string | null;
  reminder?: ReminderOption | null;
  /** End of the item. Absent = whole day of `dueDate`, or an instant when there is a time. */
  endDate?: string;
  endTime?: string;
  /** Zones chosen for the start and the end. Absent = the time of this phone. */
  startZone?: string;
  endZone?: string;
  /** Up to 5 notifications (empty = none). Absent = the single `reminder` choice. */
  alerts?: ReminderAlert[];
  /** Takes the person's time. Absent = decided by the kind of item. */
  busy?: boolean;
  /** Colour chosen by the person. Absent = the category's. */
  color?: string;
  /** Meeting link. Stays on this phone. */
  link?: string;
  /** "Informações complementares": free text. The AI may suggest how to join (link, password); the person confirms. Absent when empty. */
  additionalInfo?: string;
  /** Bill paid / appointment attended. */
  done?: boolean;
  /** Oldest first, so the first entry holds the original date. Absent when never rescheduled. */
  reschedules?: Reschedule[];
  /** Oldest first. Absent in records without notes. */
  notes?: RecordNote[];
  /** The person chose to share it with this family (and from which account). Absent = only on this phone. */
  family?: { fid: string; uid: string };
  /** Only in items that come from the family: who shared it. */
  sharedBy?: string;
}

export async function listLocalRecords(): Promise<LocalRecord[]> {
  const raw = await AsyncStorage.getItem(KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function saveConfirmedRecord(args: {
  id: string;
  source: LocalRecord['source'];
  extraction: ExtractionV1;
  reviewedUncertainFields: string[];
  assigneeUid: string;
  confirmedBy: string;
  timezone?: string;
  now?: Date;
  dueTime?: string | null;
  reminder?: ReminderOption | null;
  additionalInfo?: string;
  done?: boolean;
  endDate?: string | null;
  endTime?: string | null;
  startZone?: string | null;
  endZone?: string | null;
  alerts?: ReminderAlert[] | null;
  busy?: boolean | null;
  color?: string | null;
  link?: string | null;
  /** null stops sharing; absent keeps the choice made before. */
  family?: LocalRecord['family'] | null;
}): Promise<LocalRecord> {
  if (!canConfirm(args.extraction, args.reviewedUncertainFields)) {
    throw new Error('Revise os campos destacados e preencha título e data antes de confirmar.');
  }
  const event = buildConfirmedEvent(args.extraction, args.id, args.timezone ?? 'America/Sao_Paulo', args.confirmedBy, args.assigneeUid);
  const record: LocalRecord = {
    ...event, id: args.id, source: args.source, confirmedAt: (args.now ?? new Date()).toISOString(),
    dueTime: args.dueTime ?? null, reminder: args.reminder ?? 'default', done: !!args.done,
  };
  const additionalInfo = args.additionalInfo?.trim();
  if (additionalInfo) record.additionalInfo = additionalInfo;
  if (args.endDate) record.endDate = args.endDate;
  if (args.endTime) record.endTime = args.endTime;
  if (args.startZone) record.startZone = args.startZone;
  if (args.endZone) record.endZone = args.endZone;
  if (args.alerts) record.alerts = args.alerts;
  if (typeof args.busy === 'boolean') record.busy = args.busy;
  if (args.color) record.color = args.color;
  const link = args.link?.trim();
  if (link) record.link = link;
  const all = await listLocalRecords();
  // Editing rebuilds the record from the form, which does not show the history or the notes: keep them.
  const previous = all.find(r => r.id === args.id);
  if (previous?.reschedules) record.reschedules = previous.reschedules;
  if (previous?.notes) record.notes = previous.notes;
  const family = args.family === undefined ? previous?.family : args.family;
  if (family) record.family = family;
  const others = all.filter(r => r.id !== args.id);
  await AsyncStorage.setItem(KEY, JSON.stringify([record, ...others]));
  return record;
}

export async function getLocalRecord(id: string): Promise<LocalRecord | null> {
  return (await listLocalRecords()).find(r => r.id === id) ?? null;
}

/** Puts back a record that was just deleted ("Desfazer"). */
export async function restoreLocalRecord(record: LocalRecord): Promise<void> {
  const others = (await listLocalRecords()).filter(r => r.id !== record.id);
  await AsyncStorage.setItem(KEY, JSON.stringify([record, ...others]));
}

export async function updateRecord(id: string, change: (record: LocalRecord) => Partial<LocalRecord>): Promise<LocalRecord | null> {
  const all = await listLocalRecords();
  const record = all.find(r => r.id === id);
  if (!record) return null;
  const updated = { ...record, ...change(record) };
  await AsyncStorage.setItem(KEY, JSON.stringify(all.map(r => (r.id === id ? updated : r))));
  return updated;
}

/** Marks a record as done (or not done again). */
export function setRecordDone(id: string, done: boolean): Promise<LocalRecord | null> {
  return updateRecord(id, () => ({ done }));
}

/** Moves a record to another day or time, keeping where it was in its history. */
export function rescheduleRecord(id: string, dueDate: string, dueTime: string | null, now = new Date()): Promise<LocalRecord | null> {
  return updateRecord(id, r => {
    const end = movedEnd(r, dueDate, dueTime);
    return {
    dueDate,
    dueTime,
    endDate: end.endDate ?? undefined,
    endTime: end.endTime ?? undefined,
    reschedules: [...(r.reschedules ?? []), { fromDate: r.dueDate, fromTime: r.dueTime ?? null, at: now.toISOString() }],
    };
  });
}

/** Adds a note, or changes the one with `noteId`. */
export function saveRecordNote(id: string, text: string, noteId?: string, now = new Date()): Promise<LocalRecord | null> {
  const at = now.toISOString();
  return updateRecord(id, r => {
    const notes = r.notes ?? [];
    return {
      notes: noteId
        ? notes.map(n => (n.id === noteId ? { ...n, text: text.trim(), updatedAt: at } : n))
        : [...notes, { id: `note-${now.getTime()}`, text: text.trim(), createdAt: at }],
    };
  });
}

export function deleteRecordNote(id: string, noteId: string): Promise<LocalRecord | null> {
  return updateRecord(id, r => ({ notes: (r.notes ?? []).filter(n => n.id !== noteId) }));
}

export async function deleteLocalRecord(id: string): Promise<void> {
  const remaining = (await listLocalRecords()).filter(r => r.id !== id);
  await AsyncStorage.setItem(KEY, JSON.stringify(remaining));
}

/** Erases every record on this phone. */
export async function clearLocalRecords(): Promise<void> {
  await AsyncStorage.removeItem(KEY);
}

/** Adds records that are not on the phone yet (used by the Drive restore). Returns how many were added. */
export async function mergeLocalRecords(incoming: LocalRecord[]): Promise<number> {
  const current = await listLocalRecords();
  const known = new Set(current.map(r => r.id));
  // An old copy must not share anything by itself: the family sync marks again what is still shared.
  const added = incoming.filter(r => r && typeof r.id === 'string' && !known.has(r.id)).map(r => ({ ...r, family: undefined }));
  if (added.length === 0) return 0;
  const all = [...current, ...added].sort((a, b) => (b.confirmedAt ?? '').localeCompare(a.confirmedAt ?? ''));
  await AsyncStorage.setItem(KEY, JSON.stringify(all));
  return added.length;
}
