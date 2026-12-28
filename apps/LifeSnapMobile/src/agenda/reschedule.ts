import { formatDateBr, isDateIso, isTime, toDateIso } from './agendaLogic';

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
  if (!isDateIso(date)) return 'Escolha a nova data.';
  const today = toDateIso(now);
  if (date < today) return 'Escolha uma data a partir de hoje.';
  const clock = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  if (date === record.dueDate && time === timeOrNull(record.dueTime)) return 'Escolha um dia ou horário diferente do atual.';
  if (date === today && time && time <= clock) return 'Esse horário de hoje já passou. Escolha outro.';
  return null;
}

/** "10/12/2026 às 15:00 · reagendado 2 vezes", or null when the record was never moved. */
export function originalSchedule(record: { reschedules?: Array<{ fromDate: string; fromTime: string | null }> }): string | null {
  const moves = record.reschedules ?? [];
  if (moves.length === 0) return null;
  const { fromDate, fromTime } = moves[0];
  const date = formatDateBr(fromDate) || 'Sem data';
  return `${date}${isTime(fromTime) ? ` às ${fromTime}` : ''} · reagendado ${moves.length === 1 ? '1 vez' : `${moves.length} vezes`}`;
}
