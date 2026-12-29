import { SERIES_WINDOW_DAYS, addDays, isLate, lastDay, recordsToAgendaEvents, toDateIso, type AgendaEvent, type AgendaRecordInput } from '../agenda/agendaLogic';

export interface Summary {
  overdue: AgendaEvent[];
  today: AgendaEvent[];
  nextDays: AgendaEvent[];
  /** Bills due this calendar month, in cents (BRL or no currency). */
  billsOpenMinor: number;
  billsPaidMinor: number;
  billsOpenCount: number;
}

/** Morning summary from the records on the phone: what is late, today, the next 7 days and the month's bills. */
export function buildSummary(records: AgendaRecordInput[], now: Date): Summary {
  const { dated } = recordsToAgendaEvents(records, {
    from: toDateIso(addDays(now, -SERIES_WINDOW_DAYS)),
    to: toDateIso(addDays(now, SERIES_WINDOW_DAYS)),
  });
  const todayIso = toDateIso(now);
  const weekIso = toDateIso(addDays(now, 7));
  const monthPrefix = todayIso.slice(0, 7);
  const open = dated.filter((e) => !e.done);
  const byDate = (a: AgendaEvent, b: AgendaEvent) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? '');
  const bills = dated.filter((e) => e.category === 'bill' && e.date.startsWith(monthPrefix) && (!e.currency || e.currency === 'BRL'));
  const sum = (list: AgendaEvent[]) => list.reduce((n, e) => n + (e.amountMinor ?? 0), 0);
  return {
    overdue: open.filter((e) => isLate(e, todayIso)).sort(byDate),
    today: open.filter((e) => e.date <= todayIso && lastDay(e) >= todayIso).sort(byDate),
    nextDays: open.filter((e) => e.date > todayIso && e.date <= weekIso).sort(byDate),
    billsOpenMinor: sum(bills.filter((e) => !e.done)),
    billsPaidMinor: sum(bills.filter((e) => e.done)),
    billsOpenCount: bills.filter((e) => !e.done).length,
  };
}
