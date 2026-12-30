import notifee, { EventType, type Event } from 'react-native-notify-kit';
import { runReminderAction } from './reminderActions';
import { rescheduleReminders } from './reminders';

/**
 * Tapping a reminder opens its record. The tap can arrive before the app is ready (cold start, or
 * still signing in), so the record id waits here until the navigation registers itself.
 */
type Opener = (recordId: string, date?: string) => void;

let opener: Opener | null = null;
let waiting: { id: string; date?: string } | null = null;
/** Resolves when it is known whether a reminder opened the app. */
let initial: Promise<unknown> = Promise.resolve();

/** Whether a tapped reminder waits for the navigation. */
export async function reminderWaiting(): Promise<boolean> {
  await initial;
  return waiting !== null;
}

function open(recordId: unknown, date?: unknown): void {
  if (typeof recordId !== 'string' || !recordId) return;
  const day = typeof date === 'string' ? date : undefined;
  const args: [string, string?] = day ? [recordId, day] : [recordId];
  if (opener) opener(...args);
  else waiting = { id: recordId, date: day };
}

/** Called when the navigation is ready. Returns a function that unregisters it. */
export function setRecordOpener(fn: Opener): () => void {
  opener = fn;
  if (waiting) {
    const { id, date } = waiting;
    waiting = null;
    if (date) fn(id, date);
    else fn(id);
  }
  return () => {
    if (opener === fn) opener = null;
  };
}

export async function onReminderEvent({ type, detail }: Event): Promise<void> {
  const data = detail.notification?.data;
  if (type === EventType.PRESS) open(data?.recordId, data?.date);
  if (type !== EventType.ACTION_PRESS) return;
  const action = detail.pressAction?.id ?? '';
  // "Copiar código" brings the app to the front, on the record it belongs to.
  if (action === 'copy') open(data?.recordId, data?.date);
  await runReminderAction(action, detail.notification);
}

/** Must run at the entry point (index.js), before the app is rendered. */
export function registerReminderEvents(): void {
  notifee.onBackgroundEvent(async event => {
    await onReminderEvent(event);
    // A series has more dates than can wait at once: each one that rings makes room for the next.
    if (event.type === EventType.DELIVERED) await rescheduleReminders();
  });
  notifee.onForegroundEvent(onReminderEvent);
  initial = notifee
    .getInitialNotification()
    .then(async initial => {
      open(initial?.notification?.data?.recordId, initial?.notification?.data?.date);
      // Opened by "Copiar código" with the app closed.
      if (initial?.pressAction?.id === 'copy') await runReminderAction('copy', initial.notification);
    })
    .catch(() => undefined);
}
