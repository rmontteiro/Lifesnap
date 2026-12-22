export type Uncertainty = 'low' | 'high' | 'missing';
export interface Field<T> { value: T | null; uncertainty: Uncertainty }
export type Category = 'bill' | 'prescription' | 'school' | 'other';
export interface ExtractionV1 {
  schemaVersion: 1;
  category: Field<Category>;
  title: Field<string>;
  dueDate: Field<string>;
  /** Time of day (HH:MM). Optional: extractions made before this field existed do not have it. */
  dueTime?: Field<string>;
  amountMinor: Field<number>;
  currency: Field<string>;
  assigneeHint: Field<string>;
  action: Field<string>;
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
export function isExtractionV1(input: unknown): input is ExtractionV1 {
  if (!input || typeof input !== 'object') return false;
  const x = input as Record<string, unknown>;
  return x.schemaVersion === 1 &&
    validField(x.category, (v): v is Category => typeof v === 'string' && categories.has(v as Category)) &&
    validField(x.title, stringValue) && validField(x.dueDate, dateValue) &&
    (x.dueTime === undefined || validField(x.dueTime, timeValue)) &&
    validField(x.amountMinor, amountValue) && validField(x.currency, currencyValue) &&
    validField(x.assigneeHint, stringValue) && validField(x.action, stringValue);
}
export function highUncertaintyFields(x: ExtractionV1): string[] {
  return Object.entries(x)
    .filter(([key, value]) => key !== 'schemaVersion' && (value as Field<unknown>).uncertainty === 'high')
    .map(([key]) => key)
    .sort();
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
    status: 'confirmed',
    confirmedBy
  };
}
