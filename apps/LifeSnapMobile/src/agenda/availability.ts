import { MINUTE, mergeSpans, type Span } from '@lifesnap/shared';
import type { LocalRecord } from '../records/localRecords';
import { addDays, fromDateIso, isDateIso, toDateIso } from './agendaLogic';
import { addMinutes, endMoment, expandSeries, isBusy, momentOf, startMoment } from './schedule';
import { t } from '../i18n';

/** Days ahead that are sent to the family and can be searched. */
export const AHEAD_DAYS = 180;
export const MAX_BLOCKS = 3000;
/** Longest stretch of days in one search. */
export const MAX_SEARCH_DAYS = 90;

export interface AgendaOwner {
  /** The account of this phone, or '' outside a family. */
  uid: string;
  members: string[];
  /** Answers of the invited people, by record. */
  responses?: (record: LocalRecord) => Record<string, string> | undefined;
}

/** Whether an item takes this person's time: who is responsible for it and who was invited and did not refuse. */
export function takesPart(record: LocalRecord, person: string, owner: AgendaOwner): boolean {
  if (record.participants?.includes(person) && owner.responses?.(record)?.[person] !== 'no') return true;
  // A name that is not a member (typed by hand) stays with whoever registered it.
  const by = record.source === 'family' ? record.sharedBy ?? '' : owner.uid;
  const responsible = record.assigneeUid && owner.members.includes(record.assigneeUid) ? record.assigneeUid : by;
  return responsible === person;
}

/**
 * When a person is busy: only start and end, joined. "Só eu" records are left out unless
 * `withPrivate` (the person searching their own agenda on their own phone).
 */
export function busyBlocks(records: LocalRecord[], person: string, owner: AgendaOwner, now: Date, withPrivate: boolean): Span[] {
  const from = toDateIso(addDays(now, -1));
  const to = toDateIso(addDays(now, AHEAD_DAYS));
  const mine = records.filter(r => isDateIso(r.dueDate) && isBusy(r) && (withPrivate || r.visibility !== 'private') && takesPart(r, person, owner));
  const spans = expandSeries(mine, from, to)
    .map(r => ({ from: startMoment(r).getTime(), to: endMoment(r).getTime() }))
    // An instant takes its own minute.
    .map(s => ({ from: s.from, to: Math.max(s.to, s.from + MINUTE) }))
    .filter(s => s.to > addDays(now, -1).getTime() && s.from < addDays(now, AHEAD_DAYS + 1).getTime());
  return mergeSpans(spans).slice(0, MAX_BLOCKS);
}

export interface Period {
  /** 'days' = between two dates, inside a range of hours; 'hours' = between two exact moments. */
  mode: 'days' | 'hours';
  fromDate: string;
  toDate: string;
  fromTime: string;
  toTime: string;
}

/** Why this period cannot be searched, or null. */
export function periodProblem(p: Period, now: Date): string | null {
  if (p.toDate < p.fromDate) return t('A data final não pode ser antes da inicial.');
  if (p.mode === 'days' && p.toTime <= p.fromTime) return t('O horário final tem de ser depois do inicial.');
  if (p.toDate > toDateIso(addDays(now, AHEAD_DAYS))) return t('Dá para procurar até 6 meses à frente.');
  if (p.toDate > toDateIso(addDays(fromDateIso(p.fromDate), MAX_SEARCH_DAYS))) return t('Escolha um período de até {0} dias.', MAX_SEARCH_DAYS);
  return searchWindows(p, now).length ? null : t('Esse período já passou.');
}

/** The stretches of time to search, never in the past. */
export function searchWindows(p: Period, now: Date): Span[] {
  const at = (date: string, time: string) => momentOf(date, time).getTime();
  const windows: Span[] = [];
  if (p.mode === 'hours') {
    windows.push({ from: at(p.fromDate, p.fromTime), to: at(p.toDate, p.toTime) });
  } else {
    for (let d = p.fromDate, i = 0; d <= p.toDate && i <= MAX_SEARCH_DAYS; d = toDateIso(addDays(fromDateIso(d), 1)), i++) {
      windows.push({ from: at(d, p.fromTime), to: at(d, p.toTime) });
    }
  }
  return windows.map(w => ({ from: Math.max(w.from, now.getTime()), to: w.to })).filter(w => w.to > w.from);
}

/** A found time as the fields of an event. */
export function slotSchedule(slot: Span): { dueDate: string; dueTime: string; endDate: string; endTime: string } {
  const d = new Date(slot.from);
  const two = (n: number) => String(n).padStart(2, '0');
  const dueDate = toDateIso(d);
  const dueTime = `${two(d.getHours())}:${two(d.getMinutes())}`;
  const end = addMinutes(dueDate, dueTime, Math.round((slot.to - slot.from) / MINUTE));
  return { dueDate, dueTime, endDate: end.date, endTime: end.time };
}
