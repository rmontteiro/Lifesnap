import { formatDateBr, isDateIso, isTime, toDateIso } from './agendaLogic';
import { t } from '../i18n';

/** Moving a record to another day or time (pure, testable). */

interface Scheduled {
  dueDate: string;
  dueTime?: string | null;
}

const timeOrNull = (value?: string | null) => (isTime(value) ? value : null);

/** Where the choice starts: the current date, or today when it has already passed. */
export function rescheduleStart(record: Scheduled, now: Date): { date: string; time: string | null } {
  const today = toDateIso(now);
  const date = isDateIso(record.dueDate) && record.dueDate >= today ? record.dueDate : today;
  return { date, time: timeOrNull(record.dueTime) };
}

/** Why the chosen day and time cannot be confirmed yet, or null when they can. */
export function rescheduleProblem(record: Scheduled, date: string, time: string | null, now: Date): string | null {
  if (!isDateIso(date)) return t('Escolha a nova data.');
  const today = toDateIso(now);
  if (date < today) return t('Escolha uma data a partir de hoje.');
  const clock = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  if (date === record.dueDate && time === timeOrNull(record.dueTime)) return t('Escolha um dia ou horário diferente do atual.');
  if (date === today && time && time <= clock) return t('Esse horário de hoje já passou. Escolha outro.');
  return null;
}

/** "10/12/2026 às 15:00 · reagendado 2 vezes", or null when the record was never moved. */
export function originalSchedule(record: { reschedules?: Array<{ fromDate: string; fromTime: string | null }> }): string | null {
  const moves = record.reschedules ?? [];
  if (moves.length === 0) return null;
  const { fromDate, fromTime } = moves[0];
  const date = formatDateBr(fromDate) || t('Sem data');
  return t('{0}{1} · reagendado {2}', date, isTime(fromTime) ? t(' às {0}', fromTime) : '', moves.length === 1 ? t('1 vez') : t('{0} vezes', moves.length));
}
