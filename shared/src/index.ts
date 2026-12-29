import { validBarcode } from './barcode';
import { parseRule } from './recurrence';
export * from './recurrence';
export * from './freeTime';
export * from './barcode';

export type Uncertainty = 'low' | 'high' | 'missing';
export interface Field<T> { value: T | null; uncertainty: Uncertainty }
export type Category = 'bill' | 'prescription' | 'school' | 'other';
/** Parts of a place, from the most specific to the widest. Each one can be filled alone. */
export const LOCATION_PARTS = ['address', 'neighborhood', 'city', 'state', 'country'] as const;
export type LocationPart = (typeof LOCATION_PARTS)[number];
/**
 * `address` is the full address or the name of the place ("Praia de Taparica").
 * It is one nested object on purpose: app versions that do not know it look for doubtful fields only
 * at the top level, so a doubtful city never locks their Save button.
 */
export type ExtractedLocation = Partial<Record<LocationPart, Field<string>>>;
export type RecordLocation = Partial<Record<LocationPart, string>>;
/** Another dated item of the same paper (a school note with a meeting and a fee). */
export interface ExtraDate {
  title: string;
  dueDate: string;
  dueTime: string | null;
  amountMinor: number | null;
  category: Category;
  uncertainty: 'low' | 'high';
}
export const MAX_EXTRA_DATES = 11;
export interface ExtractionV1 {
  schemaVersion: 1;
  category: Field<Category>;
  title: Field<string>;
  dueDate: Field<string>;
  /** Time of day (HH:MM). Optional: extractions made before this field existed do not have it. */
  dueTime?: Field<string>;
  /**
   * When it ends, only if the document says (end or duration). Nested on purpose, like the place:
   * a doubtful end never locks the Save button of app versions that do not know it.
   */
  end?: { date: Field<string>; time: Field<string> };
  /** How it repeats (RRULE), only if the document says. Nested for the same reason. */
  repeat?: { rule: Field<string> };
  amountMinor: Field<number>;
  currency: Field<string>;
  assigneeHint: Field<string>;
  action: Field<string>;
  /** Optional: absent when no place was given and in extractions made before this field existed. */
  location?: ExtractedLocation;
  /**
   * How to get into the appointment (meeting link, password, room), suggested for the free text
   * "Informações complementares". Optional, and nested for the same reason as the place: a doubtful
   * link never locks the Save button of app versions that do not know this field.
   */
  additionalInfo?: { text: Field<string> };
  /** The other dates of the paper. Optional: older app versions ignore it and save only the main one. */
  moreDates?: ExtraDate[];
  /** Digits of the boleto, present only when their check digits match. */
  barcode?: string;
}
const categories = new Set<Category>(['bill', 'prescription', 'school', 'other']);
const validField = <T>(field: unknown, predicate: (value: unknown) => value is T): field is Field<T> => {
  if (!field || typeof field !== 'object') return false;
  const f = field as Record<string, unknown>;
  if (!['low', 'high', 'missing'].includes(String(f.uncertainty))) return false;
  if (f.uncertainty === 'missing') return f.value === null;
  return f.value !== null && predicate(f.value);
};
const stringValue = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const dateValue = (v: unknown): v is string => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [year, month, day] = v.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
};
const timeValue = (v: unknown): v is string => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const amountValue = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const currencyValue = (v: unknown): v is string => typeof v === 'string' && /^[A-Z]{3}$/.test(v);
const validLocation = (v: unknown): v is ExtractedLocation => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const location = v as Record<string, unknown>;
  return LOCATION_PARTS.every(part => location[part] === undefined || validField(location[part], stringValue));
};
const validEnd = (v: unknown): boolean => {
  if (!v || typeof v !== 'object') return false;
  const end = v as Record<string, unknown>;
  return validField(end.date, dateValue) && validField(end.time, timeValue);
};
const ruleValue = (v: unknown): v is string => typeof v === 'string' && parseRule(v) !== null;
const validRepeat = (v: unknown): boolean =>
  !!v && typeof v === 'object' && validField((v as Record<string, unknown>).rule, ruleValue);
const validAdditionalInfo = (v: unknown): boolean =>
  !!v && typeof v === 'object' && validField((v as Record<string, unknown>).text, stringValue);
