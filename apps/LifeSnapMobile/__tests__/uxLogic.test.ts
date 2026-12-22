import {
  amountInput,
  monthMatrix,
  overdueEvents,
  parseAmount,
  quickDates,
  recordsToAgendaEvents,
  scheduleDays,
  fieldDateLabel,
  shortDateLabel,
} from '../src/agenda/agendaLogic';
import { reminderBody, reminderTime } from '../src/reminders/reminderLogic';
import { buildSummary } from '../src/summary/summaryLogic';
import { widgetLines } from '../src/widget/widgetLogic';

const wed = new Date(2026, 11, 16, 10, 0); // quarta, 16/12/2026 10h

test('schedule always lists today, then only the days that have something, ordered by time', () => {
  const { dated } = recordsToAgendaEvents([
    { id: 'a', title: 'Reunião', dueDate: '2026-12-18', dueTime: '19:00' },
    { id: 'b', title: 'Conta', dueDate: '2026-12-18' },
    { id: 'c', title: 'Dentista', dueDate: '2026-12-18', dueTime: '08:30' },
  ]);
  const days = scheduleDays(dated, wed);
  expect(days.map(d => d.date)).toEqual(['2026-12-16', '2026-12-18']);
  expect(days[0].events).toEqual([]);
  expect(days[1].events.map(e => e.title)).toEqual(['Conta', 'Dentista', 'Reunião']);
});

test('done items are not overdue', () => {
  const { dated } = recordsToAgendaEvents([
    { id: 'a', title: 'Paga', dueDate: '2026-12-01', done: true },
    { id: 'b', title: 'Esquecida', dueDate: '2026-12-02' },
  ]);
  expect(overdueEvents(dated, wed).map(e => e.id)).toEqual(['b']);
});

test('month grid starts on Sunday and pads the first and last weeks', () => {
  const weeks = monthMatrix(wed);
  expect(weeks[0]).toEqual([null, null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']);
  expect(weeks.flat().filter(Boolean)).toHaveLength(31);
  expect(weeks.every(w => w.length === 7)).toBe(true);
});

test('date shortcuts and labels in Portuguese', () => {
  expect(quickDates(wed).map(q => q.date)).toEqual(['2026-12-16', '2026-12-17', '2026-12-21', '2027-01-16']);
  expect(shortDateLabel('2026-12-16', wed)).toBe('Hoje');
  expect(shortDateLabel('2026-12-17', wed)).toBe('Amanhã');
  expect(shortDateLabel('2026-12-25', wed)).toBe('Sex, 25 de dez.');
  expect(shortDateLabel('2027-01-04', wed)).toBe('Seg, 4 de jan. de 2027');
  expect(fieldDateLabel('2027-01-04', wed)).toBe('Seg, 04/01/2027');
  expect(fieldDateLabel('2026-12-25', wed)).toBe('Sex, 25 de dez.');
  expect(fieldDateLabel('2027-01-01', new Date(2026, 11, 31))).toBe('Amanhã');
});

test('amounts typed the Brazilian way', () => {
  expect(parseAmount('120,50')).toBe(12050);
  expect(parseAmount('R$ 1.234,5')).toBe(123450);
  expect(parseAmount('89')).toBe(8900);
  expect(parseAmount('')).toBeNull();
  expect(amountInput(12050)).toBe('120,50');
});

test('default reminder: day before at 9h for all-day items, one hour before when there is a time', () => {
  expect(reminderTime({ dueDate: '2026-12-20' }, wed)).toEqual(new Date(2026, 11, 19, 9, 0));
  expect(reminderTime({ dueDate: '2026-12-20', dueTime: '15:30' }, wed)).toEqual(new Date(2026, 11, 20, 14, 30));
  expect(reminderTime({ dueDate: '2026-12-20', reminder: 'sameDay' }, wed)).toEqual(new Date(2026, 11, 20, 8, 0));
  expect(reminderTime({ dueDate: '2026-12-30', reminder: 'weekBefore' }, wed)).toEqual(new Date(2026, 11, 23, 9, 0));
  expect(reminderTime({ dueDate: '2026-12-20', reminder: 'none' }, wed)).toBeNull();
  expect(reminderTime({ dueDate: '2026-12-20', done: true }, wed)).toBeNull();
  expect(reminderTime({ dueDate: '2026-12-16' }, wed)).toBeNull(); // the day before already passed
  expect(reminderBody({ title: 'Consulta', dueDate: '2026-12-20', dueTime: '15:30' }, new Date(2026, 11, 20, 14, 30))).toBe('Hoje às 15:30');
  expect(reminderBody({ title: 'Luz', dueDate: '2026-12-20', action: 'Pagar' }, new Date(2026, 11, 19, 9))).toBe('Vence em 20/12/2026 · Pagar');
});

test('summary counts late, today, the week and the open bills of the month', () => {
  const s = buildSummary([
    { id: 'a', title: 'Luz', dueDate: '2026-12-10', category: 'bill', amountMinor: 10000, currency: 'BRL' },
    { id: 'b', title: 'Água', dueDate: '2026-12-20', category: 'bill', amountMinor: 5000 },
    { id: 'c', title: 'Gás', dueDate: '2026-12-05', category: 'bill', amountMinor: 3000, done: true },
    { id: 'd', title: 'Reunião', dueDate: '2026-12-16', dueTime: '19:00' },
    { id: 'e', title: 'Aluguel janeiro', dueDate: '2027-01-05', category: 'bill', amountMinor: 99900 },
  ], wed);
  expect(s.overdue.map(e => e.id)).toEqual(['a']);
  expect(s.today.map(e => e.id)).toEqual(['d']);
  expect(s.nextDays.map(e => e.id)).toEqual(['b']);
  expect(s.billsOpenMinor).toBe(15000);
  expect(s.billsPaidMinor).toBe(3000);
});

test('widget lists late, today and tomorrow, with a count of the rest', () => {
  const { lines, more } = widgetLines([
    { id: 'a', title: 'Amanhã cedo', dueDate: '2026-12-17', dueTime: '07:00' },
    { id: 'b', title: 'Atrasada', dueDate: '2026-12-01' },
    { id: 'c', title: 'Hoje', dueDate: '2026-12-16' },
    { id: 'd', title: 'Feita', dueDate: '2026-12-16', done: true },
    { id: 'e', title: 'Semana que vem', dueDate: '2026-12-23' },
    { id: 'f', title: 'Outra de amanhã', dueDate: '2026-12-17' },
  ], wed, 3);
  expect(lines.map(l => `${l.when} ${l.title}`)).toEqual(['Atrasado Atrasada', 'Hoje Hoje', 'Amanhã Outra de amanhã']);
  expect(more).toBe(1);
});
