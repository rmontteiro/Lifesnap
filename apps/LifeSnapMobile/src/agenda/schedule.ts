import { countBefore, formatRule, occurrences, parseRule } from '@lifesnap/shared';
import { addDays, fromDateIso, isDateIso, isTime, shortDateLabel, toDateIso } from './agendaLogic';
import { t } from '../i18n';

/**
 * When an item starts and ends (pure, testable). The start is `dueDate`/`dueTime`, as always.
 * Without a time the item lasts whole days; with a time and no later end it is an instant
 * ("evento instantâneo"), which is also what every record saved before the end existed becomes.
 */
export interface ScheduleFields {
  dueDate: string;
  dueTime?: string | null;
  endDate?: string | null;
  endTime?: string | null;
  /** IANA zone of the start and of the end. Absent = the time of this phone. */
  startZone?: string | null;
  endZone?: string | null;
}

export type TimeKind = 'allDay' | 'instant' | 'timed';

export const DEFAULT_MINUTES = 30;

/** End day and time, never before the start. */
export function endOf(r: ScheduleFields): { date: string; time: string | null } {
  const later = isDateIso(r.endDate) && r.endDate > r.dueDate ? r.endDate : r.dueDate;
  if (!isTime(r.dueTime)) return { date: later, time: null };
  const time = isTime(r.endTime) ? r.endTime : r.dueTime;
  // With another zone the clock at the end may read earlier than at the start.
  const backwards = later === r.dueDate && time < r.dueTime && (r.endZone ?? null) === (r.startZone ?? null);
  return { date: later, time: backwards ? r.dueTime : time };
}

export function kindOf(r: ScheduleFields): TimeKind {
  if (!isTime(r.dueTime)) return 'allDay';
  const end = endOf(r);
  return end.date === r.dueDate && end.time === r.dueTime && (r.endZone ?? null) === (r.startZone ?? null) ? 'instant' : 'timed';
}

/** Adds minutes to a day and time, crossing days when needed. */
export function addMinutes(date: string, time: string, minutes: number): { date: string; time: string } {
  const [h, m] = time.split(':').map(Number);
  const total = h * 60 + m + minutes;
  const days = Math.floor(total / 1440);
  const rest = total - days * 1440;
  const two = (n: number) => String(n).padStart(2, '0');
  return { date: toDateIso(addDays(fromDateIso(date), days)), time: `${two(Math.floor(rest / 60))}:${two(rest % 60)}` };
}

const dayNumber = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 864e5;
};

const clockMinutes = (date: string, time: string) => {
  const [h, m] = time.split(':').map(Number);
  return dayNumber(date) * 1440 + h * 60 + m;
};

/** The end after the start moves: the duration is kept. Null fields mean "no end of its own". */
export function movedEnd(before: ScheduleFields, date: string, time: string | null): { endDate: string | null; endTime: string | null } {
  if (!isDateIso(before.dueDate) || !isDateIso(date)) return { endDate: null, endTime: null };
  const end = endOf(before);
  const wasTimed = isTime(before.dueTime);
  // From a time to whole days, or back: there is no duration to keep.
  if (wasTimed !== isTime(time)) return { endDate: null, endTime: null };
  if (!wasTimed) {
    const days = dayNumber(end.date) - dayNumber(before.dueDate);
    return { endDate: days > 0 ? toDateIso(addDays(fromDateIso(date), days)) : null, endTime: null };
  }
  const minutes = clockMinutes(end.date, end.time as string) - clockMinutes(before.dueDate, before.dueTime as string);
  if (minutes === 0) return { endDate: null, endTime: null };
  const moved = addMinutes(date, time as string, minutes);
  return { endDate: moved.date, endTime: moved.time };
}

/** Minutes the zone is ahead of UTC at that moment, or null when the phone cannot tell. */
function zoneOffset(at: number, zone: string): number | null {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    }).formatToParts(new Date(at));
    const of = (type: string) => Number(parts.find(p => p.type === type)?.value);
    const shown = Date.UTC(of('year'), of('month') - 1, of('day'), of('hour') % 24, of('minute'));
    return Number.isFinite(shown) ? Math.round((shown - at) / 60000) : null;
  } catch {
    return null;
  }
}

