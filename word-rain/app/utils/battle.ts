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
 * v3 (round 11): `say` and `spoken` on listen questions (the phones speak
 * the word), `auto` (seconds between questions), a word may come twice.
 */
export const BATTLE_FORMAT = 3;

export const QUESTION_KINDS = ['type', 'choice-word', 'choice-meaning', 'scramble', 'listen', 'truefalse', 'wordform'] as const;
export type QuestionKind = (typeof QUESTION_KINDS)[number];

export const KIND_LABELS: Record<QuestionKind, string> = {
  type: 'Gõ từ',
  'choice-word': 'Chọn từ',
  'choice-meaning': 'Chọn nghĩa',
  scramble: 'Xếp chữ',
  listen: 'Nghe gõ',
  truefalse: 'Đúng / Sai',
  wordform: 'Biến đổi từ',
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
  /** (listen) who reads the word aloud */
  say?: SpeakAt;
  /** (listen, when phones speak) the word, scrambled with the battle id: see hideWord(). Not secret, only not plain text. */
  spoken?: string;
  /** seconds between the reveal and the next question (phones use it to know when to look again) */
  auto?: number;
  /** (wordform) the given word's part of speech and the one asked for: "beauty (n) → ? (adj)" */
  fromPos?: string;
  toPos?: string;
}

/** (wordform) for one lesson word: the form asked, with a single right answer (one hash) */
export interface BattleForm {
  from: string;
  to: string;
  answer: string;
}

/** where "listen" questions are read aloud */
export type SpeakAt = 'phone' | 'host' | 'both';
export const SPEAK_AT_LABELS: Record<SpeakAt, string> = { phone: 'Điện thoại học sinh', host: 'Máy chiếu', both: 'Cả hai' };
export const speaksOnPhone = (q: Pick<BattleQuestion, 'say'>) => q.say === 'phone' || q.say === 'both';
export const speaksOnHost = (q: Pick<BattleQuestion, 'say'>) => q.say === undefined || q.say === 'host' || q.say === 'both';
/** replays a phone allows per listen question (slow ones included) */
export const LISTEN_REPLAYS = 3;

/** What only the host's screen knows, to show the answer. */
export interface QuestionKey {
  term: string;
  meaning: string;
  /** truefalse: whether the pair shown was right */
  truth?: boolean;
}

export const QUESTION_CHOICES = [10, 20, 30] as const;
export const DEFAULT_QUESTIONS = 20;

// ---------- several lessons in one battle ----------

/** a battle can mix this many lessons (units): enough for a review, few enough to load fast */
export const MAX_BATTLE_LESSONS = 6;

/**
 * The words of several lessons as one pool, in lesson order. A word in two
 * lessons (same term, case and spaces aside) is asked once: its first
 * lesson's meaning is kept, so a choice question never has two options
 * for the same word.
 */
export function mergeLessonWords<W extends { id: string; term: string }>(lists: readonly (readonly W[])[]): W[] {
  const terms = new Set<string>();
  const ids = new Set<string>();
  const out: W[] = [];
  for (const list of lists) {
    for (const w of list) {
      const t = normalizeAnswer(w.term);
      if (!t || terms.has(t) || ids.has(w.id)) continue;
      terms.add(t);
      ids.add(w.id);
      out.push(w);
    }
  }
  return out;
}

/**
 * The words a battle of `n` questions asks first, taken in turn from each
 * lesson (each lesson shuffled), so every unit gets its share: 10 questions
 * from units of 10, 10 and 2 words ask 4, 4 and 2. A word in two lessons
 * belongs to the first. Fewer words than `n` in all: every word. The
 * questions themselves come from makeQuestions over the words returned.
 */
export function spreadAcrossLessons<W extends { id: string; term: string }>(lists: readonly (readonly W[])[], n: number, rand: () => number = Math.random): W[] {
  const pool = mergeLessonWords(lists);
  if (pool.length <= n || lists.length < 2) return pool;
  const kept = new Set(pool);
  const queues = lists.map((l) => shuffle(l.filter((w) => kept.has(w)), rand));
  const out: W[] = [];
  for (let round = 0; out.length < n; round = round + 1) {
    for (const q of queues) {
      if (out.length < n && round < q.length) out.push(q[round]!);
    }
  }
  return out;
}

