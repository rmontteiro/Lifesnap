jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('../src/api', () => ({ api: { reportUsage: jest.fn().mockResolvedValue({ saved: true }) } }));
jest.mock('../src/auth/session', () => ({ ensureAiUser: jest.fn().mockResolvedValue('me') }));
jest.mock('../src/firebase', () => ({ getFirebaseAuth: () => ({ currentUser: { uid: 'me' } }) }));

import AsyncStorage from '@react-native-async-storage/async-storage';
import { api } from '../src/api';
import { ensureAiUser } from '../src/auth/session';
import { markUsage, setUsageConsent, usageConsent } from '../src/usage/usage';

const report = api.reportUsage as jest.Mock;
const day = (n: number) => new Date(2027, 0, n, 10);

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
});

test('nothing leaves the phone, and no account is created, without the answer "yes"', async () => {
  await markUsage('open', day(1));
  await markUsage('read', day(1));
  await setUsageConsent(false, day(1));
  await markUsage('save', day(2));
  expect(report).not.toHaveBeenCalled();
  expect(ensureAiUser).not.toHaveBeenCalled();
  expect(await usageConsent()).toBe(false);
});

test('after "yes" only days are sent, once per change; turning off erases them', async () => {
  await markUsage('open', day(1));
  await markUsage('read', day(1));
  await setUsageConsent(true, day(1));
  expect(report).toHaveBeenLastCalledWith(
    expect.objectContaining({ firstDay: '2027-01-01', days: ['2027-01-01'], readDay: '2027-01-01', saveDay: null, inFamily: false }),
  );
  await markUsage('open', day(1));
  expect(report).toHaveBeenCalledTimes(1);
  await markUsage('open', day(2));
  expect(report).toHaveBeenLastCalledWith(expect.objectContaining({ days: ['2027-01-01', '2027-01-02'] }));
  await setUsageConsent(false, day(2));
  expect(report).toHaveBeenLastCalledWith({ erase: true });
});
