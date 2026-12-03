export type Uncertainty = 'low' | 'high' | 'missing';
export interface Field<T> { value: T | null; uncertainty: Uncertainty }
export type Category = 'bill' | 'prescription' | 'school' | 'other';
export interface ExtractionV1 {
  schemaVersion: 1;
  category: Field<Category>;
  title: Field<string>;
  dueDate: Field<string>;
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
const amountValue = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const currencyValue = (v: unknown): v is string => typeof v === 'string' && /^[A-Z]{3}$/.test(v);
export function isExtractionV1(input: unknown): input is ExtractionV1 {
  if (!input || typeof input !== 'object') return false;
  const x = input as Record<string, unknown>;
  return x.schemaVersion === 1 &&
    validField(x.category, (v): v is Category => typeof v === 'string' && categories.has(v as Category)) &&
    validField(x.title, stringValue) && validField(x.dueDate, dateValue) &&
    validField(x.amountMinor, amountValue) && validField(x.currency, currencyValue) &&
    validField(x.assigneeHint, stringValue) && validField(x.action, stringValue);
}
export function canConfirm(x: ExtractionV1, reviewedUncertainFields: string[]): boolean {
  const required = [x.title, x.dueDate];
  if (required.some(f => f.value === null || f.uncertainty === 'missing')) return false;
  const fields = Object.entries(x).filter(([key]) => key !== 'schemaVersion');
  return fields.every(([key, value]) => {
    const field = value as Field<unknown>;
    return field.uncertainty !== 'high' || reviewedUncertainFields.includes(key);
  });
}
