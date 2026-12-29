import notifee, { EventType, type Event } from 'react-native-notify-kit';
import { rescheduleReminders } from './reminders';

/**
 * Tapping a reminder opens its record. The tap can arrive before the app is ready (cold start, or
 * still signing in), so the record id waits here until the navigation registers itself.
 */
type Opener = (recordId: string, date?: string) => void;

let opener: Opener | null = null;
let waiting: { id: string; date?: string } | null = null;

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

export function onReminderEvent({ type, detail }: Event): void {
  if (type === EventType.PRESS) open(detail.notification?.data?.recordId, detail.notification?.data?.date);
}

/** Must run at the entry point (index.js), before the app is rendered. */
export function registerReminderEvents(): void {
  notifee.onBackgroundEvent(async event => {
    onReminderEvent(event);
    // A series has more dates than can wait at once: each one that rings makes room for the next.
    if (event.type === EventType.DELIVERED) await rescheduleReminders();
  });
  notifee.onForegroundEvent(onReminderEvent);
  notifee
    .getInitialNotification()
    .then(initial => open(initial?.notification?.data?.recordId, initial?.notification?.data?.date))
    .catch(() => undefined);
}
