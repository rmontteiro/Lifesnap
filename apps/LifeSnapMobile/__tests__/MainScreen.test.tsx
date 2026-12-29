jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: ({ children }: any) => children, useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 48, left: 0 }) }));
jest.mock('../src/firebase', () => ({ getFirebaseAuth: () => ({ currentUser: { uid: 'me', displayName: 'Robson' } }) }));
jest.mock('../src/auth/googleAccount', () => ({ signOutGoogle: jest.fn() }));
jest.mock('../src/sync/recordsChanged', () => ({ recordsChanged: jest.fn() }));
jest.mock('../src/api', () => ({
  api: {
    getMyFamily: jest.fn().mockResolvedValue({ family: null, canCreate: false, events: [], eventsSince: null }),
    listDocuments: jest.fn().mockResolvedValue({ documents: [] }),
  },
}));
import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import ReactTestRenderer, { act } from 'react-test-renderer';
import MainScreen from '../src/screens/MainScreen';
import { listLocalRecords } from '../src/records/localRecords';

const texts = (r: ReactTestRenderer.ReactTestRenderer) =>
  r.root.findAll(n => typeof n.props.children === 'string' || Array.isArray(n.props.children))
    .map(n => [].concat(n.props.children).filter(c => typeof c === 'string').join('')).join(' | ');

const press = async (r: ReactTestRenderer.ReactTestRenderer, label: string) => {
  const n = r.root.findAll(x => x.props.accessibilityLabel === label && typeof x.props.onPress === 'function')[0];
  await act(async () => { await n.props.onPress(); });
};

test('opens on "Hoje", with tabs and a camera button for every way of adding', async () => {
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => { r = ReactTestRenderer.create(<MainScreen navigation={{ navigate: jest.fn(), setParams: jest.fn() }} route={{}} />); });
  expect(texts(r)).toContain('Sua agenda começa com um papel.');
  for (const tab of ['Hoje', 'Agenda', 'Família', 'Mais']) expect(texts(r)).toContain(tab);
  await press(r, 'Novo registro');
  for (const way of ['Foto', 'Áudio', 'Texto', 'Galeria', 'Arquivo', 'Manual']) expect(texts(r)).toContain(way);
  await press(r, 'Agenda');
  expect(texts(r)).toContain('Programação');
  await act(async () => { r.unmount(); });
});

test('a deleted record can be put back with "Desfazer"', async () => {
  const record = { id: 'r1', title: 'Conta de luz', dueDate: '2027-01-10' };
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    r = ReactTestRenderer.create(<MainScreen navigation={{ navigate: jest.fn(), setParams: jest.fn() }} route={{ params: { undo: record } }} />);
  });
  expect(texts(r)).toContain('“Conta de luz” excluído');
  const undo = r.root.findAll(n => typeof n.props.onPress === 'function' && texts({ root: n } as any).split(' | ').filter(Boolean).every(t => t === 'Desfazer'))[0];
  await act(async () => { await undo.props.onPress(); });
  expect((await listLocalRecords()).map(x => x.id)).toEqual(['r1']);
  await AsyncStorage.clear();
  await act(async () => { r.unmount(); });
});
