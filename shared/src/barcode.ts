/**
 * Brazilian boleto "linha digitável": 47 digits (bank slip) or 48 (utility bills and taxes, starting
 * with 8). The check digits only prove the number was read correctly, never who receives the money.
 */
export const barcodeDigits = (text: unknown): string => (typeof text === 'string' ? text.replace(/[\s.\-]/g, '') : '');

function mod10(digits: string): number {
  let sum = 0;
  for (let i = digits.length - 1, weight = 2; i >= 0; i -= 1, weight = 3 - weight) {
    const product = Number(digits[i]) * weight;
    sum += product > 9 ? product - 9 : product;
  }
  return (10 - (sum % 10)) % 10;
}

function weighted11(digits: string): number {
  let sum = 0;
  for (let i = digits.length - 1, weight = 2; i >= 0; i -= 1, weight = weight === 9 ? 2 : weight + 1) {
    sum += Number(digits[i]) * weight;
  }
  return sum % 11;
}

function validBankSlip(d: string): boolean {
  const fields = [[0, 9], [10, 20], [21, 31]];
  if (fields.some(([from, to]) => mod10(d.slice(from, to)) !== Number(d[to]))) return false;
  const withoutCheck = d.slice(0, 4) + d.slice(33, 47) + d.slice(4, 9) + d.slice(10, 20) + d.slice(21, 31);
  const dv = 11 - weighted11(withoutCheck);
  return Number(d[32]) === (dv > 9 ? 1 : dv);
}

/** The 44 digits of the bars of a 48-digit collection slip (each block of 12 ends with its own check). */
const collectionBars = (d: string) => [0, 12, 24, 36].map(from => d.slice(from, from + 11)).join('');

function validCollectionSlip(d: string): boolean {
  if (!'6789'.includes(d[2])) return false;
  const check = d[2] === '6' || d[2] === '7'
    ? mod10
    : (digits: string) => { const rest = weighted11(digits); return rest < 2 ? 0 : rest === 10 ? 1 : 11 - rest; };
  if ([0, 12, 24, 36].some(from => check(d.slice(from, from + 11)) !== Number(d[from + 11]))) return false;
  const bars = collectionBars(d);
  return check(bars.slice(0, 3) + bars.slice(4)) === Number(bars[3]);
}

export function validBarcode(text: unknown): boolean {
  const d = barcodeDigits(text);
  if (/^\d{47}$/.test(d) && d[0] !== '8') return validBankSlip(d);
  return /^8\d{47}$/.test(d) && validCollectionSlip(d);
}

/** The amount written inside a valid code, in cents; null when the code does not carry one. */
export function barcodeAmountMinor(text: unknown): number | null {
  if (!validBarcode(text)) return null;
  const d = barcodeDigits(text);
  if (d.length === 47) return Number(d.slice(37)) || null;
  if (d[2] !== '6' && d[2] !== '8') return null;
  return Number(collectionBars(d).slice(4, 15)) || null;
}

/** In the groups printed on the slip, to compare by eye. */
export function formatBarcode(text: unknown): string {
  const d = barcodeDigits(text);
  if (d.length === 48) return [0, 12, 24, 36].map(from => `${d.slice(from, from + 11)}-${d[from + 11]}`).join(' ');
  if (d.length === 47) {
    return `${d.slice(0, 5)}.${d.slice(5, 10)} ${d.slice(10, 15)}.${d.slice(15, 21)} ${d.slice(21, 26)}.${d.slice(26, 32)} ${d[32]} ${d.slice(33)}`;
  }
  return d;
}
