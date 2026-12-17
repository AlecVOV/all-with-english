import { normalizeAnswer, type GameWord } from '../composables/useGameState';

/**
 * Two small games on a lesson's words, all client-side (no AWS):
 * - Ghép cặp: a memory grid of face-down cards, an English word and its
 *   meaning make a pair.
 * - Điền chữ: the word with some letters hidden plus its meaning; type the
 *   whole word.
 */

function shuffle<T>(items: readonly T[], rand: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

const sameText = (a: string, b: string) => a.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase() === b.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();

// ---------- Ghép cặp ----------

export const MATCH_PAIRS = 6;

export interface MatchCard {
  /** position-independent key */
  key: string;
  /** the word id both cards of a pair share */
  pairId: string;
  side: 'term' | 'meaning';
  text: string;
  /** the term card's part of speech (round 11) */
  pos?: string | null;
}

/**
 * Up to `pairs` random words, two cards each, shuffled. Words whose meaning
 * (or term) repeats one already picked are skipped, so every card has exactly
 * one partner.
 */
export function dealMatch(words: readonly GameWord[], pairs = MATCH_PAIRS, rand: () => number = Math.random): MatchCard[] {
  const picked: GameWord[] = [];
  for (const w of shuffle(words, rand)) {
    if (picked.length >= pairs) break;
    if (picked.some((p) => sameText(p.meaning, w.meaning) || sameText(p.term, w.term))) continue;
    picked.push(w);
  }
  const cards = picked.flatMap((w) => [
    { key: `${w.id}:t`, pairId: w.id, side: 'term' as const, text: w.term, ...(w.pos ? { pos: w.pos } : {}) },
    { key: `${w.id}:m`, pairId: w.id, side: 'meaning' as const, text: w.meaning },
  ]);
  return shuffle(cards, rand);
}

export type FlipResult = 'open' | 'match' | 'miss' | null;

/**
 * The memory game's rules, without timers: open() turns a card up; the second
 * card of a turn either matches (both stay up) or misses, after which the
 * caller shows them for a moment and calls closeMissed().
 */
export function createMatchGame(cards: readonly MatchCard[]) {
  const matched = new Set<string>();
  let open: number[] = [];
  let moves = 0;

  return {
    get open() {
      return [...open];
    },
    get moves() {
      return moves;
    },
    isMatched: (i: number) => matched.has(cards[i]!.pairId),
    get done() {
      return cards.length > 0 && matched.size * 2 === cards.length;
    },
    /** Turn card i up. Null when it cannot be turned (already up, matched, or two cards waiting). */
    flip(i: number): FlipResult {
      const card = cards[i];
      if (!card || open.length >= 2 || open.includes(i) || matched.has(card.pairId)) return null;
      open.push(i);
      if (open.length < 2) return 'open';
      moves++;
      const [a, b] = open.map((k) => cards[k]!);
      if (a!.pairId === b!.pairId) {
        matched.add(a!.pairId);
        open = [];
        return 'match';
      }
      return 'miss';
    },
    /** Turn a missed pair face down again. */
    closeMissed() {
      if (open.length === 2) open = [];
    },
  };
}

// ---------- Điền chữ ----------

export const SPELL_ROUND = 10;
/** share of the letters hidden (the first letter always stays) */
export const SPELL_HIDE = 0.4;

/**
 * The word with about SPELL_HIDE of its letters replaced by "_". The first
 * letter, spaces and punctuation stay; at least one letter is hidden when the
 * word has more than one.
 */
export function gapWord(term: string, rand: () => number = Math.random): string {
  const t = normalizeAnswer(term);
  const letters = [...t].map((ch, i) => ({ ch, i })).filter(({ ch, i }) => i > 0 && /\p{L}|\p{N}/u.test(ch));
  if (!letters.length) return t;
  const hide = Math.max(1, Math.round(letters.length * SPELL_HIDE));
  const hidden = new Set(shuffle(letters, rand).slice(0, hide).map((l) => l.i));
  return [...t].map((ch, i) => (hidden.has(i) ? '_' : ch)).join('');
}

export interface SpellQuestion extends GameWord {
  pattern: string;
}

/** SPELL_ROUND random words (fewer if the lesson is smaller), each with its gaps. */
export function dealSpell(words: readonly GameWord[], n = SPELL_ROUND, rand: () => number = Math.random): SpellQuestion[] {
  return shuffle(words, rand)
    .slice(0, n)
    .map((w) => ({ ...w, pattern: gapWord(w.term, rand) }));
}

export function spellCorrect(term: string, typed: string): boolean {
  const t = normalizeAnswer(typed);
  return t.length > 0 && t === normalizeAnswer(term);
}
