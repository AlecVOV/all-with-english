/**
 * Spaced repetition (Leitner boxes) for the flashcards, per lesson, in this
 * browser only. "Nhớ rồi" moves a word up a box and waits longer before it is
 * due again; "Chưa nhớ" sends it back to box 1, due today. Words never
 * reviewed are due.
 */
import { addDays, readJson, writeJson, type Store } from './localStore';

/** days to wait after reaching box 1…5 */
export const BOX_DAYS = [0, 1, 3, 7, 14] as const;
export const MAX_BOX = BOX_DAYS.length;

export interface CardState {
  box: number;
  due: string;
}
export type SrsState = Record<string, CardState>;

const key = (wordSetId: string) => `wordrain:srs:${wordSetId}`;

export function loadSrs(store: Store | null, wordSetId: string): SrsState {
  const raw = readJson<unknown>(store, key(wordSetId), {});
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: SrsState = {};
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    const c = v as Partial<CardState>;
    if (typeof c?.box === 'number' && typeof c.due === 'string') out[id] = { box: Math.min(MAX_BOX, Math.max(1, c.box)), due: c.due };
  }
  return out;
}

export function saveSrs(store: Store | null, wordSetId: string, state: SrsState) {
  writeJson(store, key(wordSetId), state);
}

export function isDue(state: SrsState, wordId: string, today: string): boolean {
  const c = state[wordId];
  return !c || c.due <= today;
}

/** Words due today (never-seen words included), in the lesson's order. */
export function dueWords<W extends { id: string }>(words: readonly W[], state: SrsState, today: string): W[] {
  return words.filter((w) => isDue(state, w.id, today));
}

/** The card's state after one answer. */
export function grade(current: CardState | undefined, remembered: boolean, today: string): CardState {
  const box = remembered ? Math.min(MAX_BOX, (current?.box ?? 0) + 1) : 1;
  return { box, due: addDays(today, remembered ? BOX_DAYS[box - 1]! : 0) };
}

/** How many of the lesson's words sit in each box (index 0 = never reviewed). */
export function boxCounts(words: readonly { id: string }[], state: SrsState): number[] {
  const counts = Array.from({ length: MAX_BOX + 1 }, () => 0);
  for (const w of words) counts[state[w.id]?.box ?? 0]!++;
  return counts;
}
