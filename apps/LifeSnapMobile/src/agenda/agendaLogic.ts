/**
 * Agenda domain logic (pure, testable).
 *
 * Mirrors the HTML version's adjustable time-lapse ("lapso temporal")
 * feature: daily / weekly / biweekly / monthly views over a cursor date.
 */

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
    if (!e.date || !inRange.has(e.date)) continue;
    grouped[e.date].push(e);
  }
  for (const iso of Object.keys(grouped)) {
    grouped[iso].sort((a, b) => a.title.localeCompare(b.title));
  }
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
}

/** Turns the confirmed records saved on the phone into agenda events. */
export function recordsToAgendaEvents(records: AgendaRecordInput[]): { dated: AgendaEvent[]; undated: AgendaEvent[] } {
  const dated: AgendaEvent[] = [];
  const undated: AgendaEvent[] = [];
  for (const r of records) {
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
    };
    if (/^\d{4}-\d{2}-\d{2}$/.test(ev.date) && !Number.isNaN(fromDateIso(ev.date).getTime())) dated.push(ev);
    else undated.push(ev);
  }
  return { dated, undated };
}

/** Dated events before today, oldest first (things that may have been missed). */
export function overdueEvents(events: AgendaEvent[], today: Date): AgendaEvent[] {
  const todayIso = toDateIso(today);
  return events.filter(e => e.date && e.date < todayIso).sort((a, b) => a.date.localeCompare(b.date));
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
