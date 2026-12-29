jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: ({ children }: any) => children, useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('../src/api', () => ({ api: { findFamilyTime: jest.fn() } }));
import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { addDays, toDateIso } from '../src/agenda/agendaLogic';
import { busyBlocks, searchWindows, slotSchedule } from '../src/agenda/availability';
import { momentOf } from '../src/agenda/schedule';
import { api } from '../src/api';
import type { FamilyState } from '../src/family/familyStore';
import type { LocalRecord } from '../src/records/localRecords';
import { FindTime } from '../src/ui/FindTime';

const tomorrow = toDateIso(addDays(new Date(), 1));
const at = (time: string) => momentOf(tomorrow, time).getTime();
const record = (id: string, from: string, to: string, extra: Partial<LocalRecord> = {}) =>
  ({ id, title: id, dueDate: tomorrow, dueTime: from, endDate: tomorrow, endTime: to, source: 'manual', ...extra }) as LocalRecord;

const owner = { uid: 'me', members: ['me', 'ana'] };

test('busy times follow who takes part and leave "Só eu" out of what is sent', () => {
  const records = [
    record('mine', '09:00', '10:00'),
    record('secret', '11:00', '12:00', { visibility: 'private' }),
    record('hers', '13:00', '14:00', { assigneeUid: 'ana' }),
    record('invited', '15:00', '16:00', { assigneeUid: 'ana', participants: ['me'] }),
    record('free', '17:00', '18:00', { busy: false }),
  ];
  const sent = busyBlocks(records, 'me', owner, new Date(), false);
  expect(sent).toEqual([{ from: at('09:00'), to: at('10:00') }, { from: at('15:00'), to: at('16:00') }]);
  expect(busyBlocks(records, 'me', owner, new Date(), true)).toHaveLength(3);
  expect(busyBlocks(records, 'me', { ...owner, responses: () => ({ me: 'no' }) }, new Date(), false)).toHaveLength(1);
});

test('search windows are one per day, or one between two moments', () => {
  const period = { mode: 'days' as const, fromDate: tomorrow, toDate: toDateIso(addDays(new Date(), 3)), fromTime: '08:00', toTime: '12:00' };
  expect(searchWindows(period, new Date())).toHaveLength(3);
  expect(searchWindows({ ...period, mode: 'hours' }, new Date())).toHaveLength(1);
  expect(slotSchedule({ from: at('23:30'), to: at('23:30') + 36e5 })).toMatchObject({ dueDate: tomorrow, dueTime: '23:30', endTime: '00:30' });
});

type R = ReactTestRenderer.ReactTestRenderer;
const texts = (node: any): string =>
  node.findAll((n: any) => typeof n.props.children === 'string').map((n: any) => n.props.children).join(' | ');
const press = (r: R, match: (label: string) => boolean) => act(async () => {
  await r.root.findAll(n => typeof n.props.onPress === 'function' && match(n.props.accessibilityLabel ?? [...new Set(texts(n).split(' | '))].join(' | ')))[0].props.onPress();
});
const render = async (family: FamilyState | null, onUse: jest.Mock) => {
  let r!: R;
  await act(async () => { r = ReactTestRenderer.create(<FindTime family={family} onUse={onUse} onClose={jest.fn()} />); });
  return r;
};

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
});

test('alone, the search runs on the phone and fills the event with a free time', async () => {
  const onUse = jest.fn();
  const r = await render(null, onUse);
  await press(r, t => t === 'Procurar horários');
  expect(api.findFamilyTime).not.toHaveBeenCalled();
  await press(r, t => t.startsWith('Usar '));
  expect(onUse).toHaveBeenCalledWith(expect.objectContaining({ dueTime: expect.any(String), endTime: expect.any(String), participants: [] }));
  await act(async () => { r.unmount(); });
});

test('with the family, the server searches and missing authorization is said', async () => {
  const family = {
    uid: 'me', canCreate: false, records: [], pushed: {},
    info: { fid: 'f', role: 'editor', maxMembers: 4, sharedAi: true, members: [{ uid: 'me', role: 'editor', displayName: 'Eu' }, { uid: 'ana', role: 'editor', displayName: 'Ana' }] },
  } as unknown as FamilyState;
  (api.findFamilyTime as jest.Mock).mockResolvedValue({ slots: [], shorter: null, fewestBusy: { from: at('09:00'), to: at('10:00'), busy: ['ana'] }, updatedAt: { ana: null }, ranked: false });
  const r = await render(family, jest.fn());
  await press(r, t => t === 'Ana');
  await press(r, t => t === 'Procurar horários');
  expect(api.findFamilyTime).toHaveBeenCalledWith(expect.objectContaining({ people: ['ana'], minutes: 60 }));
  expect(texts(r.root)).toContain('Ana ainda não autorizou');
  expect(texts(r.root)).toContain('Ocupado: Ana');
  await act(async () => { r.unmount(); });
});
