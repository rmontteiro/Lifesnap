import notifee, { EventType, type Event } from 'react-native-notify-kit';

/**
 * Tapping a reminder opens its record. The tap can arrive before the app is ready (cold start, or
 * still signing in), so the record id waits here until the navigation registers itself.
 */
type Opener = (recordId: string) => void;

let opener: Opener | null = null;
let waiting: string | null = null;

function open(recordId: unknown): void {
  if (typeof recordId !== 'string' || !recordId) return;
  if (opener) opener(recordId);
  else waiting = recordId;
}

/** Called when the navigation is ready. Returns a function that unregisters it. */
export function setRecordOpener(fn: Opener): () => void {
  opener = fn;
  if (waiting) {
    const id = waiting;
    waiting = null;
    fn(id);
  }
  return () => {
    if (opener === fn) opener = null;
  };
}

export function onReminderEvent({ type, detail }: Event): void {
  if (type === EventType.PRESS) open(detail.notification?.data?.recordId);
}

/** Must run at the entry point (index.js), before the app is rendered. */
export function registerReminderEvents(): void {
  notifee.onBackgroundEvent(async event => onReminderEvent(event));
  notifee.onForegroundEvent(onReminderEvent);
  notifee
    .getInitialNotification()
    .then(initial => open(initial?.notification?.data?.recordId))
    .catch(() => undefined);
}
