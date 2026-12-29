import notifee, { AlarmType, AndroidImportance, AuthorizationStatus, TriggerType, type AndroidAction } from 'react-native-notify-kit';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { listAllRecords } from '../family/familyStore';
import { addDays, toDateIso } from '../agenda/agendaLogic';
import { expandSeries } from '../agenda/schedule';
import type { LocalRecord } from '../records/localRecords';
import { reminderBody, reminderTimes } from './reminderLogic';
import { hidesReminderContent } from './reminderPrivacy';
import { Platform } from 'react-native';
import { t } from '../i18n';

/**
 * Local reminders scheduled on the phone (no server involved). They are rebuilt from the saved
 * records every time a record changes, so the phone never keeps a reminder for a deleted record.
 */

export const CHANNEL_ID = 'lifesnap-reminders';
const ID_PREFIX = 'lifesnap-rem-';
/** "Mais tarde": its own prefix, so rebuilding the reminders does not throw it away. */
export const LATER_PREFIX = 'lifesnap-later-';
export const LATER_MINUTES = 60;
const ASKED_KEY = 'lifesnap.reminders.asked.v1';
/** Android caps pending alarms per app, and iOS keeps only 64 (some are left for "Mais tarde"); the nearest ones are enough. */
const maxScheduled = () => (Platform.OS === 'ios' ? 60 : 200);

export function plannedReminders(records: LocalRecord[], now: Date): Array<{ record: LocalRecord & { occurrence?: string }; when: Date; nth: number }> {
  // A year ahead covers yearly series; the nearest ones win the limit anyway.
  return expandSeries(records, toDateIso(addDays(now, -1)), toDateIso(addDays(now, 400)))
    .flatMap(record => reminderTimes(record, now).map((when, nth) => ({ record, when, nth })))
    .sort((a, b) => a.when.getTime() - b.when.getTime())
    .slice(0, maxScheduled());
}

/** The buttons of a notification: what can be done without looking for the record. */
export function reminderActions(record: LocalRecord, hidden: boolean): AndroidAction[] {
  const later = { title: t('Mais tarde'), pressAction: { id: 'later' } };
  // Without the content on screen, the person cannot know what would be marked or copied.
  if (hidden) return [later];
  const actions: AndroidAction[] = [];
  // A code is for one month only, so a repeating record never offers it.
  if (record.barcode && !record.repeat) actions.push({ title: t('Copiar código'), pressAction: { id: 'copy', launchActivity: 'default' } });
  if (record.source !== 'family') actions.push({ title: record.category === 'bill' ? t('Já paguei') : t('Feito'), pressAction: { id: 'done' } });
  return [...actions, later];
}

/** iOS names the set of buttons beforehand: one category for each set reminderActions can build. */
export const categoryId = (actions: AndroidAction[]) => `ls-${actions.map(a => `${a.pressAction.id}:${a.title}`).join('|')}`;

async function registerCategories(): Promise<void> {
  const samples = [
    { hidden: true },
    { hidden: false },
    { hidden: false, category: 'bill' },
    { hidden: false, barcode: 'x' },
    { hidden: false, barcode: 'x', category: 'bill' },
    { hidden: false, source: 'family' },
    { hidden: false, source: 'family', barcode: 'x' },
  ];
  await notifee.setNotificationCategories(
    samples.map(({ hidden, ...record }) => {
      const actions = reminderActions(record as unknown as LocalRecord, hidden);
      return {
        id: categoryId(actions),
        actions: actions.map(a => ({ id: a.pressAction.id, title: a.title, foreground: !!a.pressAction.launchActivity })),
      };
    }),
  );
}

/** Drops the postponed notifications of records that were done or deleted meanwhile. */
async function dropStaleLater(ids: string[], records: LocalRecord[], now: Date): Promise<void> {
  const open = new Set(
    expandSeries(records, toDateIso(addDays(now, -400)), toDateIso(addDays(now, 400)))
      .filter(r => !r.done)
      .map(r => `${LATER_PREFIX}${r.id}${r.occurrence ? `@${r.occurrence}` : ''}`),
  );
  const stale = ids.filter(id => id.startsWith(LATER_PREFIX) && !open.has(id));
  if (stale.length > 0) await notifee.cancelTriggerNotifications(stale);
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
    const ids = await notifee.getTriggerNotificationIds();
    await dropStaleLater(ids, records, now);
    const existing = ids.filter(id => id.startsWith(ID_PREFIX));
    if (existing.length > 0) await notifee.cancelTriggerNotifications(existing);
    if (plan.length === 0) return 0;
    if (!(await ensureNotificationPermission())) return 0;
    await notifee.createChannel({ id: CHANNEL_ID, name: t('Lembretes'), importance: AndroidImportance.HIGH });
    const hidden = await hidesReminderContent();
    if (Platform.OS === 'ios') await registerCategories();
    for (const { record, when, nth } of plan) {
      await notifee.createTriggerNotification(
        {
          // A record with several notifications needs one id for each.
          id: `${ID_PREFIX}${record.id}${record.occurrence ? `@${record.occurrence}` : ''}${nth === 0 ? '' : `-${nth + 1}`}`,
          title: hidden ? 'LifeSnap' : record.title,
          body: hidden ? t('Você tem um lembrete. Toque para ver.') : reminderBody(record, when),
          data: record.occurrence ? { recordId: record.id, date: record.occurrence } : { recordId: record.id },
          android: { channelId: CHANNEL_ID, smallIcon: 'ic_launcher', pressAction: { id: 'default' }, actions: reminderActions(record, hidden) },
          ...(Platform.OS === 'ios' ? { ios: { categoryId: categoryId(reminderActions(record, hidden)) } } : {}),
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
