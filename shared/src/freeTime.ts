/**
 * Finds times when everybody is free. Pure and without time zones: every moment is a number of
 * milliseconds since 1970, so the phone (which knows the zones) builds the search windows and the
 * blocks, and phone and server do the same exact calculation.
 */
export interface Span { from: number; to: number }
export interface PersonBusy { uid: string; blocks: Span[] }

export interface FreeSlot extends Span {}
export interface ClosestSlot extends Span {
  /** Who is busy then; empty when the slot is just shorter than asked. */
  busy: string[];
}
export interface FreeTimeResult {
  slots: FreeSlot[];
  /** Only when there are no slots: the longest free stretch and the time with fewest people busy. */
  shorter: ClosestSlot | null;
  fewestBusy: ClosestSlot | null;
}

export const MINUTE = 60_000;
/** Suggested starts fall on quarter hours. */
export const SLOT_STEP = 15 * MINUTE;
export const MAX_SLOTS = 10;
const MAX_PER_WINDOW = 3;

const up = (t: number) => Math.ceil(t / SLOT_STEP) * SLOT_STEP;

/** Overlapping and touching spans joined, in order. */
export function mergeSpans(spans: Span[]): Span[] {
  const out: Span[] = [];
  for (const s of spans.filter(x => x.to > x.from).sort((a, b) => a.from - b.from)) {
    const last = out[out.length - 1];
    if (last && s.from <= last.to) last.to = Math.max(last.to, s.to);
    else out.push({ from: s.from, to: s.to });
  }
  return out;
}

/** What is left of a window after taking the busy spans (already merged) out. */
function gaps(window: Span, busy: Span[]): Span[] {
  const out: Span[] = [];
  let at = window.from;
  for (const b of busy) {
    if (b.to <= at) continue;
    if (b.from >= window.to) break;
    if (b.from > at) out.push({ from: at, to: b.from });
    at = b.to;
  }
  if (at < window.to) out.push({ from: at, to: window.to });
  return out;
}

export const overlaps = (a: Span, b: Span) => a.from < b.to && b.from < a.to;

export function findFreeTime(windows: Span[], minutes: number, people: PersonBusy[]): FreeTimeResult {
  const length = minutes * MINUTE;
  const ordered = [...windows].sort((a, b) => a.from - b.from);
  const busy = mergeSpans(people.flatMap(p => p.blocks));
  const free = ordered.map(w => gaps(w, busy));

  // A few starts in each window, far enough apart to be real choices.
  const perWindow = free.map(list => {
    const found: FreeSlot[] = [];
    for (const gap of list) {
      for (let from = up(gap.from); found.length < MAX_PER_WINDOW && from + length <= gap.to; from += Math.max(length, 60 * MINUTE)) {
        found.push({ from, to: from + length });
      }
    }
    return found;
  });
  // The first of every window before the second of any, so the options cover more days.
  const slots: FreeSlot[] = [];
  for (let round = 0; round < MAX_PER_WINDOW && slots.length < MAX_SLOTS; round++) {
    for (const list of perWindow) if (list[round] && slots.length < MAX_SLOTS) slots.push(list[round]);
  }
  slots.sort((a, b) => a.from - b.from);
  if (slots.length) return { slots, shorter: null, fewestBusy: null };

  let shorter: ClosestSlot | null = null;
  for (const gap of free.flat()) {
    const from = up(gap.from);
    const size = Math.min(gap.to - from, length);
    if (size >= SLOT_STEP && (!shorter || size > shorter.to - shorter.from)) shorter = { from, to: from + size, busy: [] };
  }
  let fewestBusy: ClosestSlot | null = null;
  const merged = people.map(p => ({ uid: p.uid, blocks: mergeSpans(p.blocks) }));
  for (const w of ordered) {
    for (let from = up(w.from); from + length <= w.to; from += SLOT_STEP) {
      const slot = { from, to: from + length };
      const who = merged.filter(p => p.blocks.some(b => overlaps(b, slot))).map(p => p.uid);
      if (!fewestBusy || who.length < fewestBusy.busy.length) fewestBusy = { ...slot, busy: who };
    }
  }
  return { slots: [], shorter, fewestBusy };
}
