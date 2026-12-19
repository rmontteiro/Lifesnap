jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
import AsyncStorage from '@react-native-async-storage/async-storage';
import notifee from 'react-native-notify-kit';
import { rescheduleReminders } from '../src/reminders/reminders';

test('reminders are rebuilt from the saved records, replacing the old ones', async () => {
  (notifee.getTriggerNotificationIds as jest.Mock).mockResolvedValueOnce(['lifesnap-rem-old', 'other-app-id']);
  await AsyncStorage.setItem('lifesnap.records.v1', JSON.stringify([
    { id: 'r1', title: 'Conta de luz', dueDate: '2026-12-20', action: 'Pagar' },
    { id: 'r2', title: 'Sem lembrete', dueDate: '2026-12-20', reminder: 'none' },
    { id: 'r3', title: 'Já paga', dueDate: '2026-12-20', done: true },
  ]));
  const count = await rescheduleReminders(new Date(2026, 11, 16, 10));
  expect(count).toBe(1);
  expect(notifee.cancelTriggerNotifications).toHaveBeenCalledWith(['lifesnap-rem-old']);
  const [notification, trigger] = (notifee.createTriggerNotification as jest.Mock).mock.calls[0];
  expect(notification).toMatchObject({ id: 'lifesnap-rem-r1', title: 'Conta de luz', body: 'Vence em 20/12/2026 · Pagar' });
  expect(trigger.timestamp).toBe(new Date(2026, 11, 19, 9).getTime());
});
