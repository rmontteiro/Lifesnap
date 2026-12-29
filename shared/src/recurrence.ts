/**
 * Repetition of an event: one record keeps a rule in the iCalendar (RRULE) form and the dates are
 * computed when needed. The phone and the server use this same code. Dates are YYYY-MM-DD.
 */
export type Frequency = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';

export interface RepeatRule {
  freq: Frequency;
  interval: number;
  /** Weekly: days of the week (0 = Sunday). Absent = the day of the start. */
  byDay?: number[];
  /** Monthly: "second Monday" (week -1 = the last one). */
  nth?: { week: number; day: number };
  /** Monthly: a day of the month, -1 = the last one. Absent = the day of the start. */
  monthDay?: number;
  /** Last day it can happen. */
  until?: string;
  /** How many times it happens. */
  count?: number;
}

const DAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const FREQUENCIES: Frequency[] = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'];
export const MAX_INTERVAL = 999;
export const MAX_COUNT = 999;
/** Stands for "never ends" where a last date is needed. */
export const FOREVER = '9999-12-31';

const DAY = 864e5;
const toNumber = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / DAY;
};
const toIso = (day: number) => new Date(day * DAY).toISOString().slice(0, 10);
const isIso = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && toIso(toNumber(v)) === v;
const weekday = (day: number) => new Date(day * DAY).getUTCDay();

export function parseRule(text: unknown): RepeatRule | null {
  if (typeof text !== 'string' || text.length > 200) return null;
  const parts = new Map<string, string>();
  for (const piece of text.replace(/^RRULE:/i, '').toUpperCase().split(';')) {
    const [key, value] = piece.split('=');
    if (!key || !value || parts.has(key)) return null;
    parts.set(key, value);
  }
  const freq = parts.get('FREQ') as Frequency;
  if (!FREQUENCIES.includes(freq)) return null;
  const number = (value: string | undefined, max: number) => (value && /^\d+$/.test(value) && +value >= 1 && +value <= max ? +value : null);
  const rule: RepeatRule = { freq, interval: 1 };
  for (const [key, value] of parts) {
    if (key === 'FREQ') continue;
    if (key === 'INTERVAL') {
      const n = number(value, MAX_INTERVAL);
      if (!n) return null;
      rule.interval = n;
    } else if (key === 'BYDAY' && freq === 'WEEKLY') {
      const days = value.split(',').map(code => DAY_CODES.indexOf(code));
      if (days.some(d => d < 0)) return null;
      rule.byDay = [...new Set(days)].sort((a, b) => a - b);
    } else if (key === 'BYDAY' && freq === 'MONTHLY') {
      const match = /^(-1|[1-4])(SU|MO|TU|WE|TH|FR|SA)$/.exec(value);
      if (!match) return null;
      rule.nth = { week: +match[1], day: DAY_CODES.indexOf(match[2]) };
    } else if (key === 'BYMONTHDAY' && freq === 'MONTHLY') {
      const n = value === '-1' ? -1 : number(value, 31);
      if (!n) return null;
      rule.monthDay = n;
    } else if (key === 'UNTIL') {
      const match = /^(\d{4})(\d{2})(\d{2})(T\d{6}Z?)?$/.exec(value);
      const until = match ? `${match[1]}-${match[2]}-${match[3]}` : '';
      if (!isIso(until)) return null;
      rule.until = until;
    } else if (key === 'COUNT') {
      const n = number(value, MAX_COUNT);
      if (!n) return null;
      rule.count = n;
    } else {
      return null;
    }
  }
  return rule.until && rule.count ? null : rule;
}

export function formatRule(rule: RepeatRule): string {
  const parts = [`FREQ=${rule.freq}`];
  if (rule.interval > 1) parts.push(`INTERVAL=${rule.interval}`);
  if (rule.freq === 'WEEKLY' && rule.byDay?.length) parts.push(`BYDAY=${rule.byDay.map(d => DAY_CODES[d]).join(',')}`);
  if (rule.freq === 'MONTHLY' && rule.nth) parts.push(`BYDAY=${rule.nth.week}${DAY_CODES[rule.nth.day]}`);
  if (rule.freq === 'MONTHLY' && !rule.nth && rule.monthDay) parts.push(`BYMONTHDAY=${rule.monthDay}`);
  if (rule.until) parts.push(`UNTIL=${rule.until.replace(/-/g, '')}`);
  else if (rule.count) parts.push(`COUNT=${rule.count}`);
  return parts.join(';');
}

