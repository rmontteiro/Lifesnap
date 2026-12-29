/**
 * The app's three languages. Portuguese is the source: the text in the code is the key, and
 * `strings.ts` holds its English and Spanish. The language follows the phone and is fixed when the app
 * starts (Android restarts the app when the phone's language changes).
 */
import { I18nManager } from 'react-native';
import { STRINGS } from './strings';

export type Lang = 'pt' | 'en' | 'es';

/** Any language other than the three gets English. */
export function langFor(tag: string | null | undefined): Lang {
  const code = (tag ?? '').slice(0, 2).toLowerCase();
  return code === 'pt' || code === 'es' ? code : 'en';
}

function phoneLocale(): string {
  const fromPhone = (I18nManager?.getConstants?.() as { localeIdentifier?: string } | undefined)?.localeIdentifier;
  return fromPhone || Intl.DateTimeFormat().resolvedOptions().locale;
}

export let lang: Lang = langFor(phoneLocale());

/** For tests. Text built when a module loads keeps the language it loaded with. */
export function setLanguage(next: Lang): void {
  lang = next;
}

/** The locale for dates. */
export const dateLocale = (): string => ({ pt: 'pt-BR', en: 'en-US', es: 'es-ES' })[lang];

/** The text in the phone's language; `{0}`, `{1}`… take the arguments, as a template literal would. */
export function t(source: string, ...args: unknown[]): string {
  const entry = lang === 'pt' ? undefined : STRINGS[source];
  const text = entry ? entry[lang === 'en' ? 0 : 1] : source;
  return args.length ? text.replace(/\{(\d)\}/g, (_, i) => String(args[Number(i)])) : text;
}

const two = (n: number) => String(n).padStart(2, '0');

/** Day and month in numbers: 18/12, or 12/18 in English. */
export function dayMonth(d: Date): string {
  return lang === 'en' ? `${two(d.getMonth() + 1)}/${two(d.getDate())}` : `${two(d.getDate())}/${two(d.getMonth() + 1)}`;
}

export const dayMonthYear = (d: Date): string => `${dayMonth(d)}/${d.getFullYear()}`;
