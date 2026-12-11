/**
 * Word chain (nối từ): each word must start with the last letter of the one
 * before (apple → email → lick → kick → knife → egg …). Pure rules, shared by
 * the game against the computer and the online duel, so both sides of an
 * online match check moves the same way.
 *
 * - only letters a–z, at least 3 letters, no word twice in a game, and the
 *   word must be in the dictionary (a common-words list, plus the lesson's words)
 * - each side has HEARTS hearts; an invalid word costs a heart and the turn
 *   stays (the clock keeps running); running out of time costs a heart and
 *   passes the turn; no hearts left = lost
 * - points: 10 + 2 × letters, doubled for a word from the chosen lesson
 */

export const HEARTS = 3;
export const MIN_LETTERS = 3;
export const SECONDS_CHOICES = [10, 15, 20] as const;
export const DEFAULT_SECONDS = 15;
/** letters that start very few English words: ending on them is a trap */
export const RARE_ENDINGS = ['x', 'z', 'q'];

export type Side = 'A' | 'B';
export const other = (s: Side): Side => (s === 'A' ? 'B' : 'A');

export interface ChainEntry {
  word: string;
  by: Side;
  points: number;
  /** a word from the chosen lesson (points doubled) */
  lesson: boolean;
}

export interface ChainState {
  chain: ChainEntry[];
  turn: Side;
  hearts: Record<Side, number>;
  scores: Record<Side, number>;
  winner: Side | null;
  /** bumps on every move or penalty: an online client writes only if it still matches */
  turnNo: number;
}

export type Invalid = 'letters' | 'short' | 'start' | 'used' | 'unknown';

export const INVALID_TEXT: Record<Invalid, string> = {
  letters: 'chỉ dùng chữ cái a–z',
  short: `từ phải có ít nhất ${MIN_LETTERS} chữ`,
  start: 'sai chữ đầu',
  used: 'từ này đã dùng rồi',
  unknown: 'không có trong từ điển',
};

export interface Dictionary {
  has(word: string): boolean;
  /** unused-or-not words starting with a letter */
  startingWith(letter: string): readonly string[];
}

export function newGame(first: Side = 'A'): ChainState {
  return { chain: [], turn: first, hearts: { A: HEARTS, B: HEARTS }, scores: { A: 0, B: 0 }, winner: null, turnNo: 0 };
}

export const normalizeWord = (s: string) => s.trim().toLowerCase();

/** The letter the next word must start with (null before the first word). */
export function needLetter(state: ChainState): string | null {
  const last = state.chain.at(-1)?.word;
  return last ? last.at(-1)! : null;
}

export function checkWord(state: ChainState, raw: string, dict: Dictionary): Invalid | null {
  const word = normalizeWord(raw);
  if (!/^[a-z]+$/.test(word)) return 'letters';
  if (word.length < MIN_LETTERS) return 'short';
  const need = needLetter(state);
  if (need && word[0] !== need) return 'start';
  if (state.chain.some((e) => e.word === word)) return 'used';
  if (!dict.has(word)) return 'unknown';
  return null;
}

export function wordPoints(word: string, lesson: boolean): number {
  return (10 + 2 * word.length) * (lesson ? 2 : 1);
}

/** `side` loses a heart; the turn passes or stays. Used by the rules and to undo a bad online move. */
export function loseHeart(state: ChainState, side: Side, passTurn: boolean): ChainState {
  const hearts = { ...state.hearts, [side]: Math.max(0, state.hearts[side] - 1) };
  const winner = hearts[side] === 0 ? other(side) : null;
  return { ...state, hearts, winner, turn: passTurn && !winner ? other(side) : state.turn, turnNo: state.turnNo + 1 };
}

export type MoveResult = { ok: true; state: ChainState; entry: ChainEntry } | { ok: false; state: ChainState; reason: Invalid };

