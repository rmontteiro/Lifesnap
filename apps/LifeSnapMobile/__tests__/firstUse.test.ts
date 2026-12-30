import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeModules } from 'react-native';
import { currentUid, ensureAiUser, hasGoogleAccount, LOCAL_UID } from '../src/auth/session';
import { MAX_TEXT_CHARS } from '../src/capture/recordPayload';
import { aiUnavailable } from '../src/review/reviewStart';
import { headline } from '../src/screens/SummaryScreen';
import { AccountNeededError } from '../src/serverErrors';
import { deviceHash, sharedRecord, sharedWaiting, takeShared } from '../src/share/incoming';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('../src/api', () => ({ api: {} }));
jest.mock('firebase/auth', () => ({}));
const mockAuth: { currentUser: any; authStateReady: () => Promise<void> } = { currentUser: null, authStateReady: async () => undefined };
jest.mock('../src/firebase', () => ({ getFirebaseAuth: () => mockAuth, usingEmulators: () => false }));

beforeEach(async () => {
  mockAuth.currentUser = null;
  await AsyncStorage.clear();
});

test('without an account the phone stands for the person, and there is no Google account', () => {
  expect(currentUid()).toBe(LOCAL_UID);
  expect(hasGoogleAccount()).toBe(false);
  mockAuth.currentUser = { uid: 'anon', isAnonymous: true };
  expect(hasGoogleAccount()).toBe(false);
  mockAuth.currentUser = { uid: 'g', isAnonymous: false };
  expect(hasGoogleAccount()).toBe(true);
});

test('the server is only used with the Google account', async () => {
  await expect(ensureAiUser()).rejects.toBeInstanceOf(AccountNeededError);
  mockAuth.currentUser = { uid: 'anon', isAnonymous: true };
  await expect(ensureAiUser()).rejects.toBeInstanceOf(AccountNeededError);
  mockAuth.currentUser = { uid: 'g', isAnonymous: false };
  await expect(ensureAiUser()).resolves.toBe('g');
  expect(aiUnavailable(new AccountNeededError())).toMatchObject({ reason: 'account', signIn: true });
});

test('the end of the free readings offers the plans and filling by hand', () => {
  const problem = aiUnavailable({ code: 'functions/permission-denied', details: { reason: 'free-limit' } });
  expect(problem).toMatchObject({ reason: 'free-limit', seePlans: true });
  expect(problem.message).toContain('5 leituras grátis');
});

test('what another app shares becomes a record', async () => {
  expect(sharedRecord({ text: ' Reunião dia 15 ', others: 0 })).toEqual({ kind: 'text', text: 'Reunião dia 15' });
  expect(sharedRecord({ text: 'a'.repeat(MAX_TEXT_CHARS + 10), others: 0 })).toMatchObject({ kind: 'text' });
  expect(sharedRecord({ base64: 'AAAA', mimeType: 'application/pdf', others: 0 })).toMatchObject({ kind: 'document' });
  expect(sharedRecord({ base64: 'AAAA', mimeType: 'application/octet-stream', name: 'audio.ogg', others: 0 })).toMatchObject({ kind: 'audio', mimeType: 'audio/ogg' });
  expect(() => sharedRecord({ text: '', others: 0 })).toThrow('Escreva alguma coisa');

  NativeModules.LifeSnapShare = {
    take: jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({ text: 'Dentista amanhã', others: 2 }),
    deviceHash: jest.fn().mockResolvedValue('abc'),
  };
  await expect(takeShared()).resolves.toBeNull();
  await expect(takeShared()).resolves.toEqual({ record: { kind: 'text', text: 'Dentista amanhã' }, others: 2 });
  await expect(deviceHash()).resolves.toBe('abc');
});

test('a share that was only looked at is still there to be opened, once', async () => {
  NativeModules.LifeSnapShare = {
    take: jest.fn().mockResolvedValue(null).mockResolvedValueOnce({ text: 'Dentista amanhã', others: 0 }),
  };
  await expect(sharedWaiting()).resolves.toBe(true);
  await expect(sharedWaiting()).resolves.toBe(true);
  await expect(takeShared()).resolves.toMatchObject({ record: { text: 'Dentista amanhã' } });
  await expect(sharedWaiting()).resolves.toBe(false);
  await expect(takeShared()).resolves.toBeNull();

  (NativeModules.LifeSnapShare.take as jest.Mock).mockRejectedValueOnce(new Error('Arquivo grande demais'));
  await expect(sharedWaiting()).resolves.toBe(true);
  await expect(takeShared()).rejects.toThrow('Arquivo grande demais');
});

test('"Hoje" opens with the day in one sentence', () => {
  const day = (late: number, today: number) =>
    headline({ overdue: Array(late), today: Array(today), nextDays: [], billsOpenMinor: 0, billsPaidMinor: 0, billsOpenCount: 0 });
  expect(day(0, 0)).toBe('Nada para hoje.');
  expect(day(0, 2)).toBe('Você tem 2 compromissos hoje.');
  expect(day(1, 1)).toBe('1 atraso e 1 compromisso hoje.');
  const dentist = { id: 'a', title: 'Dentista', date: '2027-01-05', time: '15:00' };
  const bill = { id: 'b', title: 'Luz', date: '2027-01-02', category: 'bill' };
  const named = { overdue: [bill], today: [dentist], nextDays: [], billsOpenMinor: 0, billsPaidMinor: 0, billsOpenCount: 0 };
  expect(headline(named)).toBe('Dentista às 15h e uma conta atrasada.');
  expect(headline({ ...named, overdue: [] })).toBe('Dentista às 15h.');
});