/** The moment of a day and time written in a zone (or in the phone's own time). */
export function momentOf(date: string, time: string | null, zone?: string | null): Date {
  const day = fromDateIso(date);
  const [h, m] = isTime(time) ? time.split(':').map(Number) : [0, 0];
  const local = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m);
  if (!zone) return local;
  const wall = Date.UTC(day.getFullYear(), day.getMonth(), day.getDate(), h, m);
  const first = zoneOffset(wall, zone);
  if (first === null) return local;
  // Asked again at the result: right also next to a daylight saving change.
  return new Date(wall - (zoneOffset(wall - first * 60000, zone) ?? first) * 60000);
}

export const startMoment = (r: ScheduleFields): Date => momentOf(r.dueDate, r.dueTime ?? null, r.startZone);

/** Where the item stops taking time: all-day ones at the end of their last day. */
export function endMoment(r: ScheduleFields): Date {
  const end = endOf(r);
  if (!isTime(r.dueTime)) return addDays(fromDateIso(end.date), 1);
  return momentOf(end.date, end.time, r.endZone ?? r.startZone);
}

export interface BusyInput extends ScheduleFields {
  category?: string | null;
  busy?: boolean | null;
}

/** Busy unless the person said otherwise. Bills, whole days and instants start as free. */
export function isBusy(r: BusyInput): boolean {
  return r.busy ?? (r.category !== 'bill' && kindOf(r) === 'timed');
}

/** Other busy items that take some of the same time as this one. */
export function conflictsWith<T extends BusyInput & { id: string; title: string; done?: boolean }>(
  item: BusyInput & { id: string },
  others: T[],
): T[] {
  if (!isDateIso(item.dueDate) || !isBusy(item)) return [];
  const span = (r: ScheduleFields) => {
    const from = startMoment(r).getTime();
    // An instant takes its own minute.
    return [from, Math.max(endMoment(r).getTime(), from + 60000)];
  };
  const [start, end] = span(item);
  return others.filter(o => {
    if (o.id === item.id || o.done || !isDateIso(o.dueDate) || !isBusy(o)) return false;
    const [from, to] = span(o);
    return from < end && start < to;
  });
}

/** Why this start and end cannot be saved, or null. */
export function endProblem(r: ScheduleFields): string | null {
  if (!isDateIso(r.endDate) && !isTime(r.endTime)) return null;
  const date = isDateIso(r.endDate) ? r.endDate : r.dueDate;
  if (!isTime(r.dueTime)) return date < r.dueDate ? t('O fim não pode ser antes do início.') : null;
  const time = isTime(r.endTime) ? r.endTime : r.dueTime;
  return momentOf(date, time, r.endZone ?? r.startZone) < startMoment(r) ? t('O fim não pode ser antes do início.') : null;
}

export const ZONES: Array<{ value: string; label: string }> = [
  { value: 'America/Sao_Paulo', label: t('Brasília') },
  { value: 'America/Manaus', label: t('Manaus') },
  { value: 'America/Cuiaba', label: t('Cuiabá') },
  { value: 'America/Rio_Branco', label: 'Rio Branco' },
  { value: 'America/Noronha', label: 'Fernando de Noronha' },
  { value: 'America/Argentina/Buenos_Aires', label: 'Buenos Aires' },
  { value: 'America/New_York', label: t('Nova York') },
  { value: 'America/Chicago', label: 'Chicago' },
  { value: 'America/Los_Angeles', label: 'Los Angeles' },
  { value: 'America/Mexico_City', label: t('Cidade do México') },
  { value: 'Europe/Lisbon', label: t('Lisboa') },
  { value: 'Europe/London', label: t('Londres') },
  { value: 'Europe/Madrid', label: t('Madri') },
  { value: 'Europe/Paris', label: t('Paris') },
  { value: 'Africa/Luanda', label: 'Luanda' },
  { value: 'Asia/Tokyo', label: t('Tóquio') },
  { value: 'Australia/Sydney', label: 'Sydney' },
  { value: 'UTC', label: 'UTC' },
];

