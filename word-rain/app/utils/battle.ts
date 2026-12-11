/**
 * Live class battle, the parts that need no AWS: questions (meanings and a
 * hash of each answer, never the English word), scoring, the shared boss's
 * health, and ranking. See amplify/data/resource.ts (¶).
 */
import { blankMask, normalizeAnswer, type GameWord } from '../composables/useGameState';
import { scramble } from '../composables/useBoss';
import { gapWord } from './miniGames';

export type BattleStatus = 'lobby' | 'question' | 'reveal' | 'ended';

/**
 * Format of Battle.questions. Each question carries it as `v`; a phone that
 * finds a newer `v` (or a kind it does not know) asks to reload the app
 * instead of guessing (the PWA cache can keep an old app around).
 * v1 (round 4): no `kind`, always typing. v2 (round 5): six kinds.
 */
export const BATTLE_FORMAT = 2;

export const QUESTION_KINDS = ['type', 'choice-word', 'choice-meaning', 'scramble', 'listen', 'truefalse'] as const;
export type QuestionKind = (typeof QUESTION_KINDS)[number];

export const KIND_LABELS: Record<QuestionKind, string> = {
  type: 'Gõ từ',
  'choice-word': 'Chọn từ',
  'choice-meaning': 'Chọn nghĩa',
  scramble: 'Xếp chữ',
  listen: 'Nghe gõ',
  truefalse: 'Đúng / Sai',
};

export interface BattleQuestion {
  kind: QuestionKind;
  v: number;
  /** Vietnamese meaning shown as the prompt ('' when the kind hides it) */
  meaning: string;
  /** typing hint with ~40% of the letters hidden (listen: only blanks) */
  pattern: string;
  /** SHA-256 of the right answer, see checkAnswer(); never the answer itself */
  hash: string;
  /** the English word shown (choice-meaning, truefalse) */
  term?: string;
  /** the choices (choice-word: English words, choice-meaning: meanings) */
  options?: string[];
  /** letters shuffled (scramble) */
  scrambled?: string;
  /** the meaning paired with `term` (truefalse) — right or deliberately wrong */
  shownMeaning?: string;
}

/** What only the host's screen knows, to show the answer. */
export interface QuestionKey {
  term: string;
  meaning: string;
  /** truefalse: whether the pair shown was right */
  truth?: boolean;
}

export const QUESTION_CHOICES = [5, 10, 15] as const;
export const SECONDS_CHOICES = [15, 20, 30] as const;
/** a correct answer is worth BASE_POINTS plus up to SPEED_POINTS for answering fast */
export const BASE_POINTS = 100;
export const SPEED_POINTS = 100;
/** the boss has this share of the hits the class could deal at most */
export const BOSS_SHARE = 0.6;
/** seconds between the answer and the next question */
export const AUTO_NEXT_SECONDS = 5;

async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function answerHash(battleId: string, answer: string): Promise<string> {
  return sha256Hex(`${battleId}:${normalizeAnswer(answer)}`);
}

/**
 * The string hashed for a question's answer. Kinds whose answer is the
 * English word use the round-4 form (battleId + word), so a typed answer and
 * a chosen word check the same way. Meanings and true/false are salted with
 * the question's index.
 */
function hashInput(kind: QuestionKind, index: number, answer: string | boolean): string {
  if (kind === 'truefalse' || kind === 'choice-meaning') return `#${index}:${String(answer)}`;
  return String(answer);
}

/** Is this the right answer to question `index`? (typed text, a chosen option, or true/false) */
export async function checkAnswer(battleId: string, index: number, q: BattleQuestion, answer: string | boolean): Promise<boolean> {
  if (typeof answer === 'string' && !answer.trim()) return false;
  return (await answerHash(battleId, hashInput(q.kind, index, answer))) === q.hash;
}

