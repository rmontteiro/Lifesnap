import { Platform, PlatformColor, type ColorValue } from 'react-native';
import { LIGHT_COLORS } from './lightColors';
import { t } from '../i18n';

/**
 * Colours shared by the screens. The app has one, light, look. On Android they come from
 * res/values/colors.xml; on iPhone, from lightColors.ts. Each category and each family member gets
 * its own colour, like calendars do.
 */
const tone = (name: keyof typeof LIGHT_COLORS): ColorValue =>
  Platform.OS === 'android' ? PlatformColor(`@color/ls_${name}`) : LIGHT_COLORS[name];

export const colors = {
  background: tone('background'),
  surface: tone('surface'),
  surfaceRaised: tone('surface_raised'),
  border: tone('border'),
  /** White text on it has a contrast of 4.8:1 or more. */
  primary: tone('primary'),
  onPrimary: tone('on_primary'),
  /** Selected tab. */
  primarySoft: tone('primary_soft'),
  /** Links and icons on surfaces. */
  link: tone('link'),
  placeholder: tone('placeholder'),
  text: tone('text'),
  textSoft: tone('text_soft'),
  textMuted: tone('text_muted'),
  /** Late. */
  warn: tone('warn'),
  warnSoft: tone('warn_soft'),
  /** Background of a destructive button, with white text. */
  danger: tone('danger'),
  dangerText: tone('danger_text'),
  dangerSoft: tone('danger_soft'),
  success: tone('success'),
  onSuccess: tone('on_success'),
  /** A field the AI is not sure about. */
  doubtBackground: tone('doubt_background'),
  doubtBorder: tone('doubt_border'),
  doubtText: tone('doubt_text'),
  /** The opposite of the screen. */
  snackbar: tone('snackbar'),
  snackbarText: tone('snackbar_text'),
  snackbarAction: tone('snackbar_action'),
  /** Text on top of a category or member colour, which is light. */
  onCategory: '#151930',
};

/** React Navigation computes with these, so it needs the values and not the resources. */
export const NAVIGATION_COLORS = { background: '#F5F6FC', card: '#FFFFFF', text: '#14172B', border: '#DEE1F0', primary: '#4B57E8' };

export const CATEGORY_COLORS: Record<string, string> = {
  bill: '#f5a524',
  prescription: '#ef5da8',
  school: '#4dabf7',
  other: '#8f9bff',
};

export function categoryColor(category?: string | null): string {
  return CATEGORY_COLORS[category ?? 'other'] ?? CATEGORY_COLORS.other;
}

/** Colours the person may give an event instead of the category's. */
export const EVENT_COLORS: Array<{ value: string; label: string; hex: string }> = [
  { value: 'tomato', label: t('Vermelho'), hex: '#ff6b6b' },
  { value: 'tangerine', label: t('Laranja'), hex: '#ff922b' },
  { value: 'banana', label: t('Amarelo'), hex: '#ffd43b' },
  { value: 'basil', label: t('Verde'), hex: '#2ecc71' },
  { value: 'peacock', label: t('Azul'), hex: '#4dabf7' },
  { value: 'lavender', label: t('Lavanda'), hex: '#8f9bff' },
  { value: 'grape', label: t('Roxo'), hex: '#b197fc' },
  { value: 'graphite', label: t('Grafite'), hex: '#9aa0b4' },
];

export function eventColor(e: { color?: string | null; category?: string | null }): string {
  return EVENT_COLORS.find(c => c.value === e.color)?.hex ?? categoryColor(e.category);
}

const MEMBER_PALETTE = ['#2ecc71', '#4dabf7', '#f783ac', '#ffd43b', '#b197fc', '#ff922b', '#63e6be', '#ff6b6b'];

/** Stable colour for a family member, from their id. */
export function memberColor(uid?: string | null): string {
  if (!uid) return MEMBER_PALETTE[0];
  let h = 0;
  for (let i = 0; i < uid.length; i++) h = (h * 31 + uid.charCodeAt(i)) >>> 0;
  return MEMBER_PALETTE[h % MEMBER_PALETTE.length];
}
