import { SERIES_WINDOW_DAYS, addDays, compareEvents, isLate, lastDay, recordsToAgendaEvents, toDateIso, type AgendaEvent, type AgendaRecordInput } from '../agenda/agendaLogic';
import { t } from '../i18n';

export interface WidgetLine {
  id: string;
  when: string;
  title: string;
  category: string | null;
}

/** What the "Hoje no LifeSnap" widget lists: overdue, today and tomorrow, at most `max` lines. */
export function widgetLines(records: AgendaRecordInput[], today: Date, max = 4): { lines: WidgetLine[]; more: number } {
  const { dated } = recordsToAgendaEvents(records, {
    from: toDateIso(addDays(today, -SERIES_WINDOW_DAYS)),
    to: toDateIso(addDays(today, 1)),
  });
  const todayIso = toDateIso(today);
  const tomorrowIso = toDateIso(addDays(today, 1));
  const open = dated.filter(e => !e.done && e.date <= tomorrowIso && (lastDay(e) >= todayIso || isLate(e, todayIso)));
  const order = (e: AgendaEvent) => (lastDay(e) < todayIso ? 0 : e.date <= todayIso ? 1 : 2);
  open.sort((a, b) => order(a) - order(b) || a.date.localeCompare(b.date) || compareEvents(a, b));
  const label = (e: AgendaEvent) => {
    const day = lastDay(e) < todayIso ? t('Atrasado') : e.date <= todayIso ? t('Hoje') : t('Amanhã');
    // Started on an earlier day: its start time would read as today's.
    if (e.date < todayIso && lastDay(e) >= todayIso) return day;
    return e.time ? `${day} ${e.time}` : day;
  };
  const lines = open.slice(0, max).map(e => ({ id: e.id, when: label(e), title: e.title, category: e.category ?? null }));
  return { lines, more: Math.max(0, open.length - lines.length) };
}
