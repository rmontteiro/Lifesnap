jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: ({ children }: any) => children, useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('../src/family/familySync', () => ({ syncFamily: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/firebase', () => ({ getFirebaseAuth: () => ({ currentUser: { uid: 'me' } }) }));
jest.mock('../src/api', () => ({
  api: { getViewers: jest.fn(), createViewerCode: jest.fn(), getViewing: jest.fn(), acceptViewerCode: jest.fn(), getViewedAgenda: jest.fn() },
}));
import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { api } from '../src/api';
import ViewersScreen from '../src/screens/ViewersScreen';
import ViewingScreen from '../src/screens/ViewingScreen';
import { periodOf } from '../src/ui/PeriodPicker';

const mocked = api as unknown as Record<string, jest.Mock>;
type R = ReactTestRenderer.ReactTestRenderer;
const texts = (node: any): string =>
  node.findAll((n: any) => typeof n.props.children === 'string').map((n: any) => n.props.children).join(' | ');
const press = (r: R, label: string) => act(async () => {
  await r.root.findAll(n => typeof n.props.onPress === 'function' && [...new Set(texts(n).split(' | '))].join(' | ') === label)[0].props.onPress();
});
const render = async (element: React.ReactElement) => {
  let r!: R;
  await act(async () => { r = ReactTestRenderer.create(element); });
  return r;
};

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
});

test('days include the whole last day, and a period that ended is refused', () => {
  const draft = { mode: 'days' as const, fromDate: '2027-01-04', toDate: '2027-01-04', fromTime: '08:00', toTime: '18:00' };
  const period = periodOf(draft, new Date(2027, 0, 1))!;
  expect(period.to! - period.from!).toBe(864e5);
  expect(periodOf(draft, new Date(2027, 0, 6))).toBeNull();
  expect(periodOf({ ...draft, mode: 'always' })).toEqual({ from: null, to: null });
});

test('who manages chooses members, level and period before getting the code', async () => {
  await AsyncStorage.setItem('lifesnap.family.v1', JSON.stringify({
    uid: 'me', records: [], pushed: {},
    info: { fid: 'f', role: 'owner', members: [{ uid: 'me', displayName: 'Eu' }, { uid: 'ana', displayName: 'Ana' }] },
  }));
  mocked.getViewers.mockResolvedValue({ viewers: [] });
  mocked.createViewerCode.mockResolvedValue({ viewerId: 'v', code: 'AAAA-BBBB-CCCC', expiresAt: Date.now() });
  const r = await render(<ViewersScreen />);
  await press(r, 'Ana');
  expect(texts(r.root)).toContain('ainda falta autorizar');
  await press(r, 'Sem prazo');
  await press(r, 'Criar convite');
  expect(mocked.createViewerCode).toHaveBeenCalledWith(['ana'], 'busy', { from: null, to: null });
  expect(texts(r.root)).toContain('AAAA-BBBB-CCCC');
  await act(async () => { r.unmount(); });
});

test('a viewer types the code and reads the agenda', async () => {
  mocked.getViewing.mockResolvedValue({ viewing: [] });
  mocked.acceptViewerCode.mockResolvedValue({ viewingId: 'f_v' });
  const from = new Date(2027, 0, 4, 9).getTime();
  mocked.getViewedAgenda.mockResolvedValue({
    familyOf: 'Robson', level: 'details', from: null, to: null, members: [{ name: 'Ana', authorized: true }],
    items: [{ who: [0], from, to: from + 36e5, title: 'Dentista' }, { who: [0], from: from + 72e5, to: from + 108e5 }],
  });
  const r = await render(<ViewingScreen />);
  await act(async () => { r.root.findAll(n => n.props.accessibilityLabel === 'Código do convite' && n.props.onChangeText)[0].props.onChangeText('aaaa'); });
  await press(r, 'Acompanhar');
  expect(mocked.acceptViewerCode).toHaveBeenCalledWith('aaaa');
  expect(texts(r.root)).toContain('Dentista');
  expect(texts(r.root)).toContain('Ocupado');
  expect(texts(r.root)).toContain('09:00 às 10:00 · Ana');
  await act(async () => { r.unmount(); });
});
