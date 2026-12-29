jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('../src/firebase', () => ({ getFirebaseAuth: () => ({ currentUser: { uid: 'me' } }) }));
jest.mock('../src/api', () => ({ api: { setEmailAlerts: jest.fn().mockResolvedValue({ count: 1 }) } }));
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api } from '../src/api';
import { syncEmailAlerts } from '../src/reminders/emailAlerts';

const rec = (id: string, emailAlerts?: boolean) => ({
  id, title: `T ${id}`, dueDate: '2027-01-20', dueTime: '10:00', reminder: 'default', emailAlerts,
  additionalInfo: 'segredo', status: 'confirmed',
});

test('sends only the marked records, only title and line, only when something changes', async () => {
  const now = new Date(2026, 11, 29, 12);
  await AsyncStorage.setItem('lifesnap.records.v1', JSON.stringify([rec('a'), rec('b')]));
  await syncEmailAlerts(now);
  expect(api.setEmailAlerts).not.toHaveBeenCalled();

  await AsyncStorage.setItem('lifesnap.records.v1', JSON.stringify([rec('a', true), rec('b')]));
  await syncEmailAlerts(now);
  await syncEmailAlerts(now);
  expect(api.setEmailAlerts).toHaveBeenCalledTimes(1);
  expect(api.setEmailAlerts).toHaveBeenLastCalledWith([{ at: new Date(2027, 0, 20, 9).getTime(), title: 'T a', body: 'Hoje às 10:00' }]);

  await AsyncStorage.setItem('lifesnap.records.v1', JSON.stringify([rec('a')]));
  await syncEmailAlerts(now);
  expect(api.setEmailAlerts).toHaveBeenLastCalledWith([]);
});
