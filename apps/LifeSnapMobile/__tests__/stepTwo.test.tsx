/** Step 2: boleto code, the buttons of a reminder and "Mais tarde". */
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('../src/sync/recordsChanged', () => ({ recordsChanged: jest.fn() }));

import AsyncStorage from '@react-native-async-storage/async-storage';
import notifee from 'react-native-notify-kit';
import { getLocalRecord, saveConfirmedRecord } from '../src/records/localRecords';
import { runReminderAction } from '../src/reminders/reminderActions';
import { reminderActions, rescheduleReminders } from '../src/reminders/reminders';
import { setHideReminderContent } from '../src/reminders/reminderPrivacy';

const field = (value: any) => (value === null ? { value: null, uncertainty: 'missing' as const } : { value, uncertainty: 'low' as const });
const code = '00190500954014481606906809350314337370000000100';
const save = (extra: object = {}) =>
  saveConfirmedRecord({
    id: 'b1',
    source: 'photo',
    extraction: {
      schemaVersion: 1,
      category: field('bill'),
      title: field('Conta de luz'),
      dueDate: field('2099-01-10'),
      amountMinor: field(100),
      currency: field('BRL'),
      assigneeHint: field(null),
      action: field(null),
    },
    reviewedUncertainFields: [],
    assigneeUid: 'me',
    confirmedBy: 'me',
    ...extra,
  });
const titles = (actions: Array<{ title?: string }>) => actions.map((a) => a.title);
const scheduled = () => (notifee.createTriggerNotification as jest.Mock).mock.calls.at(-1)![0];

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
});

test('a boleto reminder can copy the code, be paid or postponed', async () => {
  const record = await save({ barcode: '00190.50095 40144.816069 06809.350314 3 37370000000100' });
  expect(record.barcode).toBe(code);
  expect(titles(reminderActions(record, false))).toEqual(['Copiar código', 'Já paguei', 'Mais tarde']);
  expect(titles(reminderActions({ ...record, repeat: 'FREQ=MONTHLY' }, false))).toEqual(['Já paguei', 'Mais tarde']);
});

test('hidden content leaves no name or amount on the notification', async () => {
  await save({ barcode: code });
  await setHideReminderContent(true);
  await rescheduleReminders();
  expect(scheduled().title).toBe('LifeSnap');
  expect(scheduled().body).not.toContain('2099');
  expect(titles(scheduled().android.actions)).toEqual(['Mais tarde']);
});

test('"Já paguei" marks the record; "Mais tarde" rings again in one hour', async () => {
  await save();
  const notification = { id: 'n1', title: 'Conta de luz', data: { recordId: 'b1' } };
  await runReminderAction('later', notification, 1000);
  expect(notifee.createTriggerNotification).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'lifesnap-later-b1' }),
    expect.objectContaining({ timestamp: 1000 + 3600000 }),
  );
  await runReminderAction('done', notification);
  expect((await getLocalRecord('b1'))!.done).toBe(true);
  expect(notifee.cancelDisplayedNotification).toHaveBeenCalledWith('n1');
  // The postponed one goes away with the record already paid.
  (notifee.getTriggerNotificationIds as jest.Mock).mockResolvedValueOnce(['lifesnap-later-b1']);
  await rescheduleReminders();
  expect(notifee.cancelTriggerNotifications).toHaveBeenCalledWith(['lifesnap-later-b1']);
});
