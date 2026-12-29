import { conflictsWith, endOf, isBusy, kindOf, momentOf, movedEnd, scheduleLabel } from '../src/agenda/schedule';
import { groupEventsByDate, overdueEvents, recordsToAgendaEvents, timeRange } from '../src/agenda/agendaLogic';
import { reminderTime, reminderTimes } from '../src/reminders/reminderLogic';

const timed = { id: 'a', title: 'Natação', dueDate: '2027-01-11', dueTime: '15:00', endTime: '16:00' };

test('records from before the end existed: with a time they are instants, without it whole days', () => {
  expect(kindOf({ dueDate: '2027-01-11', dueTime: '08:10' })).toBe('instant');
  expect(kindOf({ dueDate: '2027-01-11', dueTime: null })).toBe('allDay');
  expect(kindOf(timed)).toBe('timed');
});

test('moving the start keeps the duration, also across midnight and over several days', () => {
  expect(movedEnd(timed, '2027-01-12', '23:30')).toEqual({ endDate: '2027-01-13', endTime: '00:30' });
  expect(movedEnd({ dueDate: '2027-01-30', endDate: '2027-02-01' }, '2027-03-01', null)).toEqual({ endDate: '2027-03-03', endTime: null });
  expect(movedEnd({ dueDate: '2027-01-11', dueTime: '08:00' }, '2027-01-12', '09:00')).toEqual({ endDate: null, endTime: null });
  expect(movedEnd(timed, '2027-01-12', null)).toEqual({ endDate: null, endTime: null });
});

test('the end is never before the start', () => {
  expect(endOf({ ...timed, endTime: '14:00' })).toEqual({ date: '2027-01-11', time: '15:00' });
  expect(endOf({ ...timed, endDate: '2027-01-01' }).date).toBe('2027-01-11');
});

test('a time written in another zone is converted to the right moment', () => {
  expect(momentOf('2027-01-11', '12:00', 'America/Sao_Paulo').toISOString()).toBe('2027-01-11T15:00:00.000Z');
  expect(momentOf('2027-07-11', '12:00', 'Europe/Lisbon').toISOString()).toBe('2027-07-11T11:00:00.000Z');
});

test('labels for each kind', () => {
  const today = new Date(2027, 0, 11);
  expect(scheduleLabel(timed, today)).toBe('Hoje · 15:00 às 16:00');
  expect(scheduleLabel({ dueDate: '2027-01-11', dueTime: '08:10' }, today)).toBe('Hoje às 08:10');
  expect(scheduleLabel({ dueDate: '2027-01-11' }, today)).toBe('Hoje · dia inteiro');
  expect(scheduleLabel({ ...timed, endDate: '2027-01-12' }, today)).toBe('Hoje 15:00 até Amanhã 16:00');
});

test('only busy items conflict; touching ends do not', () => {
  const others = [
    { id: 'b', title: 'Encostado', dueDate: '2027-01-11', dueTime: '16:00', endTime: '17:00' },
    { id: 'c', title: 'Conta', category: 'bill', dueDate: '2027-01-11' },
    { id: 'd', title: 'Meio', dueDate: '2027-01-11', dueTime: '15:30', endTime: '15:45' },
    { id: 'e', title: 'Remédio', dueDate: '2027-01-11', dueTime: '15:10' },
    { id: 'f', title: 'Viagem', dueDate: '2027-01-10', endDate: '2027-01-12', busy: true },
  ];
  expect(conflictsWith(timed, others).map(o => o.id)).toEqual(['d', 'f']);
  expect(isBusy({ dueDate: '2027-01-11', dueTime: '15:10' })).toBe(false);
  expect(conflictsWith({ ...timed, busy: false }, others)).toEqual([]);
});

test('an event of several days shows on each day and is late only after its last one', () => {
  const { dated } = recordsToAgendaEvents([{ ...timed, endDate: '2027-01-13' }]);
  const grouped = groupEventsByDate(dated, ['2027-01-11', '2027-01-12', '2027-01-13', '2027-01-14']);
  expect(Object.values(grouped).map(list => list.length)).toEqual([1, 1, 1, 0]);
  expect(['2027-01-11', '2027-01-12', '2027-01-13'].map(d => timeRange(dated[0], d))).toEqual(['a partir de 15:00', 'o dia todo', 'até 16:00']);
  expect(overdueEvents(dated, new Date(2027, 0, 13))).toHaveLength(0);
  expect(overdueEvents(dated, new Date(2027, 0, 14))).toHaveLength(1);
});

test('several notifications, each so long before; the single old choice still works', () => {
  const now = new Date(2027, 0, 1);
  const record = { ...timed, alerts: [{ amount: 30, unit: 'min' as const }, { amount: 1, unit: 'day' as const }, { amount: 2, unit: 'hour' as const }] };
  expect(reminderTimes(record, now)).toEqual([new Date(2027, 0, 10, 15), new Date(2027, 0, 11, 13), new Date(2027, 0, 11, 14, 30)]);
  expect(reminderTime({ ...timed, alerts: [] }, now)).toBeNull();
  expect(reminderTime({ dueDate: '2027-01-11', alerts: [{ amount: 1, unit: 'week', at: '09:00' }] }, now)).toEqual(new Date(2027, 0, 4, 9));
  expect(reminderTime(timed, now)).toEqual(new Date(2027, 0, 11, 14));
});
