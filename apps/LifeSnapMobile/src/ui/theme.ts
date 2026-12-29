import { DynamicColorIOS, Platform, PlatformColor, useColorScheme, type ColorValue } from 'react-native';
import { LIGHT_COLORS } from './lightColors';
import { t } from '../i18n';

/**
 * Colours shared by the screens. On Android they come from res/values (light) and res/values-night
 * (dark); on iPhone, from here and lightColors.ts. Either way the app follows the phone. Each category and each family member gets its own colour,
 * like calendars do.
 */
const tone = (name: keyof typeof LIGHT_COLORS, dark: string): ColorValue =>
  Platform.OS === 'android' ? PlatformColor(`@color/ls_${name}`) : DynamicColorIOS({ light: LIGHT_COLORS[name], dark });

export const colors = {
  background: tone('background', '#0f1220'),
  surface: tone('surface', '#1a1f33'),
  surfaceRaised: tone('surface_raised', '#232a45'),
  border: tone('border', '#2d355c'),
  /** White text on it has a contrast of 4.8:1 or more. */
  primary: tone('primary', '#5261f5'),
  onPrimary: tone('on_primary', '#FFFFFF'),
  /** Selected tab. */
  primarySoft: tone('primary_soft', '#2a3160'),
  /** Links and icons on surfaces. */
  link: tone('link', '#8f9bff'),
  placeholder: tone('placeholder', '#8f96b8'),
  text: tone('text', '#ffffff'),
  textSoft: tone('text_soft', '#cdd3ea'),
  textMuted: tone('text_muted', '#9aa0b4'),
  /** Late. */
  warn: tone('warn', '#ffb36b'),
  warnSoft: tone('warn_soft', '#3a2718'),
  /** Background of a destructive button, with white text. */
  danger: tone('danger', '#c0392b'),
  dangerText: tone('danger_text', '#ff8a80'),
  dangerSoft: tone('danger_soft', '#3a1a1f'),
  success: tone('success', '#2ecc71'),
  onSuccess: tone('on_success', '#04240f'),
  /** A field the AI is not sure about. */
  doubtBackground: tone('doubt_background', '#332b17'),
  doubtBorder: tone('doubt_border', '#d8b64c'),
  doubtText: tone('doubt_text', '#f2e3b3'),
  /** The opposite of the screen. */
  snackbar: tone('snackbar', '#e8eaf6'),
  snackbarText: tone('snackbar_text', '#151930'),
  snackbarAction: tone('snackbar_action', '#3d4adb'),
  /** Text on top of a category or member colour, which is light in both themes. */
  onCategory: '#151930',
};

/** React Navigation computes with these, so it needs the values and not the resources. */
export const NAVIGATION_COLORS = {
  light: { background: '#F5F6FC', card: '#FFFFFF', text: '#14172B', border: '#DEE1F0', primary: '#4B57E8' },
  dark: { background: '#0f1220', card: '#1a1f33', text: '#ffffff', border: '#2d355c', primary: '#5261f5' },
};

export const useDarkTheme = () => useColorScheme() !== 'light';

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
