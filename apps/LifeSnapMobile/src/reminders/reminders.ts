import notifee, { AlarmType, AndroidImportance, AuthorizationStatus, TriggerType } from 'react-native-notify-kit';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { listAllRecords } from '../family/familyStore';
import { addDays, toDateIso } from '../agenda/agendaLogic';
import { expandSeries } from '../agenda/schedule';
import type { LocalRecord } from '../records/localRecords';
import { reminderBody, reminderTimes } from './reminderLogic';

/**
 * Local reminders scheduled on the phone (no server involved). They are rebuilt from the saved
 * records every time a record changes, so the phone never keeps a reminder for a deleted record.
 */

const CHANNEL_ID = 'lifesnap-reminders';
const ID_PREFIX = 'lifesnap-rem-';
const ASKED_KEY = 'lifesnap.reminders.asked.v1';
/** Android caps pending alarms per app; the nearest ones are enough. */
const MAX_SCHEDULED = 200;

export function plannedReminders(records: LocalRecord[], now: Date): Array<{ record: LocalRecord & { occurrence?: string }; when: Date; nth: number }> {
  // A year ahead covers yearly series; the nearest ones win the limit anyway.
  return expandSeries(records, toDateIso(addDays(now, -1)), toDateIso(addDays(now, 400)))
    .flatMap(record => reminderTimes(record, now).map((when, nth) => ({ record, when, nth })))
    .sort((a, b) => a.when.getTime() - b.when.getTime())
    .slice(0, MAX_SCHEDULED);
}

/** Asks once for permission to show notifications (Android 13+). Returns whether they are allowed. */
export async function ensureNotificationPermission(): Promise<boolean> {
  const settings = await notifee.getNotificationSettings();
  if (settings.authorizationStatus === AuthorizationStatus.AUTHORIZED) return true;
  if (settings.authorizationStatus === AuthorizationStatus.DENIED && (await AsyncStorage.getItem(ASKED_KEY))) return false;
  await AsyncStorage.setItem(ASKED_KEY, '1');
  const after = await notifee.requestPermission();
  return after.authorizationStatus === AuthorizationStatus.AUTHORIZED;
}

/** Cancels every LifeSnap reminder and schedules them again from the saved records. Never throws. */
export async function rescheduleReminders(now = new Date()): Promise<number> {
  try {
    const records = await listAllRecords();
    const plan = plannedReminders(records, now);
    const existing = (await notifee.getTriggerNotificationIds()).filter(id => id.startsWith(ID_PREFIX));
    if (existing.length > 0) await notifee.cancelTriggerNotifications(existing);
    if (plan.length === 0) return 0;
    if (!(await ensureNotificationPermission())) return 0;
    await notifee.createChannel({ id: CHANNEL_ID, name: 'Lembretes', importance: AndroidImportance.HIGH });
    for (const { record, when, nth } of plan) {
      await notifee.createTriggerNotification(
        {
          // A record with several notifications needs one id for each.
          id: `${ID_PREFIX}${record.id}${record.occurrence ? `@${record.occurrence}` : ''}${nth === 0 ? '' : `-${nth + 1}`}`,
          title: record.title,
          body: reminderBody(record, when),
          data: record.occurrence ? { recordId: record.id, date: record.occurrence } : { recordId: record.id },
          android: { channelId: CHANNEL_ID, smallIcon: 'ic_launcher', pressAction: { id: 'default' } },
        },
        {
          type: TriggerType.TIMESTAMP,
          timestamp: when.getTime(),
          // Inexact alarm: no special "exact alarm" permission needed; a few minutes of delay is fine for a reminder.
          alarmManager: { type: AlarmType.SET_AND_ALLOW_WHILE_IDLE },
        },
      );
    }
    return plan.length;
  } catch {
    return 0;
  }
}
