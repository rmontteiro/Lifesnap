import AsyncStorage from '@react-native-async-storage/async-storage';
import { toDateIso } from '../agenda/agendaLogic';
import { api } from '../api';
import { ensureAiUser } from '../auth/session';
import { getFirebaseAuth } from '../firebase';
import { readFamilyState } from '../family/familyStore';
import { listLocalRecords } from '../records/localRecords';

/**
 * Usage measurement. What happened is always noted on the phone, as days only; nothing leaves it
 * unless the person agrees ("Ajudar a melhorar"), and withdrawing erases it from the server.
 */
export const USAGE_KEY = 'lifesnap.usage.v1';
const MAX_DAYS = 60;

export type UsageEvent = 'open' | 'read' | 'save' | 'invite';

export interface UsageState {
  iid: string;
  /** null = used the app before it was measured, so it stays out of the return rates. */
  firstDay: string | null;
  days: string[];
  readDay: string | null;
  saveDay: string | null;
  inviteDay: string | null;
  /** Undefined until the person answers. */
  consent?: boolean;
  /** What the server already has, so the same thing is not sent twice. */
  sent?: string;
}

const randomId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;

async function read(now: Date): Promise<UsageState> {
  const raw = await AsyncStorage.getItem(USAGE_KEY);
  if (raw) {
    try {
      return JSON.parse(raw) as UsageState;
    } catch {
      // Damaged: start again, without consent.
    }
  }
  const used = (await listLocalRecords()).length > 0;
  return { iid: randomId(), firstDay: used ? null : toDateIso(now), days: [], readDay: null, saveDay: null, inviteDay: null };
}

const write = (state: UsageState) => AsyncStorage.setItem(USAGE_KEY, JSON.stringify(state));

/** One change at a time, so two events at once do not overwrite each other. */
let queue: Promise<unknown> = Promise.resolve();
function inTurn<T>(task: () => Promise<T>): Promise<T> {
  const next = queue.then(task, task);
  queue = next.catch(() => undefined);
  return next;
}

async function send(state: UsageState): Promise<void> {
  if (!state.consent) return;
  const { sent, ...report } = state;
  delete report.consent;
  const members = (await readFamilyState())?.info?.members.length ?? 0;
  const payload = { ...report, inFamily: members >= 2 };
  const text = JSON.stringify(payload);
  if (text === sent) return;
  await ensureAiUser();
  await api.reportUsage(payload);
  await write({ ...state, sent: text });
}

/** Notes that something happened today. Never throws: measuring must not get in the way. */
export function markUsage(event: UsageEvent, now = new Date()): Promise<void> {
  return inTurn(async () => {
    const state = await read(now);
    const today = toDateIso(now);
    if (!state.days.includes(today)) state.days = [...state.days, today].slice(-MAX_DAYS);
    if (event === 'read') state.readDay ??= today;
    if (event === 'save') state.saveDay ??= today;
    if (event === 'invite') state.inviteDay ??= today;
    await write(state);
    await send(state);
  }).catch(() => undefined);
}

export async function usageConsent(): Promise<boolean | undefined> {
  return (await read(new Date())).consent;
}

/** Turning it off erases what the server has; if that fails, the choice stays on and the error is thrown. */
export function setUsageConsent(consent: boolean, now = new Date()): Promise<void> {
  return inTurn(async () => {
    const state = await read(now);
    if (!consent && state.consent && getFirebaseAuth().currentUser) await api.reportUsage({ erase: true });
    const next = { ...state, consent, sent: undefined };
    await write(next);
    // Offline now: it goes with the next event.
    await send(next).catch(() => undefined);
  });
}

/** With the account deleted, the server copy is gone and the answer is asked again. */
export const forgetUsage = () => AsyncStorage.removeItem(USAGE_KEY);
