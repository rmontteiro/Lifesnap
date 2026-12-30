jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: ({ children }: any) => children,
  useSafeAreaInsets: () => ({ top: 24, right: 0, bottom: 24, left: 0 }),
}));
jest.mock('@react-navigation/native', () => {
  const { useEffect, useRef } = require('react');
  return {
    DefaultTheme: { colors: {} },
    StackActions: { push: (name: string, params: any) => ({ name, params }) },
    createNavigationContainerRef: () => mockNavigation,
    NavigationContainer: ({ children, onReady }: any) => {
      const ready = useRef(onReady);
      useEffect(() => ready.current(), []);
      return children;
    },
  };
});
jest.mock('@react-navigation/native-stack', () => ({
  createNativeStackNavigator: () => ({ Navigator: () => 'MENUS DO APP', Screen: () => null }),
}));
jest.mock('firebase/auth', () => ({ signInAnonymously: jest.fn() }));
jest.mock('../src/firebase', () => ({ getFirebaseAuth: () => ({}), usingEmulators: () => false }));
jest.mock('../src/auth/useAuthUser', () => ({ useAuthUser: () => mockUseUser() }));
jest.mock('../src/auth/googleAccount', () => {
  class GoogleSignInError extends Error {
    reason: string;
    constructor(reason: string, message: string) { super(message); this.reason = reason; }
  }
  return { GoogleSignInError, signInWithGoogle: jest.fn(), signOutGoogle: jest.fn().mockResolvedValue(undefined) };
});
jest.mock('../src/family/familySync', () => ({ syncFamily: jest.fn().mockResolvedValue(undefined), forgetFamily: jest.fn() }));
jest.mock('../src/attachments/attachments', () => ({ cleanupAttachments: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/reminders/emailAlerts', () => ({ syncEmailAlerts: jest.fn() }));
jest.mock('../src/reminders/reminders', () => ({ rescheduleReminders: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/reminders/openFromReminder', () => ({ setRecordOpener: () => () => undefined, reminderWaiting: () => mockReminder() }));
jest.mock('../src/widget/widgetTask', () => ({ refreshWidget: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/usage/usage', () => ({ markUsage: jest.fn() }));
for (const name of ['Main', 'Detail', 'Review', 'Note', 'Backup', 'Subscription', 'Capture', 'Privacy', 'Viewers', 'Viewing', 'SignIn', 'Example']) {
  jest.doMock(`../src/screens/${name}Screen`, () => ({ __esModule: true, default: () => null }));
}
import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Alert, NativeModules } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { GoogleSignInError, signInWithGoogle, signOutGoogle } from '../src/auth/googleAccount';

const mockNavigation = { isReady: () => true, getCurrentRoute: () => ({ name: 'Main' }), dispatch: jest.fn(), navigate: jest.fn() };
const mockReminder = jest.fn();
let mockUser: any;
let mockSetUser: (u: any) => void;
const mockUseUser = () => {
  const [user, setUser] = require('react').useState(mockUser);
  mockSetUser = setUser;
  return { loading: false, user, error: null };
};
// After the mocks above, which are not hoisted.
const App = require('../App').default;

const MARINA = { uid: 'm', isAnonymous: false, displayName: 'Marina Alves', email: 'marina@exemplo.com' };
const take = jest.fn();
let build = 30;
let r: ReactTestRenderer.ReactTestRenderer;

const shown = () => JSON.stringify(r.toJSON());
const open = async (user: any = null) => {
  mockUser = user;
  await act(async () => { r = ReactTestRenderer.create(<App />); });
};
const close = () => act(async () => { r.unmount(); });
const press = async (text: string) => {
  const target = r.root.findAll((n) => typeof n.props.onPress === 'function' && n.findAll((c) => c.props.children === text).length > 0).pop()!;
  await act(async () => { await target.props.onPress(); });
};

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
  build = 30;
  take.mockResolvedValue(null);
  mockReminder.mockResolvedValue(false);
  NativeModules.LifeSnapShare = { take, version: async () => String(build) };
});
afterEach(close);

test('first installation: no menus until the person signs in with Google, and then never the news', async () => {
  (signInWithGoogle as jest.Mock).mockImplementation(async () => mockSetUser(MARINA));
  await open();
  expect(shown()).toContain('Seus papéis viram agenda');
  expect(shown()).not.toContain('MENUS DO APP');
  expect(shown()).not.toContain('sem conta');
  await press('Continuar com o Google');
  expect(shown()).toContain('MENUS DO APP');
  await close();
  await open(MARINA);
  expect(shown()).toContain('MENUS DO APP');
});

test('an anonymous account of an old version also has to sign in, and is told about the update', async () => {
  await AsyncStorage.setItem('lifesnap.welcomed', '1');
  await open({ uid: 'a', isAnonymous: true });
  expect(shown()).toContain('O LifeSnap foi atualizado');
  expect(shown()).toContain('Continuar com o Google');
  expect(shown()).not.toContain('MENUS DO APP');
});

test('after each update, who is signed in sees the news once and continues with one tap', async () => {
  await open(MARINA);
  expect(shown()).toContain('Olá de novo, Marina');
  expect(shown()).toContain('marina@exemplo.com');
  await press('Continuar como Marina');
  expect(shown()).toContain('MENUS DO APP');
  await close();
  await open(MARINA);
  expect(shown()).toContain('MENUS DO APP');
  await close();
  build = 31;
  await open(MARINA);
  expect(shown()).toContain('Olá de novo, Marina');
});

test('a share or a reminder opens at once, and the news wait for the next opening', async () => {
  take.mockResolvedValueOnce({ text: 'Dentista amanhã', others: 0 });
  await open(MARINA);
  expect(shown()).toContain('MENUS DO APP');
  expect(mockNavigation.dispatch).toHaveBeenCalledWith(expect.objectContaining({ name: 'Review' }));
  await close();
  mockReminder.mockResolvedValueOnce(true);
  await open(MARINA);
  expect(shown()).toContain('MENUS DO APP');
  await close();
  await open(MARINA);
  expect(shown()).toContain('Olá de novo, Marina');
});

test('what was shared before signing in opens right after it', async () => {
  take.mockResolvedValueOnce({ text: 'Dentista amanhã', others: 0 });
  await open();
  expect(shown()).toContain('Continuar com o Google');
  expect(mockNavigation.dispatch).not.toHaveBeenCalled();
  await act(async () => { mockSetUser(MARINA); });
  expect(mockNavigation.dispatch).toHaveBeenCalledWith(expect.objectContaining({ name: 'Review' }));
});

test('no internet is explained and can be tried again; closing the Google window says nothing', async () => {
  const fails = (reason: any, text: string) => (signInWithGoogle as jest.Mock).mockRejectedValueOnce(new GoogleSignInError(reason, text));
  await open();
  fails('cancelled', 'Login cancelado.');
  await press('Continuar com o Google');
  expect(shown()).not.toContain('Login cancelado.');
  fails('offline', 'Sem internet');
  await press('Continuar com o Google');
  expect(shown()).toContain('Sem internet');
  expect(shown()).toContain('Tentar de novo com o Google');
});

test('"Usar outra conta" asks first, and signing out brings the entry screen back', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  await open(MARINA);
  await press('Usar outra conta');
  expect(signOutGoogle).not.toHaveBeenCalled();
  await act(async () => { alert.mock.calls[0][2]![1].onPress!(); });
  expect(signOutGoogle).toHaveBeenCalled();
  await act(async () => { mockSetUser(null); });
  expect(shown()).toContain('Continuar com o Google');
});
