import { fromDateIso, isDateIso, isTime } from '../agenda/agendaLogic';
import { startMoment } from '../agenda/schedule';
import { t } from '../i18n';

/**
 * When to remind the person about a record. Like Google Calendar, every record gets a default
 * reminder that the person can change: all-day items (bills) the day before at 9h, items with a
 * time one hour before.
 */
export type ReminderOption = 'default' | 'none' | 'sameDay' | 'dayBefore' | 'hourBefore' | 'weekBefore';

export const REMINDER_OPTIONS: Array<{ value: ReminderOption; label: string; needsTime?: boolean }> = [
  { value: 'default', label: t('Padrão') },
  { value: 'sameDay', label: t('No dia, 8h') },
  { value: 'dayBefore', label: t('1 dia antes') },
  { value: 'weekBefore', label: t('1 semana antes') },
  { value: 'hourBefore', label: t('1 hora antes'), needsTime: true },
  { value: 'none', label: t('Sem lembrete') },
];

export type AlertUnit = 'min' | 'hour' | 'day' | 'week';

/** One notification: so long before the start. Whole-day items ring at `at` (9h when absent). */
export interface ReminderAlert {
  amount: number;
  unit: AlertUnit;
  at?: string;
}

export const MAX_ALERTS = 5;
export const ALERT_UNITS: Array<{ value: AlertUnit; label: string; minutes: number; needsTime?: boolean }> = [
  { value: 'min', label: t('minutos'), minutes: 1, needsTime: true },
  { value: 'hour', label: t('horas'), minutes: 60, needsTime: true },
  { value: 'day', label: t('dias'), minutes: 1440 },
  { value: 'week', label: t('semanas'), minutes: 10080 },
];

export interface ReminderInput {
  dueDate: string;
  dueTime?: string | null;
  startZone?: string | null;
  /** The person's own list (empty = none). Absent = the single `reminder` choice. */
  alerts?: ReminderAlert[] | null;
  reminder?: ReminderOption | null;
  done?: boolean;
}

/** What the list shows for a record that has only the single choice. */
export function alertsOf(r: Pick<ReminderInput, 'alerts' | 'reminder' | 'dueTime'>): ReminderAlert[] {
  if (r.alerts) return r.alerts;
  switch (r.reminder ?? 'default') {
    case 'none':
      return [];
    case 'sameDay':
      return [{ amount: 0, unit: 'day', at: '08:00' }];
    case 'dayBefore':
      return [{ amount: 1, unit: 'day', at: '09:00' }];
    case 'weekBefore':
      return [{ amount: 1, unit: 'week', at: '09:00' }];
    default:
      return isTime(r.dueTime) ? [{ amount: 1, unit: 'hour' }] : [{ amount: 1, unit: 'day', at: '09:00' }];
  }
}

function alertMoment(r: ReminderInput, alert: ReminderAlert): Date {
  const unit = ALERT_UNITS.find(u => u.value === alert.unit) ?? ALERT_UNITS[0];
  const day = fromDateIso(r.dueDate);
  if (isTime(r.dueTime)) {
    const start = startMoment(r);
    // Days and weeks keep the clock; minutes and hours are exact.
    if (unit.needsTime) return new Date(start.getTime() - alert.amount * unit.minutes * 60000);
    const before = new Date(start.getTime());
    before.setDate(before.getDate() - alert.amount * (alert.unit === 'week' ? 7 : 1));
    return before;
  }
  const days = unit.needsTime ? Math.ceil((alert.amount * unit.minutes) / 1440) : alert.amount * (alert.unit === 'week' ? 7 : 1);
  const [h, m] = (isTime(alert.at) ? alert.at : '09:00').split(':').map(Number);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() - days, h, m);
}

/** Every notification still to come, earliest first. */
export function reminderTimes(r: ReminderInput, now: Date): Date[] {
  if (r.done || !isDateIso(r.dueDate)) return [];
  const times = alertsOf(r).slice(0, MAX_ALERTS).map(a => alertMoment(r, a).getTime()).filter(t => t > now.getTime());
  return [...new Set(times)].sort((a, b) => a - b).map(t => new Date(t));
}

/** The next moment to notify, or null when there is no reminder or it is already in the past. */
export function reminderTime(r: ReminderInput, now: Date): Date | null {
  return reminderTimes(r, now)[0] ?? null;
}

/** Text of the notification ("Amanhã: Conta de luz", "Às 15:00: Consulta do Pedro"). */
export function reminderBody(r: ReminderInput & { title: string; action?: string | null }, when: Date): string {
  const sameDay = isDateIso(r.dueDate) && fromDateIso(r.dueDate).toDateString() === when.toDateString();
  const prefix = isTime(r.dueTime) ? (sameDay ? t('Hoje às {0}', r.dueTime) : t('{0} às {1}', r.dueDate.split('-').reverse().join('/'), r.dueTime))
    : sameDay ? t('Hoje') : t('Vence em {0}', r.dueDate.split('-').reverse().join('/'));
  return r.action ? `${prefix} · ${r.action}` : prefix;
}
