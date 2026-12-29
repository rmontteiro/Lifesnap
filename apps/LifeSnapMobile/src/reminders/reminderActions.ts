import notifee, { AlarmType, TriggerType, type Notification } from 'react-native-notify-kit';
import { notifyFamilyChanged } from '../family/familyStore';
import { getLocalRecord, setOccurrenceDone, setRecordDone } from '../records/localRecords';
import { copyBarcode } from '../share/copyBarcode';
import { LATER_MINUTES, LATER_PREFIX } from './reminders';

/** What the buttons of a reminder do. Never throws: nobody is there to read an error. */
export async function runReminderAction(action: string, notification: Notification | undefined, now = Date.now()): Promise<void> {
  const data = notification?.data;
  const id = typeof data?.recordId === 'string' ? data.recordId : '';
  if (!notification || !id) return;
  const date = typeof data?.date === 'string' ? data.date : undefined;
  try {
    if (action === 'done') {
      const updated = date ? await setOccurrenceDone(id, date, true) : await setRecordDone(id, true);
      if (updated) {
        // Loaded only here: this file is read at start-up, before Google sign-in is needed.
        const { recordsChanged } = require('../sync/recordsChanged') as typeof import('../sync/recordsChanged');
        recordsChanged();
        // Open screens load their list again.
        notifyFamilyChanged();
      }
    } else if (action === 'later') {
      await notifee.createTriggerNotification(
        { ...notification, id: `${LATER_PREFIX}${id}${date ? `@${date}` : ''}` },
        {
          type: TriggerType.TIMESTAMP,
          timestamp: now + LATER_MINUTES * 60000,
          alarmManager: { type: AlarmType.SET_AND_ALLOW_WHILE_IDLE },
        },
      );
    } else if (action === 'copy') {
      const record = await getLocalRecord(id);
      if (record?.barcode) await copyBarcode(record.barcode);
    }
    if (notification.id) await notifee.cancelDisplayedNotification(notification.id);
  } catch {
    // The reminder stays where it is and the person can still open the record.
  }
}