const validExtraDate = (v: unknown): boolean => {
  if (!v || typeof v !== 'object') return false;
  const d = v as Record<string, unknown>;
  return stringValue(d.title) && dateValue(d.dueDate) && (d.dueTime === null || timeValue(d.dueTime)) &&
    (d.amountMinor === null || amountValue(d.amountMinor)) &&
    typeof d.category === 'string' && categories.has(d.category as Category) &&
    (d.uncertainty === 'low' || d.uncertainty === 'high');
};
export function isExtractionV1(input: unknown): input is ExtractionV1 {
  if (!input || typeof input !== 'object') return false;
  const x = input as Record<string, unknown>;
  return x.schemaVersion === 1 &&
    validField(x.category, (v): v is Category => typeof v === 'string' && categories.has(v as Category)) &&
    validField(x.title, stringValue) && validField(x.dueDate, dateValue) &&
    (x.dueTime === undefined || validField(x.dueTime, timeValue)) &&
    validField(x.amountMinor, amountValue) && validField(x.currency, currencyValue) &&
    validField(x.assigneeHint, stringValue) && validField(x.action, stringValue) &&
    (x.end === undefined || validEnd(x.end)) &&
    (x.repeat === undefined || validRepeat(x.repeat)) &&
    (x.location === undefined || validLocation(x.location)) &&
    (x.additionalInfo === undefined || validAdditionalInfo(x.additionalInfo)) &&
    (x.moreDates === undefined || (Array.isArray(x.moreDates) && x.moreDates.length <= MAX_EXTRA_DATES && x.moreDates.every(validExtraDate))) &&
    (x.barcode === undefined || validBarcode(x.barcode));
}
/** Names of the fields to review; the parts of the place come as "location.city", of the end as "end.time". */
export function highUncertaintyFields(x: ExtractionV1): string[] {
  const { schemaVersion: _version, location, additionalInfo, end, repeat, moreDates: _more, barcode: _code, ...fields } = x;
  const doubtful = Object.entries(fields)
    .filter(([, value]) => value?.uncertainty === 'high')
    .map(([key]) => key);
  const doubtfulParts = LOCATION_PARTS
    .filter(part => location?.[part]?.uncertainty === 'high')
    .map(part => `location.${part}`);
  const doubtfulInfo = additionalInfo?.text.uncertainty === 'high' ? ['additionalInfo'] : [];
  const doubtfulEnd = (['date', 'time'] as const).filter(part => end?.[part].uncertainty === 'high').map(part => `end.${part}`);
  const doubtfulRepeat = repeat?.rule.uncertainty === 'high' ? ['repeat'] : [];
  return [...doubtful, ...doubtfulRepeat, ...doubtfulEnd, ...doubtfulParts, ...doubtfulInfo].sort();
}

/** The filled parts of the place, or null when none was given. */
export function confirmedLocation(location: ExtractedLocation | undefined): RecordLocation | null {
  const result: RecordLocation = {};
  for (const part of LOCATION_PARTS) {
    const value = location?.[part]?.value?.trim();
    if (value) result[part] = value;
  }
  return Object.keys(result).length > 0 ? result : null;
}

export function canConfirm(x: ExtractionV1, reviewedUncertainFields: string[]): boolean {
  if (x.title.value === null || x.title.uncertainty === 'missing' ||
      x.dueDate.value === null || x.dueDate.uncertainty === 'missing') return false;
  if (new Set(reviewedUncertainFields).size !== reviewedUncertainFields.length) return false;
  const requiredReview = highUncertaintyFields(x);
  const submittedReview = [...reviewedUncertainFields].sort();
  return requiredReview.length === submittedReview.length &&
    requiredReview.every((field, index) => field === submittedReview[index]);
}

export interface ConfirmedEventV1 {
  sourceDocumentId: string;
  category: Category | null;
  title: string;
  dueDate: string;
  timezone: string;
  amountMinor: number | null;
  currency: string | null;
  assigneeUid: string;
  assigneeHint: string | null;
  action: string | null;
  /** Absent in events confirmed before this field existed. */
  location?: RecordLocation | null;
  status: 'confirmed';
  confirmedBy: string;
}

export function buildConfirmedEvent(
  x: ExtractionV1,
  sourceDocumentId: string,
  timezone: string,
  confirmedBy: string,
  assigneeUid: string
): ConfirmedEventV1 {
  if (x.title.value === null || x.dueDate.value === null) {
    throw new Error('Required title and date must be present before confirmation.');
  }
  return {
    sourceDocumentId,
    category: x.category.value,
    title: x.title.value,
    dueDate: x.dueDate.value,
    timezone,
    amountMinor: x.amountMinor.value,
    currency: x.currency.value,
    assigneeUid,
    assigneeHint: x.assigneeHint.value,
    action: x.action.value,
    location: confirmedLocation(x.location),
    status: 'confirmed',
    confirmedBy
  };
}
