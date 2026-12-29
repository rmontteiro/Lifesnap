/** Colours shared by the screens. Each category and each family member gets its own colour, like calendars do. */
export const colors = {
  background: '#0f1220',
  surface: '#1a1f33',
  surfaceRaised: '#232a45',
  border: '#2d355c',
  /** White text on it has a contrast of 4.8:1. */
  primary: '#5261f5',
  /** Links and icons on dark surfaces. */
  link: '#8f9bff',
  placeholder: '#8f96b8',
  /** Text on top of a category colour. */
  onCategory: '#151930',
  text: '#ffffff',
  textSoft: '#cdd3ea',
  textMuted: '#9aa0b4',
  warn: '#ffb36b',
  danger: '#c0392b',
  success: '#2ecc71',
};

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
  { value: 'tomato', label: 'Vermelho', hex: '#ff6b6b' },
  { value: 'tangerine', label: 'Laranja', hex: '#ff922b' },
  { value: 'banana', label: 'Amarelo', hex: '#ffd43b' },
  { value: 'basil', label: 'Verde', hex: '#2ecc71' },
  { value: 'peacock', label: 'Azul', hex: '#4dabf7' },
  { value: 'lavender', label: 'Lavanda', hex: '#8f9bff' },
  { value: 'grape', label: 'Roxo', hex: '#b197fc' },
  { value: 'graphite', label: 'Grafite', hex: '#9aa0b4' },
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
