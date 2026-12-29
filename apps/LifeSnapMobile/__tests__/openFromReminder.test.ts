jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
import { EventType } from 'react-native-notify-kit';
import { onReminderEvent, setRecordOpener } from '../src/reminders/openFromReminder';

const event = (type: number, recordId?: string): any => ({ type, detail: { notification: { data: { recordId } } } });

test('tapping a reminder opens its record; other events do nothing', () => {
  const open = jest.fn();
  const stop = setRecordOpener(open);
  onReminderEvent(event(EventType.DELIVERED, 'r1'));
  onReminderEvent(event(EventType.PRESS));
  expect(open).not.toHaveBeenCalled();
  onReminderEvent(event(EventType.PRESS, 'r1'));
  expect(open).toHaveBeenCalledWith('r1');
  stop();
});

test('a tap that arrives before the app is ready is kept and delivered once', () => {
  onReminderEvent(event(EventType.PRESS, 'r2'));
  const open = jest.fn();
  setRecordOpener(open)();
  expect(open).toHaveBeenCalledWith('r2');
  const later = jest.fn();
  setRecordOpener(later)();
  expect(later).not.toHaveBeenCalled();
});
