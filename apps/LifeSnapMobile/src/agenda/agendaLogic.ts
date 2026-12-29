/**
 * Agenda domain logic (pure, testable).
 *
 * Mirrors the HTML version's adjustable time-lapse ("lapso temporal")
 * feature: daily / weekly / biweekly / monthly views over a cursor date.
 */

import { LOCATION_PARTS, type RecordLocation } from '@lifesnap/shared';
import { expandSeries } from './schedule';

export type Lapso = 'daily' | 'weekly' | 'biweekly' | 'monthly';

export interface AgendaEvent {
  id: string;
  title: string;
  /** ISO date (YYYY-MM-DD) of the event. */
  date: string;
  category?: string | null;
  amountMinor?: number | null;
  currency?: string | null;
  assigneeHint?: string | null;
  /** What the person has to do (e.g. "Pagar", "Levar documento"). */
  action?: string | null;
  /** Where the event came from: local document or Google Calendar import. */
  source?: 'document' | 'gcal' | string;
  /** Optional time of day (HH:MM). Without it the event lasts the whole day. */
  time?: string | null;
  /** Already done (bill paid, appointment attended). */
  done?: boolean;
  assigneeUid?: string | null;
  location?: RecordLocation | null;
  /** Last day and end time, when the event goes beyond its start. */
  endDate?: string | null;
  endTime?: string | null;
  color?: string | null;
  /** For one date of a series: the record it belongs to and that date. */
  recordId?: string;
  occurrence?: string;
}

export const LAPSO_OPTIONS: Array<{ value: Lapso; label: string }> = [
  { value: 'daily', label: 'Dia' },
  { value: 'weekly', label: 'Semana' },
  { value: 'biweekly', label: '15 dias' },
  { value: 'monthly', label: 'Mês' },
];

const MONTHS_PT = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

/** Convert a Date to a local-time ISO date string (YYYY-MM-DD). */
export function toDateIso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Parse a YYYY-MM-DD string as a LOCAL date (avoids UTC off-by-one). */
export function fromDateIso(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1);
}

export function addDays(d: Date, n: number): Date {
  const out = new Date(d.getTime());
  out.setDate(out.getDate() + n);
  return out;
}

export function startOfWeek(d: Date): Date {
  const out = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  out.setDate(out.getDate() - out.getDay()); // Sunday, same as HTML version
  return out;
}

export function startOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

export function addMonths(d: Date, n: number): Date {
  const day = d.getDate();
  const out = new Date(d.getFullYear(), d.getMonth() + n, 1);
  const lastDay = new Date(out.getFullYear(), out.getMonth() + 1, 0).getDate();
  out.setDate(Math.min(day, lastDay));
  return out;
}

/** Inclusive list of ISO dates covered by the given lapso at the cursor. */
export function rangeForLapso(cursor: Date, lapso: Lapso): string[] {
  let start: Date;
  let days: number;
  switch (lapso) {
    case 'daily':
      start = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate());
      days = 1;
      break;
    case 'weekly':
      start = startOfWeek(cursor);
      days = 7;
      break;
    case 'biweekly':
      start = startOfWeek(cursor);
      days = 14;
      break;
    case 'monthly': {
      start = startOfMonth(cursor);
      days = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate();
      break;
    }
  }
  const out: string[] = [];
  for (let i = 0; i < days; i++) out.push(toDateIso(addDays(start, i)));
  return out;
}

/** Move the cursor forward/backward by exactly one lapso window. */
export function shiftCursor(cursor: Date, lapso: Lapso, dir: 1 | -1): Date {
  if (lapso === 'monthly') return addMonths(cursor, dir);
  const span = lapso === 'daily' ? 1 : lapso === 'weekly' ? 7 : 14;
  return addDays(cursor, dir * span);
}

/** Human-readable period label for the current window (pt-BR). */
export function periodLabel(cursor: Date, lapso: Lapso): string {
  const range = rangeForLapso(cursor, lapso);
  const first = fromDateIso(range[0]);
  const last = fromDateIso(range[range.length - 1]);
  const shortMonth = (d: Date) => MONTHS_PT[d.getMonth()].slice(0, 3);
  switch (lapso) {
    case 'daily':
      return `${first.getDate()} de ${MONTHS_PT[first.getMonth()]} de ${first.getFullYear()}`;
    case 'monthly':
      return `${MONTHS_PT[first.getMonth()]} ${first.getFullYear()}`;
    default:
      if (first.getMonth() === last.getMonth()) {
        return `${first.getDate()}–${last.getDate()} de ${MONTHS_PT[first.getMonth()]} ${first.getFullYear()}`;
      }
      return `${first.getDate()} ${shortMonth(first)} – ${last.getDate()} ${shortMonth(last)} ${last.getFullYear()}`;
  }
}