function shuffle<T>(items: readonly T[], rand: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

const sameText = (a: string, b: string) => normalizeAnswer(a) === normalizeAnswer(b);

/** Up to 3 other values from the lesson, none equal to `right` or to each other. */
function distractors(right: string, pool: readonly string[], rand: () => number, n = 3): string[] {
  const out: string[] = [];
  for (const v of shuffle(pool, rand)) {
    if (out.length >= n) break;
    if (sameText(v, right) || out.some((o) => sameText(o, v))) continue;
    out.push(v);
  }
  return out;
}

export interface MakeOptions {
  /** kinds to use; empty or missing = mix them all */
  kinds?: readonly QuestionKind[];
  rand?: () => number;
}

/**
 * Up to `n` random words of the lesson, each turned into a question of one of
 * the allowed kinds (spread evenly, in a random order). Kinds that need other
 * words (choices, true/false) fall back to typing for a one-word lesson.
 * Half the true/false questions pair the word with a wrong meaning on purpose.
 * Returns the public questions (Battle.questions), the English answers and
 * the host-only keys.
 */
export async function makeQuestions(
  words: readonly GameWord[],
  n: number,
  battleId: string,
  opts: MakeOptions | (() => number) = {},
): Promise<{ questions: BattleQuestion[]; answers: string[]; keys: QuestionKey[] }> {
  const o: MakeOptions = typeof opts === 'function' ? { rand: opts, kinds: ['type'] } : opts;
  const rand = o.rand ?? Math.random;
  const allowed = shuffle(o.kinds?.length ? [...new Set(o.kinds)] : [...QUESTION_KINDS], rand);
  const picked = shuffle(words, rand).slice(0, n);
  const terms = words.map((w) => w.term);
  const meanings = words.map((w) => w.meaning);
  const kinds = picked.map((_, i) => {
    const k = allowed[i % allowed.length]!;
    const needsOthers = k === 'choice-word' || k === 'choice-meaning' || k === 'truefalse';
    return needsOthers && words.length < 2 ? 'type' : k;
  });
  // exactly half (rounded down) of the true/false pairs are wrong
  const tfCount = kinds.filter((k) => k === 'truefalse').length;
  const truths = shuffle(Array.from({ length: tfCount }, (_, i) => i >= Math.floor(tfCount / 2)), rand);
  let tf = 0;

  const questions: BattleQuestion[] = [];
  const keys: QuestionKey[] = [];
  for (const [i, w] of picked.entries()) {
    const kind = kinds[i]!;
    const base = { kind, v: BATTLE_FORMAT, meaning: w.meaning, pattern: gapWord(w.term, rand) };
    const key: QuestionKey = { term: w.term, meaning: w.meaning };
    let q: BattleQuestion;
    if (kind === 'choice-word') {
      q = { ...base, options: shuffle([w.term, ...distractors(w.term, terms, rand)], rand), hash: '' };
    } else if (kind === 'choice-meaning') {
      q = { ...base, meaning: '', term: w.term, options: shuffle([w.meaning, ...distractors(w.meaning, meanings, rand)], rand), hash: '' };
    } else if (kind === 'scramble') {
      q = { ...base, scrambled: scramble(w.term, rand), hash: '' };
    } else if (kind === 'listen') {
      q = { ...base, meaning: '', pattern: blankMask(w.term), hash: '' };
    } else if (kind === 'truefalse') {
      const truth = truths[tf++] ?? true;
      const shown = truth ? w.meaning : (distractors(w.meaning, meanings, rand, 1)[0] ?? w.meaning);
      // a one-word lesson has no wrong meaning to show: then the pair is simply right
      key.truth = sameText(shown, w.meaning);
      q = { ...base, meaning: '', term: w.term, shownMeaning: shown, hash: '' };
    } else {
      q = { ...base, hash: '' };
    }
    const right = kind === 'truefalse' ? key.truth! : kind === 'choice-meaning' ? w.meaning : w.term;
    q.hash = await answerHash(battleId, hashInput(kind, i, right));
    questions.push(q);
    keys.push(key);
  }
  return { questions, answers: picked.map((w) => w.term), keys };
}

/** Points for a correct answer with `secondsLeft` of `seconds` remaining. */
export function answerPoints(secondsLeft: number, seconds: number): number {
  const share = Math.min(1, Math.max(0, secondsLeft / seconds));
  return BASE_POINTS + Math.round(SPEED_POINTS * share);
}

/** The shared boss: BOSS_SHARE of every possible correct answer, at least 1. */
export function bossHpFor(players: number, questions: number): number {
  return Math.max(1, Math.ceil(players * questions * BOSS_SHARE));
}

export interface PlayerLike {
  id: string;
  name: string;
  score: number;
  hits: number;
  answeredIndex: number;
  lastCorrect?: boolean | null;
}

/** Best score first; ties: more hits, then name. */
export function rankPlayers<P extends PlayerLike>(players: readonly P[]): P[] {
  return [...players].sort((a, b) => b.score - a.score || b.hits - a.hits || a.name.localeCompare(b.name, 'vi'));
}

/** Position of one player (1-based), 0 when not found. */
export function rankOf(players: readonly PlayerLike[], id: string): number {
  return rankPlayers(players).findIndex((p) => p.id === id) + 1;
}

export function totalHits(players: readonly PlayerLike[]): number {
  return players.reduce((s, p) => s + p.hits, 0);
}

/** Players who answered question `index` (right or wrong). */
export function answeredCount(players: readonly PlayerLike[], index: number): number {
  return players.filter((p) => p.answeredIndex >= index).length;
}

/** Battle.questions comes back as AWSJSON (a string), or an array. */
function rawQuestions(value: unknown): unknown[] {
  let v = value;
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch {
      return [];
    }
  }
  return Array.isArray(v) ? v : [];
}

