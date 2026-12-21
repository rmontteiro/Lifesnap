import { fromDateIso, isDateIso, isTime } from '../agenda/agendaLogic';

/**
 * When to remind the person about a record. Like Google Calendar, every record gets a default
 * reminder that the person can change: all-day items (bills) the day before at 9h, items with a
 * time one hour before.
 */
export type ReminderOption = 'default' | 'none' | 'sameDay' | 'dayBefore' | 'hourBefore' | 'weekBefore';

export const REMINDER_OPTIONS: Array<{ value: ReminderOption; label: string; needsTime?: boolean }> = [
  { value: 'default', label: 'Padrão' },
  { value: 'sameDay', label: 'No dia, 8h' },
  { value: 'dayBefore', label: '1 dia antes' },
  { value: 'weekBefore', label: '1 semana antes' },
  { value: 'hourBefore', label: '1 hora antes', needsTime: true },
  { value: 'none', label: 'Sem lembrete' },
];

export interface ReminderInput {
  dueDate: string;
  dueTime?: string | null;
  reminder?: ReminderOption | null;
  done?: boolean;
}

/** The moment to notify, or null when there is no reminder or it is already in the past. */
export function reminderTime(r: ReminderInput, now: Date): Date | null {
  if (r.done || !isDateIso(r.dueDate)) return null;
  const option = r.reminder ?? 'default';
  if (option === 'none') return null;
  const day = fromDateIso(r.dueDate);
  const timed = isTime(r.dueTime);
  const at = (base: Date, dayOffset: number, hour: number, minute = 0) =>
    new Date(base.getFullYear(), base.getMonth(), base.getDate() + dayOffset, hour, minute);
  let when: Date;
  switch (option) {
    case 'sameDay':
      when = at(day, 0, 8);
      break;
    case 'dayBefore':
      when = at(day, -1, 9);
      break;
    case 'weekBefore':
      when = at(day, -7, 9);
      break;
    case 'hourBefore':
    case 'default':
    default:
      if (timed) {
        const [h, m] = (r.dueTime as string).split(':').map(Number);
        when = new Date(at(day, 0, h, m).getTime() - 60 * 60 * 1000);
      } else {
        when = at(day, -1, 9);
      }
  }
  return when.getTime() > now.getTime() ? when : null;
}

/** Text of the notification ("Amanhã: Conta de luz", "Às 15:00: Consulta do Pedro"). */
export function reminderBody(r: ReminderInput & { title: string; action?: string | null }, when: Date): string {
  const sameDay = isDateIso(r.dueDate) && fromDateIso(r.dueDate).toDateString() === when.toDateString();
  const prefix = isTime(r.dueTime) ? (sameDay ? `Hoje às ${r.dueTime}` : `${r.dueDate.split('-').reverse().join('/')} às ${r.dueTime}`)
    : sameDay ? 'Hoje' : `Vence em ${r.dueDate.split('-').reverse().join('/')}`;
  return r.action ? `${prefix} · ${r.action}` : prefix;
}