/**
 * Group events by ISO date within the visible window. Events whose date is
 * outside the window are ignored here (the screen shows them separately so
 * nothing ever disappears silently).
 */
export function groupEventsByDate(
  events: AgendaEvent[],
  range: string[]
): Record<string, AgendaEvent[]> {
  const inRange = new Set(range);
  const grouped: Record<string, AgendaEvent[]> = {};
  for (const iso of range) grouped[iso] = [];
  for (const e of events) {
    if (!e.date) continue;
    if (!e.endDate || e.endDate <= e.date) {
      if (inRange.has(e.date)) grouped[e.date].push(e);
      continue;
    }
    // Events of several days show on each of them.
    for (const iso of range) if (iso >= e.date && iso <= e.endDate) grouped[iso].push(e);
  }
  for (const iso of Object.keys(grouped)) grouped[iso].sort(compareEvents);
  return grouped;
}

/** Events with no valid date — must still be surfaced to the user. */
export function undatedEvents(events: AgendaEvent[]): AgendaEvent[] {
  return events.filter(e => !e.date || Number.isNaN(fromDateIso(e.date).getTime()));
}

/**
 * Collect ALL confirmed events (documents + Google Calendar imports) so the
 * agenda never hides anything that was launched. Documents without a due date
 * are returned in the `undated` bucket instead of being dropped.
 */
export function collectAgendaEvents(input: {
  documents?: Array<{
    id: string;
    extraction?: {
      title?: { value?: string };
      dueDate?: { value?: string };
      category?: { value?: string };
      amountMinor?: { value?: number | null };
      currency?: { value?: string | null };
      assigneeHint?: { value?: string | null };
    };
  }>;
  gcalEvents?: Array<{ id: string; summary?: string; date?: string; source?: string }>;
}): { dated: AgendaEvent[]; undated: AgendaEvent[] } {
  const dated: AgendaEvent[] = [];
  const undated: AgendaEvent[] = [];

  for (const doc of input.documents ?? []) {
    const ex = doc.extraction;
    const ev: AgendaEvent = {
      id: `doc:${doc.id}`,
      title: ex?.title?.value || 'Evento',
      date: ex?.dueDate?.value ?? '',
      category: ex?.category?.value ?? null,
      amountMinor: ex?.amountMinor?.value ?? null,
      currency: ex?.currency?.value ?? null,
      assigneeHint: ex?.assigneeHint?.value ?? null,
      source: 'document',
    };
    if (ev.date && !Number.isNaN(fromDateIso(ev.date).getTime())) dated.push(ev);
    else undated.push(ev);
  }

  for (const g of input.gcalEvents ?? []) {
    const ev: AgendaEvent = {
      id: `gcal:${g.id}`,
      title: g.summary || 'Compromisso',
      date: g.date ?? '',
      source: g.source ?? 'gcal',
    };
    if (ev.date && !Number.isNaN(fromDateIso(ev.date).getTime())) dated.push(ev);
    else undated.push(ev);
  }

  return { dated, undated };
}

/** Confirmed records stored on the phone (see records/localRecords.ts). */
export interface AgendaRecordInput {
  id: string;
  title: string;
  dueDate: string;
  category?: string | null;
  amountMinor?: number | null;
  currency?: string | null;
  assigneeHint?: string | null;
  action?: string | null;
  dueTime?: string | null;
  done?: boolean;
  assigneeUid?: string | null;
  location?: RecordLocation | null;
  endDate?: string | null;
  endTime?: string | null;
  color?: string | null;
  repeat?: string | null;
  exdates?: string[] | null;
  doneDates?: string[] | null;
}

/** How far before and after today the dates of a series are worked out, unless asked otherwise. */
export const SERIES_WINDOW_DAYS = 60;