const isStr = (x: unknown): x is string => typeof x === 'string';
const BROKEN: BattleQuestion = { kind: 'type', v: 1, meaning: '(câu hỏi lỗi)', pattern: '', hash: '' };

/**
 * Questions as this app understands them. A question without `kind` is a
 * round-4 typing question. A malformed one becomes a placeholder, so the
 * indexes still match the battle's questionIndex.
 */
export function parseQuestions(value: unknown): BattleQuestion[] {
  return rawQuestions(value).map((raw) => {
    const q = (raw ?? {}) as Record<string, unknown>;
    const kind = (q.kind ?? 'type') as QuestionKind;
    if (!QUESTION_KINDS.includes(kind) || !isStr(q.meaning) || !isStr(q.pattern) || !isStr(q.hash)) return { ...BROKEN };
    const out: BattleQuestion = { kind, v: typeof q.v === 'number' ? q.v : 1, meaning: q.meaning, pattern: q.pattern, hash: q.hash };
    if (isStr(q.term)) out.term = q.term;
    if (Array.isArray(q.options) && q.options.every(isStr)) out.options = q.options as string[];
    if (isStr(q.scrambled)) out.scrambled = q.scrambled;
    if (isStr(q.shownMeaning)) out.shownMeaning = q.shownMeaning;
    const ok =
      (kind !== 'choice-word' || (out.options?.length ?? 0) >= 2) &&
      (kind !== 'choice-meaning' || (!!out.term && (out.options?.length ?? 0) >= 2)) &&
      (kind !== 'scramble' || !!out.scrambled) &&
      (kind !== 'truefalse' || (!!out.term && !!out.shownMeaning));
    return ok ? out : { ...BROKEN };
  });
}

/** A battle made by a newer app (format or kind this one does not know): reload before playing. */
export function battleNeedsUpdate(value: unknown): boolean {
  return rawQuestions(value).some((raw) => {
    const q = (raw ?? {}) as Record<string, unknown>;
    return (typeof q.v === 'number' && q.v > BATTLE_FORMAT) || (q.kind !== undefined && !QUESTION_KINDS.includes(q.kind as QuestionKind));
  });
}

// ---------- auto-advance on the host ----------

export interface AutoAdvance {
  /** start counting down from `seconds` (restarts if running) */
  start(): void;
  pause(): void;
  resume(): void;
  /** fire now */
  skip(): void;
  stop(): void;
  readonly left: number;
  readonly paused: boolean;
  readonly running: boolean;
}

/**
 * "Câu tiếp sau 5…": counts down once a second and calls onFire at 0. The
 * teacher may pause or skip; it fires at most once per start().
 */
export function createAutoAdvance(seconds: number, onTick: (left: number) => void, onFire: () => void): AutoAdvance {
  let left = 0;
  let paused = false;
  let timer: ReturnType<typeof setInterval> | null = null;
  const clear = () => {
    if (timer) clearInterval(timer);
    timer = null;
  };
  const fire = () => {
    clear();
    left = 0;
    onTick(0);
    onFire();
  };
  return {
    start() {
      clear();
      left = seconds;
      paused = false;
      onTick(left);
      timer = setInterval(() => {
        if (paused) return;
        left -= 1;
        if (left <= 0) fire();
        else onTick(left);
      }, 1000);
    },
    pause() {
      if (timer) paused = true;
    },
    resume() {
      paused = false;
    },
    skip() {
      if (timer) fire();
    },
    stop() {
      clear();
      paused = false;
    },
    get left() {
      return left;
    },
    get paused() {
      return paused;
    },
    get running() {
      return timer !== null;
    },
  };
}
