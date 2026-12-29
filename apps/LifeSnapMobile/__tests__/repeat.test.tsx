jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: ({ children }: any) => children, useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ dispatch: jest.fn() }), usePreventRemove: jest.fn() }));
jest.mock('../src/firebase', () => ({ ensureSignedIn: jest.fn().mockResolvedValue('me'), getFirebaseAuth: () => ({ currentUser: null }) }));
jest.mock('../src/sync/recordsChanged', () => ({ recordsChanged: jest.fn() }));
jest.mock('../src/api', () => ({ api: {} }));
import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { recordsToAgendaEvents } from '../src/agenda/agendaLogic';
import { describeRule, movedRule, repeatChoices } from '../src/agenda/repeatLabels';
import { listLocalRecords } from '../src/records/localRecords';
import DetailScreen from '../src/screens/DetailScreen';
import ReviewScreen from '../src/screens/ReviewScreen';

type R = ReactTestRenderer.ReactTestRenderer;
const texts = (r: { root: any }): string =>
  r.root.findAll((n: any) => typeof n.props.children === 'string').map((n: any) => n.props.children).join(' | ');
const button = (r: R, label: string) =>
  r.root.findAll(n => typeof n.props.onPress === 'function' && texts({ root: n }).split(' | ').every(t => t === label))[0];
const press = (r: R, label: string) => act(async () => { await button(r, label).props.onPress(); });

const series = { id: 's1', title: 'Natação', dueDate: '2027-01-04', dueTime: '18:00', endDate: '2027-01-04', endTime: '19:00', source: 'text', repeat: 'FREQ=WEEKLY' };
const window = { from: '2027-01-01', to: '2027-01-31' };
const dates = async () => recordsToAgendaEvents(await listLocalRecords(), window).dated.map(e => e.date).sort();

async function open(date: string) {
  const navigate = jest.fn();
  let r!: R;
  await act(async () => { r = ReactTestRenderer.create(<DetailScreen route={{ params: { id: 's1', date } }} navigation={{ navigate }} />); });
  return { r, navigate };
}

beforeEach(async () => {
  await AsyncStorage.clear();
  await AsyncStorage.setItem('lifesnap.records.v1', JSON.stringify([series]));
});

test('rules are described in Portuguese and follow a new start date', () => {
  expect(describeRule('FREQ=WEEKLY', '2027-01-04')).toBe('Semanal: segunda-feira');
  expect(describeRule('FREQ=MONTHLY;BYDAY=1MO', '2027-01-04')).toBe('Mensal na primeira segunda-feira');
  expect(describeRule('FREQ=DAILY;INTERVAL=2;COUNT=5', '2027-01-04')).toBe('A cada 2 dias, 5 vezes');
  expect(movedRule('FREQ=WEEKLY;BYDAY=MO', '2027-01-04', '2027-01-05')).toBe('FREQ=WEEKLY;BYDAY=TU');
  expect(repeatChoices('2027-01-31').map(c => c.value)).toContain('FREQ=MONTHLY;BYMONTHDAY=-1');
});

test('"Marcar como feito" marks only the date that is open', async () => {
  const { r } = await open('2027-01-11');
  await press(r, 'Marcar como feito');
  const events = recordsToAgendaEvents(await listLocalRecords(), window).dated;
  expect(events.filter(e => e.done).map(e => e.date)).toEqual(['2027-01-11']);
  await act(async () => { r.unmount(); });
});

test.each([
  ['Só este evento', ['2027-01-04', '2027-01-18', '2027-01-25']],
  ['Este e os seguintes', ['2027-01-04']],
  ['Todos', []],
])('Excluir "%s"', async (choice, left) => {
  const { r, navigate } = await open('2027-01-11');
  await press(r, 'Excluir');
  await press(r, choice);
  expect(await dates()).toEqual(left);
  expect(navigate.mock.calls[0][1]).toEqual({ undo: series });
  await act(async () => { r.unmount(); });
});

test('Editar asks what the change applies to', async () => {
  const { r, navigate } = await open('2027-01-11');
  await press(r, 'Editar');
  await press(r, 'Este e os seguintes');
  expect(navigate).toHaveBeenCalledWith('Review', { editId: 's1', date: '2027-01-11', scope: 'following' });
  await act(async () => { r.unmount(); });
});

test('saving "Só este evento" leaves the series and makes a record of that date', async () => {
  let r!: R;
  await act(async () => {
    r = ReactTestRenderer.create(<ReviewScreen route={{ params: { editId: 's1', date: '2027-01-11', scope: 'one' } }} navigation={{ navigate: jest.fn(), goBack: jest.fn() }} />);
  });
  await press(r, 'Salvar');
  const saved = await listLocalRecords();
  expect(saved.map(x => [x.id, x.dueDate, x.seriesId, x.repeat ?? null])).toEqual(expect.arrayContaining([
    ['s1-20270111', '2027-01-11', 's1', null],
    ['s1', '2027-01-04', undefined, 'FREQ=WEEKLY'],
  ]));
  expect(await dates()).toEqual(['2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25']);
  await act(async () => { r.unmount(); });
});

test('saving "Este e os seguintes" ends the old series the day before', async () => {
  let r!: R;
  await act(async () => {
    r = ReactTestRenderer.create(<ReviewScreen route={{ params: { editId: 's1', date: '2027-01-18', scope: 'following' } }} navigation={{ navigate: jest.fn(), goBack: jest.fn() }} />);
  });
  await press(r, 'Salvar');
  const saved = await listLocalRecords();
  expect(saved.find(x => x.id === 's1')!.repeat).toBe('FREQ=WEEKLY;UNTIL=20270117');
  expect(saved.find(x => x.id === 's1-20270118')).toMatchObject({ dueDate: '2027-01-18', repeat: 'FREQ=WEEKLY' });
  expect(await dates()).toEqual(['2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25']);
  await act(async () => { r.unmount(); });
});