/**
 * The battle's title from its lessons' titles: one lesson keeps its own;
 * up to three are joined with " + "; more read "A + B + 2 bài khác".
 * At most `max` characters (the end is cut with "…").
 */
export function battleTitle(titles: readonly string[], max = 120): string {
  const t = titles.map((x) => x.trim()).filter(Boolean);
  const joined = t.length <= 3 ? t.join(' + ') : `${t.slice(0, 2).join(' + ')} + ${t.length - 2} bài khác`;
  const chars = [...joined];
  return chars.length <= max ? joined : `${chars.slice(0, max - 1).join('').trimEnd()}…`;
}
export const SECONDS_CHOICES = [15, 20, 30] as const;
/** a correct answer is worth BASE_POINTS plus up to SPEED_POINTS for answering fast */
export const BASE_POINTS = 100;
export const SPEED_POINTS = 100;
/** the boss has this share of the hits the class could deal at most */
export const BOSS_SHARE = 0.6;
/** seconds between the answer and the next question (round 11: 3, the teacher may pick 2/3/5) */
export const AUTO_NEXT_SECONDS = 3;
export const AUTO_NEXT_CHOICES = [2, 3, 5] as const;
/** a word is asked at most this many times in one battle, each time as another kind */
export const MAX_USES_PER_WORD = 2;

/**
 * How many questions a lesson can give: every word once, and a second time
 * as another kind when there are at least two kinds to choose from.
 */
export function maxQuestions(wordCount: number, kindCount: number): number {
  return wordCount * (kindCount >= 2 ? MAX_USES_PER_WORD : 1);
}

// ---------- listen: the word, scrambled for the phones ----------

const utf8 = (s: string) => new TextEncoder().encode(s);
function xorWith(bytes: Uint8Array, key: Uint8Array): Uint8Array {
  return bytes.map((b, i) => b ^ key[i % key.length]!);
}
const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromBase64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

/**
 * The listen question's word for the phones to speak: XOR with the battle id
 * and the question's index, then base64, so it never sits in the JSON as
 * plain text (a quick look at the network does not show it). This is NOT
 * security: anyone with the battle id can undo it. The answer is still
 * checked against its hash, like every kind.
 */
export function hideWord(word: string, battleId: string, index: number): string {
  return toBase64(xorWith(utf8(word), utf8(`${battleId}#${index}`)));
}

export function showWord(hidden: string, battleId: string, index: number): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(xorWith(fromBase64(hidden), utf8(`${battleId}#${index}`)));
  } catch {
    return null;
  }
}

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
  /** who reads listen questions (default: the phones) */
  say?: SpeakAt;
  /** seconds between questions, written on every question for the phones */
  auto?: number;
  /** (wordform) lesson word id → the form to ask; words without one never get a wordform question */
  forms?: ReadonlyMap<string, BattleForm>;
}

const needsOthers = (k: QuestionKind) => k === 'choice-word' || k === 'choice-meaning' || k === 'truefalse';

/**
 * Which word becomes which question. Every word once first (in a random
 * order, kinds spread evenly); if more questions are wanted, words come back
 * a second time as another kind, never twice in a row. At most
 * maxQuestions() questions.
 */
