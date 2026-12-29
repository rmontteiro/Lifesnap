import AsyncStorage from '@react-native-async-storage/async-storage';
import { api } from '../api';
import { getFirebaseAuth } from '../firebase';
import { listLocalRecords } from '../records/localRecords';
import { plannedReminders } from './reminders';
import { reminderBody } from './reminderLogic';

/**
 * Sends the server the e-mail reminders still to come, for the records that have "Avisar também por
 * e-mail". Only the title and the line of the notification leave the phone.
 */
export const EMAIL_SENT_KEY = 'lifesnap.emailAlerts.v1';
const MAX_ITEMS = 100;

export async function emailItems(now = new Date()) {
  const records = (await listLocalRecords()).filter(r => r.emailAlerts);
  return plannedReminders(records, now)
    .slice(0, MAX_ITEMS)
    .map(({ record, when }) => ({ at: when.getTime(), title: record.title, body: reminderBody(record, when) }));
}

/** Talks to the server only when the list changed. Never throws: it is tried again on the next change. */
export async function syncEmailAlerts(now = new Date()): Promise<void> {
  try {
    const uid = getFirebaseAuth().currentUser?.uid;
    if (!uid) return;
    const items = await emailItems(now);
    const before = await AsyncStorage.getItem(EMAIL_SENT_KEY);
    if (!items.length && !before) return;
    const next = JSON.stringify({ uid, items });
    if (next === before) return;
    await api.setEmailAlerts(items);
    if (items.length) await AsyncStorage.setItem(EMAIL_SENT_KEY, next);
    else await AsyncStorage.removeItem(EMAIL_SENT_KEY);
  } catch {
    // Offline or server unavailable.
  }
}
