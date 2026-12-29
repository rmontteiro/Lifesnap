jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
import { Platform } from 'react-native';
import notifee from 'react-native-notify-kit';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { restoreLocalRecord } from '../src/records/localRecords';
import { rescheduleReminders } from '../src/reminders/reminders';

const before = Platform.OS;
beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
  (Platform as { OS: string }).OS = 'ios';
});
afterAll(() => {
  (Platform as { OS: string }).OS = before;
});

test('on the iPhone the buttons are registered and only the nearest 60 reminders are kept', async () => {
  for (let i = 0; i < 80; i++) {
    await restoreLocalRecord({ id: `r${i}`, title: `Conta ${i}`, dueDate: `2030-0${1 + (i % 9)}-10`, category: 'bill' } as any);
  }
  await rescheduleReminders(new Date(2029, 11, 1));
  const scheduled = (notifee.createTriggerNotification as jest.Mock).mock.calls;
  expect(scheduled).toHaveLength(60);
  const [categories] = (notifee.setNotificationCategories as jest.Mock).mock.calls[0];
  expect(categories.map((c: any) => c.id)).toContain(scheduled[0][0].ios.categoryId);
});