export function planQuestions<W extends GameWord>(
  words: readonly W[],
  n: number,
  kinds: readonly QuestionKind[],
  rand: () => number = Math.random,
  /** a kind only some words can be (wordform): false = skip it for that word */
  canUse: (w: W, k: QuestionKind) => boolean = () => true,
): Array<{ word: W; kind: QuestionKind }> {
  const usable = (k: QuestionKind) => (!needsOthers(k) || words.length >= 2) && (k !== 'wordform' || words.some((w) => canUse(w, k)));
  const allowed = shuffle(kinds.filter(usable).length ? kinds.filter(usable) : (['type'] as QuestionKind[]), rand);
  const total = Math.min(n, maxQuestions(words.length, allowed.length));
  const first = shuffle(words, rand).slice(0, total);
  /** the i-th kind of the rotation this word can be (typing when none: every word can) */
  const kindFor = (word: W, i: number, among: readonly QuestionKind[]) => {
    for (let s = 0; s < among.length; s += 1) {
      const k = among[(i + s) % among.length]!;
      if (canUse(word, k)) return k;
    }
    return 'type'; // every word can be typed
  };
  const out = first.map((word, i) => ({ word, kind: kindFor(word, i, allowed) }));
  if (out.length < total) {
    const firstKind = new Map(out.map((q) => [q.word.id, q.kind]));
    let again = shuffle(first, rand).slice(0, total - out.length);
    // never the same word twice in a row across the two rounds
    if (again.length > 1 && again[0]!.id === out.at(-1)!.word.id) again = [...again.slice(1), again[0]!];
    again.forEach((word, i) => {
      const was = firstKind.get(word.id);
      const others = allowed.filter((k) => k !== was && canUse(word, k));
      // no other kind this word can be: it is not asked twice (the battle is a question shorter)
      if (others.length) out.push({ word, kind: others[i % others.length]! });
    });
  }
  return out;
}

/**
 * Up to `n` questions from the lesson (planQuestions), each of one of the
 * allowed kinds. Half the true/false questions pair the word with a wrong
 * meaning on purpose. Returns the public questions (Battle.questions), the
 * English answers and the host-only keys.
 */
