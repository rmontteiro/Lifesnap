import { formatRule, occurrences, parseRule, type RepeatRule } from '@lifesnap/shared';
import { addDays, addMonths, formatDateBr, fromDateIso, isDateIso, toDateIso } from './agendaLogic';
import { t, lang } from '../i18n';

const WEEKDAYS = [t('domingo'), t('segunda-feira'), t('terça-feira'), t('quarta-feira'), t('quinta-feira'), t('sexta-feira'), t('sábado')];
const MONTHS = [t('janeiro'), t('fevereiro'), t('março'), t('abril'), t('maio'), t('junho'), t('julho'), t('agosto'), t('setembro'), t('outubro'), t('novembro'), t('dezembro')];
const ORDINALS = [t('primeiro'), t('segundo'), t('terceiro'), t('quarto')];
const WORKDAYS = [1, 2, 3, 4, 5];

/** "segunda segunda-feira", "último domingo". */
function nthLabel(week: number, day: number): string {
  const feminine = day >= 1 && day <= 5;
  const ordinal = week === -1 ? t('último') : ORDINALS[week - 1];
  // Only Portuguese has feminine weekdays.
  return `${feminine && lang === 'pt' ? ordinal.replace(/o$/, 'a') : ordinal} ${WEEKDAYS[day]}`;
}

/** "na segunda segunda-feira", "on the second Monday", "el segundo lunes". */
function onThe({ week, day }: { week: number; day: number }): string {
  const label = nthLabel(week, day);
  if (lang === 'en') return `on the ${label}`;
  if (lang === 'es') return `el ${label}`;
  return `${day === 0 || day === 6 ? 'no' : 'na'} ${label}`;
}

/** Which "nth weekday of the month" a date is; from the fifth on it is the last one. */
export function nthOf(date: string): { week: number; day: number } {
  const d = fromDateIso(date);
  const week = Math.ceil(d.getDate() / 7);
  return { week: week > 4 ? -1 : week, day: d.getDay() };
}

const isLastDayOfMonth = (date: string) => toDateIso(addDays(fromDateIso(date), 1)).endsWith('-01');

/** The choices offered for an event on that date, like Google Calendar's list. */
export function repeatChoices(date: string): Array<{ value: string; label: string }> {
  const d = fromDateIso(date);
  const nth = nthOf(date);
  const rules: Array<string> = [
    'FREQ=DAILY',
    'FREQ=WEEKLY',
    'FREQ=MONTHLY',
    formatRule({ freq: 'MONTHLY', interval: 1, nth }),
    ...(isLastDayOfMonth(date) ? ['FREQ=MONTHLY;BYMONTHDAY=-1'] : []),
    'FREQ=YEARLY',
    ...(d.getDay() >= 1 && d.getDay() <= 5 ? ['FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR'] : []),
  ];
  return rules.map(value => ({ value, label: describeRule(value, date) }));
}

/** "Semanal: cada segunda-feira", "A cada 2 semanas: segunda e quarta, até 30/06/2027". */
export function describeRule(repeat: string | null | undefined, date: string): string {
  const rule = parseRule(repeat);
  if (!rule || !isDateIso(date)) return t('Não se repete');
  const d = fromDateIso(date);
  const many = rule.interval > 1;
  const days = rule.byDay ?? [d.getDay()];
  const names = days.map(day => WEEKDAYS[day].replace('-feira', ''));
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} ${t('e')} ${names[names.length - 1]}` : WEEKDAYS[days[0]];
  let text: string;
  if (rule.freq === 'DAILY') {
    text = many ? t('A cada {0} dias', rule.interval) : t('Todos os dias');
  } else if (rule.freq === 'WEEKLY') {
    const workdays = !many && days.length === 5 && WORKDAYS.every(w => days.includes(w));
    text = workdays ? t('Dias úteis (segunda a sexta)') : many ? t('A cada {0} semanas: {1}', rule.interval, list) : t('Semanal: {0}', list);
  } else if (rule.freq === 'MONTHLY') {
    const when = rule.nth
      ? onThe(rule.nth)
      : rule.monthDay === -1
        ? t('no último dia')
        : t('no dia {0}', rule.monthDay ?? d.getDate());
    text = many ? t('A cada {0} meses {1}', rule.interval, when) : t('Mensal {0}', when);
  } else {
    const when = t('{0} de {1}', d.getDate(), MONTHS[d.getMonth()]);
    text = many ? t('A cada {0} anos em {1}', rule.interval, when) : t('Anual em {0}', when);
  }
  if (rule.until) return t('{0}, até {1}', text, formatDateBr(rule.until));
  if (rule.count) return `${text}, ${rule.count === 1 ? t('1 vez') : t('{0} vezes', rule.count)}`;
  return text;
}

/** A rule tied to the weekday or month day of the start follows it to the new date. */
export function movedRule(repeat: string, from: string, to: string): string {
  const rule = parseRule(repeat);
  if (!rule || !isDateIso(from) || !isDateIso(to) || from === to) return repeat;
  const next: RepeatRule = { ...rule };
  const oldDay = fromDateIso(from).getDay();
  if (next.byDay?.length === 1 && next.byDay[0] === oldDay) next.byDay = [fromDateIso(to).getDay()];
  if (next.nth) {
    const before = nthOf(from);
    if (before.week === next.nth.week && before.day === next.nth.day) next.nth = nthOf(to);
  }
  if (next.monthDay && next.monthDay > 0 && next.monthDay === fromDateIso(from).getDate()) next.monthDay = fromDateIso(to).getDate();
  if (next.until && next.until < to) next.until = toDateIso(addMonths(fromDateIso(to), 3));
  return formatRule(next);
}

/** The first dates, to show what a rule does. */
export function nextDates(repeat: string, start: string, how = 4): string[] {
  return occurrences(repeat, start, start, toDateIso(addMonths(fromDateIso(start), 12 * 10))).slice(0, how);
}
