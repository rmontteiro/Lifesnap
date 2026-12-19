/** Colours shared by the screens. Each category and each family member gets its own colour, like calendars do. */
export const colors = {
  background: '#0f1220',
  surface: '#1a1f33',
  surfaceRaised: '#232a45',
  border: '#2d355c',
  primary: '#5b6cff',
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

const MEMBER_PALETTE = ['#2ecc71', '#4dabf7', '#f783ac', '#ffd43b', '#b197fc', '#ff922b', '#63e6be', '#ff6b6b'];

/** Stable colour for a family member, from their id. */
export function memberColor(uid?: string | null): string {
  if (!uid) return MEMBER_PALETTE[0];
  let h = 0;
  for (let i = 0; i < uid.length; i++) h = (h * 31 + uid.charCodeAt(i)) >>> 0;
  return MEMBER_PALETTE[h % MEMBER_PALETTE.length];
}
