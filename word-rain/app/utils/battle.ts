/**
 * Live class battle, the parts that need no AWS: questions (meanings and a
 * hash of each answer, never the English word), scoring, the shared boss's
 * health, and ranking. See amplify/data/resource.ts (¶).
 */
import { normalizeAnswer, type GameWord } from '../composables/useGameState';
import { gapWord } from './miniGames';

export type BattleStatus = 'lobby' | 'question' | 'reveal' | 'ended';

export interface BattleQuestion {
  meaning: string;
  /** the word with ~40% of its letters hidden: a hint, not the answer */
  pattern: string;
  /** SHA-256 hex of `${battleId}:${normalized term}` */
  hash: string;
}

export const QUESTION_CHOICES = [5, 10, 15] as const;
export const SECONDS_CHOICES = [15, 20, 30] as const;
/** a correct answer is worth BASE_POINTS plus up to SPEED_POINTS for answering fast */
export const BASE_POINTS = 100;
export const SPEED_POINTS = 100;
/** the boss has this share of the hits the class could deal at most */
export const BOSS_SHARE = 0.6;

async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function answerHash(battleId: string, answer: string): Promise<string> {
  return sha256Hex(`${battleId}:${normalizeAnswer(answer)}`);
}

function shuffle<T>(items: readonly T[], rand: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/**
 * Up to `n` random words of the lesson. Returns the public questions (stored
 * in Battle.questions) and, for the host's screen only, the answers.
 */
export async function makeQuestions(
  words: readonly GameWord[],
  n: number,
  battleId: string,
  rand: () => number = Math.random,
): Promise<{ questions: BattleQuestion[]; answers: string[] }> {
  const picked = shuffle(words, rand).slice(0, n);
  const questions = await Promise.all(
    picked.map(async (w) => ({ meaning: w.meaning, pattern: gapWord(w.term, rand), hash: await answerHash(battleId, w.term) })),
  );
  return { questions, answers: picked.map((w) => w.term) };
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

/** Battle.questions comes back as AWSJSON (a string): keep only well-formed questions. */
export function parseQuestions(value: unknown): BattleQuestion[] {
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
    (q): q is BattleQuestion => !!q && typeof q.meaning === 'string' && typeof q.pattern === 'string' && typeof q.hash === 'string',
  );
}