/** Turns the confirmed records saved on the phone into agenda events. */
export function recordsToAgendaEvents(
  records: AgendaRecordInput[],
  window?: { from: string; to: string },
): { dated: AgendaEvent[]; undated: AgendaEvent[] } {
  const dated: AgendaEvent[] = [];
  const undated: AgendaEvent[] = [];
  const now = new Date();
  const from = window?.from ?? toDateIso(addDays(now, -SERIES_WINDOW_DAYS));
  const to = window?.to ?? toDateIso(addDays(now, SERIES_WINDOW_DAYS));
  for (const r of expandSeries(records, from, to)) {
    const ev: AgendaEvent = {
      id: r.id,
      title: r.title || 'Registro',
      date: r.dueDate ?? '',
      category: r.category ?? null,
      amountMinor: r.amountMinor ?? null,
      currency: r.currency ?? null,
      assigneeHint: r.assigneeHint ?? null,
      action: r.action ?? null,
      source: 'record',
      time: isTime(r.dueTime) ? r.dueTime : null,
      done: !!r.done,
      assigneeUid: r.assigneeUid ?? null,
      location: r.location ?? null,
      endDate: isDateIso(r.endDate) && r.endDate > r.dueDate ? r.endDate : null,
      endTime: isTime(r.dueTime) && isTime(r.endTime) ? r.endTime : null,
      color: r.color ?? null,
      ...(r.occurrence ? { id: `${r.id}@${r.occurrence}`, recordId: r.id, occurrence: r.occurrence } : {}),
    };
    if (/^\d{4}-\d{2}-\d{2}$/.test(ev.date) && !Number.isNaN(fromDateIso(ev.date).getTime())) dated.push(ev);
    else undated.push(ev);
  }
  return { dated, undated };
}

export const lastDay = (e: AgendaEvent): string => (e.endDate && e.endDate > e.date ? e.endDate : e.date);

/** Past and not done. Of a series only bills stay late: a daily medicine would fill the list. */
export const isLate = (e: AgendaEvent, todayIso: string): boolean =>
  !e.done && lastDay(e) < todayIso && (!e.occurrence || e.category === 'bill');

/** "15:00–16:00" on a card; for events of several days, what matters on the day shown. */
export function timeRange(e: AgendaEvent, day?: string): string | null {
  if (!e.time) return null;
  if (!e.endDate) return e.endTime && e.endTime !== e.time ? `${e.time}–${e.endTime}` : e.time;
  if (day === e.date) return `a partir de ${e.time}`;
  if (day === e.endDate) return `até ${e.endTime ?? e.time}`;
  return day ? 'o dia todo' : e.time;
}

/** Dated events before today, oldest first (things that may have been missed). */
export function overdueEvents(events: AgendaEvent[], today: Date): AgendaEvent[] {
  const todayIso = toDateIso(today);
  return events.filter(e => e.date && isLate(e, todayIso)).sort((a, b) => a.date.localeCompare(b.date));
}

const CATEGORY_LABELS: Record<string, string> = {
  bill: 'Conta',
  prescription: 'Receita',
  school: 'Escola',
  other: 'Outro',
};

export function categoryLabel(category?: string | null): string | null {
  if (!category) return null;
  return CATEGORY_LABELS[category] ?? category;
}