/** The side to move plays `raw`. Invalid → that side loses a heart and keeps the turn. */
export function playWord(state: ChainState, raw: string, dict: Dictionary, lessonWords: ReadonlySet<string> = new Set()): MoveResult {
  if (state.winner) return { ok: false, state, reason: 'used' };
  const reason = checkWord(state, raw, dict);
  if (reason) return { ok: false, state: loseHeart(state, state.turn, false), reason };
  const word = normalizeWord(raw);
  const lesson = lessonWords.has(word);
  const entry: ChainEntry = { word, by: state.turn, points: wordPoints(word, lesson), lesson };
  return {
    ok: true,
    entry,
    state: {
      ...state,
      chain: [...state.chain, entry],
      scores: { ...state.scores, [state.turn]: state.scores[state.turn] + entry.points },
      turn: other(state.turn),
      turnNo: state.turnNo + 1,
    },
  };
}

/** The side to move ran out of time: a heart lost, the turn passes. */
export function timeOut(state: ChainState): ChainState {
  if (state.winner) return state;
  return loseHeart(state, state.turn, true);
}

/** Did the winner trap the loser with a word ending in x, z or q? */
export function rareFinish(state: ChainState): boolean {
  if (!state.winner) return false;
  const last = [...state.chain].reverse().find((e) => e.by === state.winner);
  return !!last && RARE_ENDINGS.includes(last.word.at(-1)!);
}

export function longestWord(state: ChainState, side?: Side): number {
  return Math.max(0, ...state.chain.filter((e) => !side || e.by === side).map((e) => e.word.length));
}

// ---------- dictionary ----------

/** A dictionary from a word list (one word per line) plus the lesson's single words. */
export function makeDictionary(list: readonly string[], extra: Iterable<string> = []): Dictionary {
  const set = new Set<string>();
  const byLetter = new Map<string, string[]>();
  const add = (w: string) => {
    const word = normalizeWord(w);
    if (!/^[a-z]{3,}$/.test(word) || set.has(word)) return;
    set.add(word);
    const l = word[0]!;
    if (!byLetter.has(l)) byLetter.set(l, []);
    byLetter.get(l)!.push(word);
  };
  for (const w of list) add(w);
  for (const w of extra) add(w);
  return { has: (w) => set.has(normalizeWord(w)), startingWith: (l) => byLetter.get(l) ?? [] };
}

/** The lesson's terms that are single a–z words (multi-word terms cannot be played). */
export function lessonWordSet(terms: Iterable<string>): Set<string> {
  const out = new Set<string>();
  for (const t of terms) {
    const w = normalizeWord(t);
    if (/^[a-z]{3,}$/.test(w)) out.add(w);
  }
  return out;
}

// ---------- the computer ----------

export type Difficulty = 'easy' | 'medium' | 'hard';
export const DIFFICULTY_LABELS: Record<Difficulty, string> = { easy: 'Dễ', medium: 'Vừa', hard: 'Khó' };

export interface ComputerMove {
  /** null: the computer could not think of a word in time */
  word: string | null;
  /** how long it "thinks", in ms */
  thinkMs: number;
}

/**
 * Same dictionary and rules as the player.
 * - easy: short words, sometimes thinks for long (and now and then too long)
 * - medium: any word, now and then a long think
 * - hard: picks the word ending on the letter with the fewest unused words
 *   left to start with (x, z, q, y…), quickly
 */
export function computerMove(state: ChainState, dict: Dictionary, level: Difficulty, seconds: number, rand: () => number = Math.random): ComputerMove {
  const need = needLetter(state);
  const used = new Set(state.chain.map((e) => e.word));
  const letters = need ? [need] : 'abcdefghijklmnoprstw'.split('');
  const pool = letters.flatMap((l) => dict.startingWith(l)).filter((w) => !used.has(w));
  const limit = seconds * 1000;
  if (!pool.length) return { word: null, thinkMs: limit };

  if (level === 'easy') {
    const short = pool.filter((w) => w.length <= 5);
    const from = short.length ? short : pool;
    const slow = rand() < 0.3;
    const tooSlow = slow && rand() < 0.35;
    return {
      word: tooSlow ? null : from[Math.floor(rand() * from.length)]!,
      thinkMs: tooSlow ? limit : Math.round(slow ? limit * (0.55 + 0.3 * rand()) : 1200 + rand() * 2000),
    };
  }
  if (level === 'medium') {
    const tooSlow = rand() < 0.05;
    return {
      word: tooSlow ? null : pool[Math.floor(rand() * pool.length)]!,
      thinkMs: tooSlow ? limit : Math.round(1000 + rand() * Math.min(4000, limit * 0.5)),
    };
  }
  // hard: leave the player as few answers as possible
  const left = (l: string) => dict.startingWith(l).filter((w) => !used.has(w)).length;
  const cache = new Map<string, number>();
  const score = (w: string) => {
    const l = w.at(-1)!;
    if (!cache.has(l)) cache.set(l, left(l));
    return cache.get(l)!;
  };
  let best = pool[0]!;
  for (const w of pool) if (score(w) < score(best) || (score(w) === score(best) && w.length > best.length)) best = w;
  return { word: best, thinkMs: Math.round(800 + rand() * 1500) };
}

