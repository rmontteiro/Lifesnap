export interface Selection { start: number; end: number }

/** Makes the selected text bold; with nothing selected, leaves the marks ready to type between. */
export function boldSelection(text: string, { start, end }: Selection): string {
  const [from, to] = [Math.min(start, end, text.length), Math.min(Math.max(start, end), text.length)];
  const chosen = text.slice(from, to).trim() || 'negrito';
  return `${text.slice(0, from)}**${chosen}**${text.slice(to)}`;
}

/** Turns the line where the cursor is into a list item (or starts one on a new line). */
export function listLine(text: string, { start }: Selection): string {
  const at = Math.min(start, text.length);
  const lineStart = text.lastIndexOf('\n', at - 1) + 1;
  const rest = text.slice(lineStart);
  if (rest.startsWith('- ')) return `${text}\n- `;
  return `${text.slice(0, lineStart)}- ${rest}`;
}
