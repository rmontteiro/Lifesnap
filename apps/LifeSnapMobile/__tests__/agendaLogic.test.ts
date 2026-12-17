import {
  categoryLabel,
  dayLabel,
  formatAmount,
  groupEventsByDate,
  overdueEvents,
  periodLabel,
  rangeForLapso,
  recordsToAgendaEvents,
  shiftCursor,
} from '../src/agenda/agendaLogic';

const wed = new Date(2026, 11, 16); // quarta, 16/12/2026

test('ranges cover a day, a week from Sunday, 15 days and the whole month', () => {
  expect(rangeForLapso(wed, 'daily')).toEqual(['2026-12-16']);
  const week = rangeForLapso(wed, 'weekly');
  expect(week[0]).toBe('2026-12-13');
  expect(week).toHaveLength(7);
  expect(rangeForLapso(wed, 'biweekly')).toHaveLength(14);
  const month = rangeForLapso(wed, 'monthly');
  expect(month[0]).toBe('2026-12-01');
  expect(month[month.length - 1]).toBe('2026-12-31');
});

test('moves one period at a time and labels it in Portuguese', () => {
  expect(rangeForLapso(shiftCursor(wed, 'weekly', 1), 'weekly')[0]).toBe('2026-12-20');
  expect(rangeForLapso(shiftCursor(new Date(2026, 0, 31), 'monthly', 1), 'monthly')[0]).toBe('2026-02-01');
  expect(periodLabel(wed, 'monthly')).toBe('Dezembro 2026');
  expect(periodLabel(wed, 'daily')).toBe('16 de Dezembro de 2026');
  expect(periodLabel(new Date(2026, 11, 30), 'weekly')).toBe('27 Dez – 2 Jan 2027');
});

test('turns saved records into agenda events and keeps undated ones visible', () => {
  const { dated, undated } = recordsToAgendaEvents([
    { id: 'a', title: 'Conta de luz', dueDate: '2026-12-18', category: 'bill', amountMinor: 12050, currency: 'BRL', action: 'Pagar' },
    { id: 'b', title: 'Sem data', dueDate: '' },
    { id: 'c', title: 'Data ruim', dueDate: '18/12/2026' },
  ]);
  expect(dated.map(e => e.id)).toEqual(['a']);
  expect(dated[0]).toMatchObject({ action: 'Pagar', source: 'record' });
  expect(undated.map(e => e.id)).toEqual(['b', 'c']);
});

test('groups by day inside the window and lists overdue items oldest first', () => {
  const { dated } = recordsToAgendaEvents([
    { id: '1', title: 'B', dueDate: '2026-12-16' },
    { id: '2', title: 'A', dueDate: '2026-12-16' },
    { id: '3', title: 'Fora', dueDate: '2027-01-20' },
    { id: '4', title: 'Velho', dueDate: '2026-11-02' },
    { id: '5', title: 'Ontem', dueDate: '2026-12-15' },
  ]);
  const grouped = groupEventsByDate(dated, rangeForLapso(wed, 'weekly'));
  expect(grouped['2026-12-16'].map(e => e.title)).toEqual(['A', 'B']);
  expect(Object.values(grouped).flat()).toHaveLength(3);
  expect(overdueEvents(dated, wed).map(e => e.id)).toEqual(['4', '5']);
});

test('formats days, amounts and categories', () => {
  expect(dayLabel('2026-12-16', wed)).toBe('Hoje');
  expect(dayLabel('2026-12-17', wed)).toBe('Amanhã');
  expect(dayLabel('2026-12-19', wed)).toBe('Sábado, 19/12');
  expect(formatAmount(123450, 'BRL')).toBe('R$ 1.234,50');
  expect(formatAmount(500, 'USD')).toBe('USD 5,00');
  expect(formatAmount(null)).toBeNull();
  expect(categoryLabel('prescription')).toBe('Receita');
  expect(categoryLabel(null)).toBeNull();
});
