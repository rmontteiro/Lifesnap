jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
import AsyncStorage from '@react-native-async-storage/async-storage';
import { originalSchedule, rescheduleProblem, rescheduleStart } from '../src/agenda/reschedule';
import { deleteRecordNote, getLocalRecord, rescheduleRecord, saveConfirmedRecord, saveRecordNote } from '../src/records/localRecords';

const now = new Date(2026, 11, 28, 14, 30);
const old = { id: 'r1', title: 'Dentista', dueDate: '2026-12-20', dueTime: '15:00', source: 'text' };

beforeEach(() => AsyncStorage.setItem('lifesnap.records.v1', JSON.stringify([old])));

test('the choice starts today for a late record and on its own date otherwise', () => {
  expect(rescheduleStart(old, now)).toEqual({ date: '2026-12-28', time: '15:00' });
  expect(rescheduleStart({ dueDate: '2027-01-05' }, now)).toEqual({ date: '2027-01-05', time: null });
});

test('only a different moment from now on can be confirmed', () => {
  const future = { dueDate: '2026-12-30', dueTime: '10:00' };
  expect(rescheduleProblem(future, '2026-12-30', '10:00', now)).toMatch(/diferente/);
  expect(rescheduleProblem(future, '2026-12-27', '10:00', now)).toMatch(/a partir de hoje/);
  expect(rescheduleProblem(future, '2026-12-28', '14:30', now)).toMatch(/já passou/);
  expect(rescheduleProblem(future, '2026-12-28', '14:45', now)).toBeNull();
  expect(rescheduleProblem(future, '2026-12-28', null, now)).toBeNull();
  expect(rescheduleProblem(future, '2026-12-30', '11:00', now)).toBeNull();
});

test('each move keeps the previous date, and the first one is the original', async () => {
  expect(originalSchedule({})).toBeNull();
  await rescheduleRecord('r1', '2026-12-29', '09:00', now);
  const moved = await rescheduleRecord('r1', '2027-01-04', null, now);
  expect(moved).toMatchObject({ dueDate: '2027-01-04', dueTime: null });
  expect(moved?.reschedules?.map((m) => [m.fromDate, m.fromTime])).toEqual([['2026-12-20', '15:00'], ['2026-12-29', '09:00']]);
  expect(originalSchedule(moved!)).toBe('20/12/2026 às 15:00 · reagendado 2 vezes');
  expect(await rescheduleRecord('gone', '2027-01-04', null)).toBeNull();
});

test('notes can be added, changed and deleted, and survive editing the record', async () => {
  await saveRecordNote('r1', ' Clínica fechada ', undefined, now);
  const two = await saveRecordNote('r1', 'Levar exames', undefined, new Date(now.getTime() + 1));
  const [first, second] = two!.notes!;
  expect(first).toEqual({ id: expect.any(String), text: 'Clínica fechada', createdAt: now.toISOString() });
  await saveRecordNote('r1', 'Levar exames e receita', second.id, now);
  await deleteRecordNote('r1', first.id);
  await rescheduleRecord('r1', '2027-01-04', null, now);

  const low = (value: unknown) => ({ value, uncertainty: 'low' });
  const missing = { value: null, uncertainty: 'missing' };
  await saveConfirmedRecord({
    id: 'r1', source: 'text', reviewedUncertainFields: [], assigneeUid: 'u', confirmedBy: 'u',
    extraction: { schemaVersion: 1, category: low('other'), title: low('Dentista da Ana'), dueDate: low('2027-01-04'), amountMinor: missing, currency: missing, assigneeHint: missing, action: missing } as any,
  });
  const saved = await getLocalRecord('r1');
  expect(saved?.title).toBe('Dentista da Ana');
  expect(saved?.notes?.map((n) => n.text)).toEqual(['Levar exames e receita']);
  expect(saved?.reschedules).toHaveLength(1);
});