export async function makeQuestions(
  words: readonly GameWord[],
  n: number,
  battleId: string,
  opts: MakeOptions | (() => number) = {},
): Promise<{ questions: BattleQuestion[]; answers: string[]; keys: QuestionKey[] }> {
  const o: MakeOptions = typeof opts === 'function' ? { rand: opts, kinds: ['type'] } : opts;
  const rand = o.rand ?? Math.random;
  const forms = o.forms ?? new Map<string, BattleForm>();
  const plan = planQuestions(words, n, o.kinds?.length ? [...new Set(o.kinds)] : [...QUESTION_KINDS], rand, (w, k) => k !== 'wordform' || forms.has(w.id));
  const terms = words.map((w) => w.term);
  const meanings = words.map((w) => w.meaning);
  const say: SpeakAt = o.say ?? 'phone';
  // exactly half (rounded down) of the true/false pairs are wrong
  const tfCount = plan.filter((p) => p.kind === 'truefalse').length;
  const truths = shuffle(Array.from({ length: tfCount }, (_, i) => i >= Math.floor(tfCount / 2)), rand);
  let tf = 0;

  const questions: BattleQuestion[] = [];
  const keys: QuestionKey[] = [];
  for (const [i, { word: w, kind }] of plan.entries()) {
    const base = { kind, v: BATTLE_FORMAT, meaning: w.meaning, pattern: gapWord(w.term, rand), ...(o.auto ? { auto: o.auto } : {}) };
    const key: QuestionKey = { term: w.term, meaning: w.meaning };
    let q: BattleQuestion;
    if (kind === 'choice-word') {
      q = { ...base, options: shuffle([w.term, ...distractors(w.term, terms, rand)], rand), hash: '' };
    } else if (kind === 'choice-meaning') {
      q = { ...base, meaning: '', term: w.term, options: shuffle([w.meaning, ...distractors(w.meaning, meanings, rand)], rand), hash: '' };
    } else if (kind === 'scramble') {
      q = { ...base, scrambled: scramble(w.term, rand), hash: '' };
    } else if (kind === 'listen') {
      q = { ...base, meaning: '', pattern: blankMask(w.term), say, ...(say !== 'host' ? { spoken: hideWord(w.term, battleId, i) } : {}), hash: '' };
    } else if (kind === 'truefalse') {
      const truth = truths[tf++] ?? true;
      const shown = truth ? w.meaning : (distractors(w.meaning, meanings, rand, 1)[0] ?? w.meaning);
      // a one-word lesson has no wrong meaning to show: then the pair is simply right
      key.truth = sameText(shown, w.meaning);
      q = { ...base, meaning: '', term: w.term, shownMeaning: shown, hash: '' };
    } else if (kind === 'wordform') {
      const f = forms.get(w.id)!;
      key.term = f.answer;
      key.meaning = `${w.term} (${f.from}) → ${f.answer} (${f.to})`;
      q = { ...base, term: w.term, fromPos: f.from, toPos: f.to, pattern: blankMask(f.answer), hash: '' };
    } else {
      q = { ...base, hash: '' };
    }
    const right = kind === 'truefalse' ? key.truth! : kind === 'choice-meaning' ? w.meaning : kind === 'wordform' ? forms.get(w.id)!.answer : w.term;
    q.hash = await answerHash(battleId, hashInput(kind, i, right));
    questions.push(q);
    keys.push(key);
  }
  return { questions, answers: keys.map((k) => k.term), keys };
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

/**
 * (round 11) Players still playing at question `index`: they answered one of
 * the two questions before it (or this one), or joined after the battle got
 * to the question before last. Someone who left or lost the connection stops
 * counting after two questions, so "everyone answered" does not wait for
 * them. `joinedAt` (epoch ms, server time) is when their row was created;
 * `startedAt[i]` (same clock) when question i began.
 */
export function activePlayers<P extends PlayerLike & { createdAt?: string | null }>(players: readonly P[], index: number, startedAt: readonly number[]): P[] {
  if (index < 2) return [...players];
  const since = startedAt[index - 2];
  return players.filter((p) => {
    if (p.answeredIndex >= index - 2) return true;
    const joined = p.createdAt ? Date.parse(p.createdAt) : NaN;
    return since !== undefined && Number.isFinite(joined) && joined >= since;
  });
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
    if (q.say === 'phone' || q.say === 'host' || q.say === 'both') out.say = q.say;
    if (isStr(q.spoken)) out.spoken = q.spoken;
    if (typeof q.auto === 'number' && q.auto > 0 && q.auto <= 30) out.auto = q.auto;
    if (isStr(q.fromPos)) out.fromPos = q.fromPos;
    if (isStr(q.toPos)) out.toPos = q.toPos;
    const ok =
      (kind !== 'choice-word' || (out.options?.length ?? 0) >= 2) &&
      (kind !== 'choice-meaning' || (!!out.term && (out.options?.length ?? 0) >= 2)) &&
      (kind !== 'scramble' || !!out.scrambled) &&
      (kind !== 'truefalse' || (!!out.term && !!out.shownMeaning)) &&
      (kind !== 'wordform' || (!!out.term && !!out.toPos));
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
  /** start counting down from `seconds` (or the given number; restarts if running) */
  start(from?: number): void;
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
    start(from = seconds) {
      clear();
      left = from;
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

// ---------- the phone: server-time clock and expected reads (round 11) ----------

/** how long after an expected change the phone reads the battle itself */
export const EXPECT_GRACE_MS = 1500;
/** extra reads a phone makes for one question at most */
export const MAX_EXPECTED_READS = 3;

/**
 * When the phone should read the battle itself if nothing has come (server
 * epoch ms). During a question: just after its deadline (the reveal), and
 * just after the deadline plus the pause (the next question). During a
 * reveal: just after the pause. The safety poll stays slow (30 s once the
 * WebSocket is up), so these few reads are what keeps a phone whose
 * subscription quietly stalled within ~1.5 s of the class.
 */
export function expectedReads(status: string | null, changedAt: number, seconds: number, autoSeconds: number): number[] {
  if (status === 'question') return [changedAt + seconds * 1000 + EXPECT_GRACE_MS, changedAt + (seconds + autoSeconds) * 1000 + EXPECT_GRACE_MS];
  if (status === 'reveal') return [changedAt + autoSeconds * 1000 + EXPECT_GRACE_MS];
  return [];
}

/** Seconds left of a question that began at `startedAt` (server ms), by the server's clock: every phone ends together. */
export function secondsLeft(startedAt: number, seconds: number, now: number): number {
  return Math.max(0, Math.min(seconds, (startedAt + seconds * 1000 - now) / 1000));
}