/** The dates of one period (day, week, month or year), in order. A month without the day has none. */
function periodDates(rule: RepeatRule, start: string, index: number): number[] {
  const first = toNumber(start);
  const step = index * rule.interval;
  if (rule.freq === 'DAILY') return [first + step];
  if (rule.freq === 'WEEKLY') {
    // Weeks start on Monday, as in iCalendar.
    const monday = first - ((weekday(first) + 6) % 7) + step * 7;
    return (rule.byDay?.length ? rule.byDay : [weekday(first)]).map(d => monday + ((d + 6) % 7)).sort((a, b) => a - b);
  }
  const [year, month, day] = start.split('-').map(Number);
  const months = (month - 1) + (rule.freq === 'YEARLY' ? step * 12 : step);
  const y = year + Math.floor(months / 12);
  const m = months % 12;
  const length = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const firstOfMonth = Date.UTC(y, m, 1) / DAY;
  if (rule.freq === 'MONTHLY' && rule.nth) {
    const { week, day: wanted } = rule.nth;
    if (week === -1) {
      const last = firstOfMonth + length - 1;
      return [last - ((weekday(last) - wanted + 7) % 7)];
    }
    return [firstOfMonth + ((wanted - weekday(firstOfMonth) + 7) % 7) + (week - 1) * 7];
  }
  const target = rule.freq === 'MONTHLY' && rule.monthDay ? (rule.monthDay === -1 ? length : rule.monthDay) : day;
  return target <= length ? [firstOfMonth + target - 1] : [];
}

const MAX_PERIODS = 40000;
const LAST_DAY = toNumber(FOREVER);

/** Calls `visit` with each date from the start on, until it answers false or the rule ends. */
function walk(rule: RepeatRule, start: string, from: number, visit: (day: number) => boolean): void {
  const first = toNumber(start);
  const until = rule.until ? toNumber(rule.until) : LAST_DAY;
  let index = 0;
  // Without a count, the periods long before the window can be skipped.
  if (!rule.count && from > first) {
    const days = { DAILY: 1, WEEKLY: 7, MONTHLY: 31, YEARLY: 366 }[rule.freq] * rule.interval;
    index = Math.max(0, Math.floor((from - first) / days) - 1);
  }
  let seen = 0;
  // The start is always the first time, also when it does not fit the rule.
  if (index === 0) {
    seen = 1;
    if (!visit(first)) return;
  }
  for (let i = 0; i < MAX_PERIODS; i++, index++) {
    for (const day of periodDates(rule, start, index)) {
      if (day <= first) continue;
      if (day > until || day > LAST_DAY || (rule.count && seen >= rule.count)) return;
      seen++;
      if (!visit(day)) return;
    }
    if (rule.count && seen >= rule.count) return;
  }
}

/** The dates between `from` and `to`, both included. A text that is not a rule means no repetition. */
export function occurrences(repeat: string | null | undefined, start: string, from: string, to: string): string[] {
  if (!isIso(start) || !isIso(from) || !isIso(to)) return [];
  const rule = parseRule(repeat);
  if (!rule) return start >= from && start <= to ? [start] : [];
  const low = toNumber(from);
  const high = toNumber(to);
  const dates: string[] = [];
  walk(rule, start, low, day => {
    if (day > high) return false;
    if (day >= low) dates.push(toIso(day));
    return true;
  });
  return dates;
}

/** How many times it happens before `date`. */
export function countBefore(repeat: string, start: string, date: string): number {
  return date <= start ? 0 : occurrences(repeat, start, start, toIso(toNumber(date) - 1)).length;
}

/** The last date of the series, FOREVER when it never ends. */
export function seriesLast(repeat: string | null | undefined, start: string): string {
  const rule = parseRule(repeat);
  if (!rule) return start;
  if (rule.until) return rule.until > start ? rule.until : start;
  if (!rule.count) return FOREVER;
  let last = toNumber(start);
  walk(rule, start, last, day => {
    last = day;
    return true;
  });
  return toIso(last);
}
