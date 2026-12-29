jest.mock('../src/ui/DiscardGuard', () => ({ DiscardGuard: () => null }));
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: ({ children }: any) => children, useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('firebase/auth', () => ({ GoogleAuthProvider: {}, signOut: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/firebase', () => ({
  ensureSignedIn: jest.fn().mockResolvedValue('me'),
  getFirebaseAuth: () => ({ currentUser: { uid: 'me', displayName: 'Robson' } }),
}));
jest.mock('../src/api', () => ({
  api: {
    analyzeRecord: jest.fn().mockRejectedValue(new Error('offline')),
    deleteMyAccount: jest.fn().mockResolvedValue({ deleted: true }),
  },
}));
import React from 'react';
import { Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { signOut } from 'firebase/auth';
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import { api } from '../src/api';
import { getAiConsent, giveAiConsent, hasAiConsent } from '../src/privacy/consent';
import PrivacyScreen from '../src/screens/PrivacyScreen';
import ReviewScreen from '../src/screens/ReviewScreen';

const RECORDS = 'lifesnap.records.v1';
const UPLOADED = 'lifesnap.backup.uploaded.v1';
type R = ReactTestRenderer.ReactTestRenderer;
const byId = (r: R, id: string) => r.root.findAll(n => n.props.testID === id && typeof n.props.onPress === 'function')[0];
const render = async (el: React.ReactElement) => {
  let r!: R;
  await act(async () => { r = ReactTestRenderer.create(el); });
  return r;
};
const review = () =>
  render(<ReviewScreen route={{ params: { did: 'r1', record: { kind: 'text', text: 'Consulta do Pedro' } } }} navigation={{ navigate: jest.fn() }} />);

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
});

test('nothing is sent to the AI until the person agrees, and the choice is remembered', async () => {
  const r = await review();
  expect(api.analyzeRecord).not.toHaveBeenCalled();
  await act(async () => { await byId(r, 'consent-agree').props.onPress(); });
  expect(api.analyzeRecord).toHaveBeenCalledTimes(1);
  expect(await hasAiConsent('me')).toBe(true);
  expect(await hasAiConsent('someone-else')).toBe(false);
  await act(async () => { r.unmount(); });

  const again = await review();
  expect(byId(again, 'consent-agree')).toBeUndefined();
  expect(api.analyzeRecord).toHaveBeenCalledTimes(2);
  await act(async () => { again.unmount(); });
});

test('refusing opens the form to fill by hand, sends nothing and is not saved as consent', async () => {
  const r = await review();
  await act(async () => { byId(r, 'consent-manual').props.onPress(); });
  expect(r.root.findAll(n => n.props.accessibilityLabel === 'Título')[0].props.value).toBe('Consulta do Pedro');
  expect(api.analyzeRecord).not.toHaveBeenCalled();
  expect(await hasAiConsent('me')).toBe(false);
  await act(async () => { r.unmount(); });
});

test('consent to an older text does not count', async () => {
  await AsyncStorage.setItem('lifesnap.aiConsent.me', JSON.stringify({ version: 0, givenAt: '2026-01-01' }));
  expect(await getAiConsent('me')).toBeNull();
});

test('consent can be withdrawn', async () => {
  await giveAiConsent('me');
  const r = await render(<PrivacyScreen />);
  await act(async () => { await byId(r, 'withdraw').props.onPress(); });
  expect(await hasAiConsent('me')).toBe(false);
  await act(async () => { r.unmount(); });
});

async function confirmDelete(r: R) {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  await act(async () => { byId(r, 'delete-account').props.onPress(); });
  expect(api.deleteMyAccount).not.toHaveBeenCalled();
  const confirm = alert.mock.calls[0][2]!.find(b => b.style === 'destructive')!;
  await act(async () => { await confirm.onPress!(); });
  return alert;
}

test.each([[false], [true]])('deleting the account signs out; records are erased only if asked (%s)', async (erase) => {
  await AsyncStorage.setItem(RECORDS, JSON.stringify([{ id: 'a', title: 'Conta', dueDate: '2027-01-10' }]));
  await AsyncStorage.setItem(UPLOADED, JSON.stringify({ a: 'x' }));
  await giveAiConsent('me');
  const r = await render(<PrivacyScreen />);
  if (erase) {
    const toggle = r.root.findAll(n => typeof n.props.onValueChange === 'function' && n.props.accessibilityLabel === 'Apagar também os registros deste celular')[0];
    await act(async () => { toggle.props.onValueChange(true); });
  }
  await confirmDelete(r);
  expect(api.deleteMyAccount).toHaveBeenCalledTimes(1);
  expect((await AsyncStorage.getItem(RECORDS)) === null).toBe(erase);
  expect(await AsyncStorage.getItem(UPLOADED)).toBeNull();
  expect(await hasAiConsent('me')).toBe(false);
  expect(GoogleSignin.revokeAccess).toHaveBeenCalled();
  expect(signOut).toHaveBeenCalled();
  await act(async () => { r.unmount(); });
});

test('if the server fails, the phone keeps everything and the person stays signed in', async () => {
  await AsyncStorage.setItem(RECORDS, '[]');
  (api.deleteMyAccount as jest.Mock).mockRejectedValueOnce(new Error('internal'));
  const r = await render(<PrivacyScreen />);
  const alert = await confirmDelete(r);
  expect(alert).toHaveBeenLastCalledWith('Não foi possível excluir a conta', expect.any(String));
  expect(await AsyncStorage.getItem(RECORDS)).toBe('[]');
  expect(signOut).not.toHaveBeenCalled();
  await act(async () => { r.unmount(); });
});
