/**
 * Best points per lesson, kept in this browser only (localStorage, no AWS):
 * key `wordrain:best:<wordSetId>` → JSON object { <variant>: points }.
 * The variant is scoreVariant(): the plain speed for the original game
 * (practice rule), so records kept before modes existed still count.
 */
const PREFIX = 'wordrain:best:';

type Records = Record<string, number>;

/** Record slot for a way of playing: 'fast' (typing, practice), 'lives-fast', 'reverse-lives-fast', … */
export function scoreVariant(speed: string, rule: string = 'practice', style: string = 'type'): string {
  return [style !== 'type' && style, rule !== 'practice' && rule, speed].filter(Boolean).join('-');
}

export interface HighScoreResult {
  /** the record after this round */
  best: number;
  /** the record before this round, null if there was none */
  previous: number | null;
  /** this round beat an existing record */
  isNew: boolean;
}

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null; // access can throw in some privacy modes
  }
}

function read(store: Storage | null, wordSetId: string): Records {
  try {
    const raw = store?.getItem(PREFIX + wordSetId);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Records = {};
    for (const [k, v] of Object.entries(parsed)) if (typeof v === 'number' && Number.isFinite(v) && v >= 0) out[k] = v;
    return out;
  } catch {
    return {}; // corrupt value: start over rather than break the result screen
  }
}

export function readBest(wordSetId: string, variant: string, store = storage()): number | null {
  return read(store, wordSetId)[variant] ?? null;
}

/** Save `points` if it beats the record for this lesson + variant. */
export function recordScore(wordSetId: string, variant: string, points: number, store = storage()): HighScoreResult {
  const records = read(store, wordSetId);
  const previous = records[variant] ?? null;
  const better = points > 0 && (previous === null || points > previous);
  if (better) {
    records[variant] = points;
    try {
      store?.setItem(PREFIX + wordSetId, JSON.stringify(records));
    } catch {
      // storage full or blocked: the record just is not kept
    }
  }
  return { best: better ? points : (previous ?? 0), previous, isNew: better && previous !== null };
}