// ---------- online duel (ChainMatch rows) ----------

/** A ChainMatch row as AppSync returns it (chain is AWSJSON). */
export interface MatchRow {
  id: string;
  code: string;
  nameA: string;
  nameB?: string | null;
  status: 'waiting' | 'playing' | 'ended' | string;
  chain: unknown;
  turn: string;
  turnNo: number;
  deadline?: string | null;
  heartsA: number;
  heartsB: number;
  scoreA: number;
  scoreB: number;
  seconds: number;
  wordSetId?: string | null;
  winner?: string | null;
  updatedAt?: string | null;
}

export function parseChain(value: unknown): ChainEntry[] {
  let v = value;
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(v)) return [];
  return v.filter(
    (e): e is ChainEntry =>
      !!e && typeof e.word === 'string' && (e.by === 'A' || e.by === 'B') && typeof e.points === 'number' && typeof e.lesson === 'boolean',
  );
}

const side = (v: unknown): Side | null => (v === 'A' || v === 'B' ? v : null);

export function rowToState(row: MatchRow): ChainState {
  return {
    chain: parseChain(row.chain),
    turn: side(row.turn) ?? 'A',
    hearts: { A: row.heartsA, B: row.heartsB },
    scores: { A: row.scoreA, B: row.scoreB },
    winner: side(row.winner),
    turnNo: row.turnNo,
  };
}

/** The fields to write for a new state (the caller adds a deadline when the turn changes). */
export function statePatch(s: ChainState) {
  return {
    chain: JSON.stringify(s.chain),
    turn: s.turn,
    turnNo: s.turnNo,
    heartsA: s.hearts.A,
    heartsB: s.hearts.B,
    scoreA: s.scores.A,
    scoreB: s.scores.B,
    // winner is only ever written once there is one: AppSync refuses a guest's null there
    ...(s.winner ? { winner: s.winner, status: 'ended' } : {}),
  };
}

export interface Reconciled {
  /** the state to keep */
  state: ChainState;
  /** a move by the other device that breaks the rules: it is dropped and its player loses a heart */
  rejected: { word: string; by: Side; reason: Invalid | 'points' } | null;
}

/**
 * Check what the other device just wrote against the last state both agreed
 * on. A new word must be by the side whose turn it was, pass checkWord with
 * this device's dictionary and claim the right points; otherwise it is
 * rejected, and the returned state (one turnNo later) undoes it with a heart
 * lost, to be written back conditionally.
 */
export function reconcile(prev: ChainState, next: ChainState, dict: Dictionary, lessonWords: ReadonlySet<string>): Reconciled {
  if (next.turnNo <= prev.turnNo) return { state: prev, rejected: null };
  const added = next.chain.length - prev.chain.length;
  const samePrefix = prev.chain.every((e, i) => next.chain[i]?.word === e.word);
  if (added !== 1 || !samePrefix) return { state: next, rejected: null };
  const entry = next.chain.at(-1)!;
  const reason: Invalid | 'points' | null =
    entry.by !== prev.turn
      ? 'start'
      : (checkWord(prev, entry.word, dict) ??
        (entry.points !== wordPoints(entry.word, lessonWords.has(entry.word)) || entry.lesson !== lessonWords.has(entry.word) ? 'points' : null));
  if (!reason) return { state: next, rejected: null };
  const undone = loseHeart({ ...prev, turnNo: next.turnNo }, entry.by, false);
  return { state: undone, rejected: { word: entry.word, by: entry.by, reason } };
}
