import { api, type FamilyEvent, type FamilyEventInput } from '../api';
import { getFirebaseAuth } from '../firebase';
import { listLocalRecords, updateRecord, type LocalRecord } from '../records/localRecords';
import { rescheduleReminders } from '../reminders/reminders';
import { refreshWidget } from '../widget/widgetTask';
import { clearFamilyState, isShared, notifyFamilyChanged, readFamilyState, writeFamilyState, type FamilyState } from './familyStore';

/**
 * Keeps the phone and the family in step. Records stay on the phone; only the ones the person chose
 * to share are copied to the server. One sync brings the family, applies what others changed in my
 * records, sends what I changed and removes what I stopped sharing. If it fails (offline), nothing
 * is lost: the next one compares everything again.
 */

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
  };
}

const hashOf = (r: LocalRecord) => JSON.stringify(eventFromRecord(r));

const fieldsOf = (e: FamilyEvent) => ({
  title: e.title,
  category: e.category,
  dueDate: e.dueDate,
  dueTime: e.dueTime,
  timezone: e.timezone,
  amountMinor: e.amountMinor,
  currency: e.currency,
  assigneeUid: e.assigneeUid ?? e.sharedBy,
  assigneeHint: e.assigneeHint,
  action: e.action,
  location: e.location,
  done: e.done,
});

/** Someone else's item as a record. It only reminds the person who is responsible for it. */
export function recordFromEvent(e: FamilyEvent, uid: string): LocalRecord {
  return {
    ...fieldsOf(e),
    id: e.id,
    sourceDocumentId: e.id,
    status: 'confirmed',
    source: 'family',
    sharedBy: e.sharedBy,
    confirmedBy: e.sharedBy,
    confirmedAt: new Date(e.updatedAt).toISOString(),
    reminder: e.assigneeUid === uid ? 'default' : 'none',
  };
}

/** Brings the family's version into my record. A new day or time also enters its history. */
function changesFrom(e: FamilyEvent, r: LocalRecord): Partial<LocalRecord> {
  const fields = fieldsOf(e);
  const moved = e.dueDate !== r.dueDate || (e.dueTime ?? null) !== (r.dueTime ?? null);
  return moved
    ? {
        ...fields,
        reschedules: [...(r.reschedules ?? []), { fromDate: r.dueDate, fromTime: r.dueTime ?? null, at: new Date(e.updatedAt).toISOString() }],
      }
    : fields;
}

const currentUid = () => getFirebaseAuth().currentUser?.uid ?? null;

async function syncOnce(): Promise<void> {
  const uid = currentUid();
  if (!uid) return;
  const saved = await readFamilyState();
  const res = await api.getMyFamily();
  // The person left the account while the server was answering.
  if (currentUid() !== uid) return;
  const same = saved?.uid === uid && !!res.family && saved.info?.fid === res.family.fid;
  const state: FamilyState = {
    uid, info: res.family, canCreate: res.canCreate, records: [], pushed: same ? saved.pushed : {},
  };
  const { pushed } = state;
  const since = res.eventsSince ?? '';
  // Records shared with a family I am no longer in are only mine again: joining another never shares them.
  for (const r of await listLocalRecords()) {
    if (r.family?.uid === uid && r.family.fid !== res.family?.fid) await updateRecord(r.id, () => ({ family: undefined }));
  }

  const locals = await listLocalRecords();
  const mineOnServer = new Map(res.events.filter(e => e.sharedBy === uid).map(e => [e.recordId, e]));
  state.records = res.events.filter(e => e.sharedBy !== uid).map(e => recordFromEvent(e, uid));
  // What the phone already knows is shown even if something below fails.
  await writeFamilyState(state);

  let failure: unknown = null;
  const attempt = async (step: () => Promise<void>) => {
    try {
      await step();
    } catch (e) {
      failure ??= e;
    }
  };
  const push = (r: LocalRecord) =>
    attempt(async () => {
      // Written before sending: if the answer is lost, the next sync still knows this record was shared by this phone.
      pushed[r.id] ??= { hash: '', rev: 0, dueDate: r.dueDate };
      await writeFamilyState(state);
      const { rev } = await api.saveFamilyEvent(r.id, eventFromRecord(r));
      pushed[r.id] = { hash: hashOf(r), rev, dueDate: r.dueDate };
    });
  const adopt = async (r: LocalRecord, e: FamilyEvent) => {
    const before = hashOf(r);
    let applied = false;
    const updated = await updateRecord(r.id, fresh => {
      // Changed by the person in the meantime: their version is sent in the next sync.
      if (hashOf(fresh) !== before) return {};
      applied = true;
      return { ...changesFrom(e, fresh), family: { fid: res.family!.fid, uid } };
    });
    if (updated && applied) pushed[r.id] = { hash: hashOf(updated), rev: e.rev, dueDate: updated.dueDate };
  };

  if (res.family) {
    for (const r of locals) {
      const known = pushed[r.id];
      const onServer = mineOnServer.get(r.id);
      mineOnServer.delete(r.id);
      if (!isShared(r, state)) {
        // Shared from another phone, or before this one was restored.
        if (onServer && !known) await adopt(r, onServer);
        continue;
      }
      if (!onServer && known && known.rev > 0 && known.dueDate >= since) {
        // The family owner took it out: it goes back to being only mine.
        await updateRecord(r.id, () => ({ family: undefined }));
        delete pushed[r.id];
      } else if (onServer && (!known || (known.rev !== onServer.rev && known.hash === hashOf(r)))) {
        await adopt(r, onServer);
      } else if (!known || known.hash !== hashOf(r)) {
        await push(r);
      }
    }
    // Shared by this phone before, and now deleted or no longer shared.
    const shared = new Set((await listLocalRecords()).filter(r => isShared(r, state)).map(r => r.id));
    for (const id of Object.keys(pushed)) {
      if (shared.has(id)) continue;
      mineOnServer.delete(id);
      await attempt(async () => {
        await api.deleteFamilyEvent(`${uid}-${id}`);
        delete pushed[id];
      });
    }
    // Mine, but not on this phone (new phone without a backup).
    state.records.push(...[...mineOnServer.values()].map(e => recordFromEvent(e, uid)));
  }

  if (currentUid() !== uid) {
    await clearFamilyState();
    return;
  }
  await writeFamilyState(state);
  if (state.info || saved?.info) {
    rescheduleReminders().catch(() => undefined);
    refreshWidget().catch(() => undefined);
  }
  notifyFamilyChanged();
  if (failure) throw failure;
}

let running: Promise<void> | null = null;
let again = false;
let lastSync = 0;

/** Syncs now; a call during a sync runs one more after it, so the newest change is never left behind. */
export function syncFamily(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    try {
      do {
        again = false;
        await syncOnce();
      } while (again);
      lastSync = Date.now();
    } finally {
      running = null;
    }
  })();
  return running;
}

/** For everyday events (a saved record, the agenda opened): does nothing for who is not in a family. Never throws. */
export async function syncFamilyIfMember(options: { minAgeMs?: number } = {}): Promise<void> {
  try {
    if (options.minAgeMs && Date.now() - lastSync < options.minAgeMs) return;
    if ((await readFamilyState())?.info) await syncFamily();
  } catch {
    // Offline: the next sync sends what is missing.
  }
}

/** Removes the family from this phone (signing out, account deleted). My own records stay. */
export async function forgetFamily(): Promise<void> {
  await clearFamilyState();
  await rescheduleReminders().catch(() => undefined);
  await refreshWidget().catch(() => undefined);
}