/** "Praia de Taparica, Vila Velha, ES": the filled parts, without repeating one already in the address. */
export function locationLabel(location?: RecordLocation | null): string | null {
  const parts: string[] = [];
  const seen = new Set<string>();
  for (const part of LOCATION_PARTS) {
    const value = location?.[part]?.trim();
    if (!value || seen.has(value.toLowerCase())) continue;
    parts.push(value);
    for (const piece of [value, ...value.split(/,|\s[-–]\s|\//)]) seen.add(piece.trim().toLowerCase());
  }
  return parts.length > 0 ? parts.join(', ') : null;
}

/** "R$ 120,50" from an amount in cents. */
export function formatAmount(amountMinor?: number | null, currency?: string | null): string | null {
  if (amountMinor === null || amountMinor === undefined) return null;
  const value = (amountMinor / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const symbol = !currency || currency === 'BRL' ? 'R$' : currency;
  return `${symbol} ${value}`;
}

const WEEKDAYS_PT = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

/** "Hoje", "Amanhã" or "Quarta, 18/12". */
export function dayLabel(iso: string, today: Date): string {
  const todayIso = toDateIso(today);
  if (iso === todayIso) return 'Hoje';
  if (iso === toDateIso(addDays(today, 1))) return 'Amanhã';
  const d = fromDateIso(iso);
  return `${WEEKDAYS_PT[d.getDay()]}, ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** All-day events first, then by time, then by title; done items go last. */
export function compareEvents(a: AgendaEvent, b: AgendaEvent): number {
  if (!!a.done !== !!b.done) return a.done ? 1 : -1;
  const ta = a.time ?? '';
  const tb = b.time ?? '';
  if (ta !== tb) return ta.localeCompare(tb);
  return a.title.localeCompare(b.title);
}

export function isTime(value: unknown): value is string {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function isDateIso(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(fromDateIso(value).getTime());
}

/**
 * "Programação" view, like Google Calendar's Schedule: today is always listed (even when empty, so
 * there is a place to tap and add), followed by the next days that have something.
 */
export function scheduleDays(events: AgendaEvent[], today: Date, days = 60): Array<{ date: string; events: AgendaEvent[] }> {
  const range: string[] = [];
  for (let i = 0; i < days; i++) range.push(toDateIso(addDays(today, i)));
  const grouped = groupEventsByDate(events, range);
  const todayIso = range[0];
  return range
    .filter(iso => iso === todayIso || grouped[iso].length > 0)
    .map(iso => ({ date: iso, events: grouped[iso] }));
}

/** Weeks (Sunday first) covering the month of the cursor; days outside the month are null. */
export function monthMatrix(cursor: Date): Array<Array<string | null>> {
  const first = startOfMonth(cursor);
  const daysInMonth = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate();
  const cells: Array<string | null> = [];
  for (let i = 0; i < first.getDay(); i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(toDateIso(new Date(cursor.getFullYear(), cursor.getMonth(), d)));
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: Array<Array<string | null>> = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** Shortcuts shown above the calendar when picking a date. */
export function quickDates(today: Date): Array<{ label: string; date: string }> {
  const nextMonday = addDays(today, ((8 - today.getDay()) % 7) || 7);
  return [
    { label: 'Hoje', date: toDateIso(today) },
    { label: 'Amanhã', date: toDateIso(addDays(today, 1)) },
    { label: 'Próxima semana', date: toDateIso(nextMonday) },
    { label: 'Daqui a 1 mês', date: toDateIso(addMonths(today, 1)) },
  ];
}

/** "20/01/2027" from "2027-01-20". */
export function formatDateBr(iso: string): string {
  if (!isDateIso(iso)) return '';
  return iso.split('-').reverse().join('/');
}

/** "Hoje", "Amanhã" or "Qua, 20 de jan." for buttons and confirmations. */
export function shortDateLabel(iso: string, today: Date): string {
  if (!isDateIso(iso)) return 'Escolher data';
  const todayIso = toDateIso(today);
  if (iso === todayIso) return 'Hoje';
  if (iso === toDateIso(addDays(today, 1))) return 'Amanhã';
  const d = fromDateIso(iso);
  const year = d.getFullYear() === today.getFullYear() ? '' : ` de ${d.getFullYear()}`;
  return `${WEEKDAYS_PT[d.getDay()].slice(0, 3)}, ${d.getDate()} de ${MONTHS_PT[d.getMonth()].slice(0, 3).toLowerCase()}.${year}`;
}

/** Same as shortDateLabel, but with a numeric date for other years ("Seg, 04/01/2027") so it fits a narrow field. */
export function fieldDateLabel(iso: string, today: Date): string {
  if (!isDateIso(iso) || fromDateIso(iso).getFullYear() === today.getFullYear() || iso === toDateIso(addDays(today, 1))) {
    return shortDateLabel(iso, today);
  }
  return `${WEEKDAYS_PT[fromDateIso(iso).getDay()].slice(0, 3)}, ${formatDateBr(iso)}`;
}

/** Month title for the agenda header ("Dezembro 2026"). */
export function monthTitle(d: Date): string {
  return `${MONTHS_PT[d.getMonth()]} ${d.getFullYear()}`;
}

export const WEEKDAY_INITIALS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

/** "R$ 120,50" or "120,5" typed by the person → cents. Null when empty or not a number. */
export function parseAmount(text: string): number | null {
  const clean = text.replace(/[^\d,.-]/g, '').trim();
  if (!clean) return null;
  // Brazilian format: dots for thousands, comma for decimals.
  const normalized = clean.includes(',') ? clean.replace(/\./g, '').replace(',', '.') : clean;
  const value = Number(normalized);
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.round(value * 100);
}

/** Cents → "120,50" for an input field. */
export function amountInput(amountMinor?: number | null): string {
  if (amountMinor === null || amountMinor === undefined) return '';
  return (amountMinor / 100).toFixed(2).replace('.', ',');
}