export const zoneLabel = (zone?: string | null) => (zone ? ZONES.find(z => z.value === zone)?.label ?? zone : null);

/** "Hoje · 15:00 às 16:00", "Seg, 11 de jan. · dia inteiro", or both ends when the days differ. */
export function scheduleLabel(r: ScheduleFields, today: Date): string {
  const zone = (z?: string | null) => (z ? ` (${zoneLabel(z)})` : '');
  const start = shortDateLabel(r.dueDate, today);
  const end = endOf(r);
  const endDay = shortDateLabel(end.date, today);
  const kind = kindOf(r);
  if (kind === 'allDay') return end.date === r.dueDate ? t('{0} · dia inteiro', start) : t('{0} até {1} · dia inteiro', start, endDay);
  if (kind === 'instant') return t('{0} às {1}{2}', start, r.dueTime, zone(r.startZone));
  const otherZone = (r.endZone ?? null) !== (r.startZone ?? null);
  if (end.date === r.dueDate && !otherZone) return t('{0} · {1} às {2}{3}', start, r.dueTime, end.time, zone(r.startZone));
  return t('{0} {1}{2} até {3} {4}{5}', start, r.dueTime, zone(r.startZone), endDay, end.time, zone(r.endZone));
}

export interface SeriesFields extends ScheduleFields {
  repeat?: string | null;
  exdates?: string[] | null;
  doneDates?: string[] | null;
  done?: boolean;
}

/** One date of a series as a record of that day: the end moves with it, "done" is of that date. */
export function occurrenceOf<T extends SeriesFields>(record: T, date: string): T & { occurrence?: string } {
  if (!record.repeat) return record;
  const end = movedEnd(record, date, record.dueTime ?? null);
  return {
    ...record,
    dueDate: date,
    endDate: end.endDate ?? undefined,
    endTime: end.endTime ?? undefined,
    done: !!record.doneDates?.includes(date),
    occurrence: date,
  };
}

const shiftIso = (iso: string, days: number) => toDateIso(addDays(fromDateIso(iso), days));

/** Records as they happen between two dates: each date of a series on its own. Others pass as they are. */
export function expandSeries<T extends SeriesFields>(records: T[], from: string, to: string): Array<T & { occurrence?: string }> {
  return records.flatMap(record => {
    if (!record.repeat || !isDateIso(record.dueDate)) return [record];
    const span = dayNumber(endOf(record).date) - dayNumber(record.dueDate);
    return occurrences(record.repeat, record.dueDate, shiftIso(from, -span), to)
      .filter(date => !record.exdates?.includes(date))
      .map(date => occurrenceOf(record, date));
  });
}

/** The rule of the series that starts at `date`, when a series is split there. */
export function ruleFrom(repeat: string, start: string, date: string): string {
  const rule = parseRule(repeat);
  if (!rule?.count) return repeat;
  return formatRule({ ...rule, count: Math.max(1, rule.count - countBefore(repeat, start, date)) });
}

/** Busy items that clash with this one, or with its next dates when it repeats. One entry per item. */
export function seriesConflicts<T extends SeriesFields & BusyInput & { id: string; title: string }>(
  item: SeriesFields & BusyInput & { id: string },
  others: T[],
): T[] {
  if (!isDateIso(item.dueDate)) return [];
  const mine = expandSeries([item], item.dueDate, shiftIso(item.dueDate, 90));
  const theirs = expandSeries(others.filter(o => o.id !== item.id), shiftIso(item.dueDate, -31), shiftIso(item.dueDate, 121));
  const found = new Map<string, T>();
  for (const one of mine) for (const other of conflictsWith(one, theirs)) if (!found.has(other.id)) found.set(other.id, other);
  return [...found.values()];
}
