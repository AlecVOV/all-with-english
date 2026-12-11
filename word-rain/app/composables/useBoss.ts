import { computed, ref } from 'vue';
import { normalizeAnswer, type GameWord } from './useGameState';

/**
 * Boss fight at the end of a cleared round: 3–5 words from the lesson, each
 * shown with its letters shuffled (plus the meaning as a hint). The student
 * types the real word within BOSS_SECONDS. One word running out of time ends
 * the fight: the boss escapes and there is no bonus, but the round still
 * counts as cleared. Beating every word earns BOSS_POINTS_PER_WORD each.
 */
export const BOSS_SECONDS = 10;
export const BOSS_MIN_WORDS = 3;
export const BOSS_MAX_WORDS = 5;
export const BOSS_POINTS_PER_WORD = 5;

export interface BossWord extends GameWord {
  scrambled: string;
}

export type BossStatus = 'idle' | 'fighting' | 'won' | 'lost';

/** The boss sprites (BossSprite.vue); a lesson always meets the same one. */
export const BOSS_KINDS = ['storm', 'slime', 'robot', 'ghost', 'dragon'] as const;
export type BossKind = (typeof BOSS_KINDS)[number];
export const BOSS_NAMES: Record<BossKind, string> = {
  storm: 'STORM KING',
  slime: 'KING SLIME',
  robot: 'MEGA BOT',
  ghost: 'PHANTOM',
  dragon: 'PIXEL DRAGON',
};

/** Same lesson → same boss: a small string hash of the word ids. */
export function bossKindFor(words: readonly GameWord[]): BossKind {
  let h = 0;
  for (const w of words) for (const ch of w.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return BOSS_KINDS[h % BOSS_KINDS.length]!;
}

/** What the round result reports about the boss; null when there was no fight. */
export interface BossOutcome {
  /** words in the fight */
  words: number;
  /** words typed in time */
  defeated: number;
  won: boolean;
  /** points added to the score (0 unless won) */
  bonus: number;
  /** which boss it was (badge: defeat every kind) */
  kind?: BossKind;
}

function shuffle<T>(items: T[], rand: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/**
 * Shuffle the letters of each space-separated part of `term` ("look after" →
 * "okol trafe"); spaces stay where they are. Tries a few times to get
 * something different from the word itself; a word like "a" or "ee" cannot be.
 */
export function scramble(term: string, rand: () => number = Math.random): string {
  const word = normalizeAnswer(term);
  const parts = word.split(' ');
  let out = word;
  for (let attempt = 0; attempt < 12 && out === word; attempt++) {
    out = parts.map((p) => shuffle([...p], rand).join('')).join(' ');
  }
  return out;
}

/**
 * Words for the fight: BOSS_MIN_WORDS–BOSS_MAX_WORDS of them (all of them if
 * the lesson is smaller), words missed during the round first, then random.
 */
export function pickBossWords(words: readonly GameWord[], missedIds: readonly string[] = [], rand: () => number = Math.random): BossWord[] {
  if (words.length === 0) return [];
  const want = BOSS_MIN_WORDS + Math.floor(rand() * (BOSS_MAX_WORDS - BOSS_MIN_WORDS + 1));
  const count = Math.min(words.length, want);
  const missed = shuffle(words.filter((w) => missedIds.includes(w.id)), rand);
  const others = shuffle(words.filter((w) => !missedIds.includes(w.id)), rand);
  return [...missed, ...others].slice(0, count).map((w) => ({ ...w, scrambled: scramble(w.term, rand) }));
}

export function useBoss() {
  const words = ref<BossWord[]>([]);
  const index = ref(0);
  const timeLeft = ref(BOSS_SECONDS);
  const status = ref<BossStatus>('idle');
  const paused = ref(false);

  const current = computed(() => (status.value === 'fighting' ? (words.value[index.value] ?? null) : null));
  const defeated = computed(() => (status.value === 'won' ? words.value.length : index.value));
  /** boss health, 0–1 */
  const health = computed(() => (words.value.length ? 1 - defeated.value / words.value.length : 0));
  const active = computed(() => status.value === 'fighting');

  function start(list: BossWord[]) {
    words.value = list;
    index.value = 0;
    timeLeft.value = BOSS_SECONDS;
    paused.value = false;
    status.value = list.length ? 'fighting' : 'idle';
  }

  function pause() {
    if (status.value === 'fighting') paused.value = true;
  }

  function resume() {
    paused.value = false;
  }

  /** Count the clock down; returns true when this tick ran out of time and lost the fight. */
  function tick(dt: number): boolean {
    if (status.value !== 'fighting' || paused.value) return false;
    timeLeft.value = Math.max(0, timeLeft.value - Math.min(Math.max(dt, 0), 0.1));
    if (timeLeft.value > 0) return false;
    status.value = 'lost';
    return true;
  }

  /** 'hit' moves on to the next word (or 'won' on the last), 'wrong' leaves the clock running. */
  function submit(typed: string): 'hit' | 'won' | 'wrong' | null {
    const w = current.value;
    if (!w || paused.value) return null;
    const t = normalizeAnswer(typed);
    if (!t) return null;
    if (t !== normalizeAnswer(w.term)) return 'wrong';
    if (index.value + 1 >= words.value.length) {
      status.value = 'won';
      return 'won';
    }
    index.value += 1;
    timeLeft.value = BOSS_SECONDS;
    return 'hit';
  }

  /** The player quit mid-fight. */
  function giveUp() {
    if (status.value === 'fighting') status.value = 'lost';
  }

  function outcome(): BossOutcome | null {
    if (status.value === 'idle' || status.value === 'fighting') return null;
    const won = status.value === 'won';
    return {
      words: words.value.length,
      defeated: defeated.value,
      won,
      bonus: won ? words.value.length * BOSS_POINTS_PER_WORD : 0,
    };
  }

  function reset() {
    words.value = [];
    index.value = 0;
    timeLeft.value = BOSS_SECONDS;
    paused.value = false;
    status.value = 'idle';
  }

  return { words, index, timeLeft, status, paused, current, defeated, health, active, start, pause, resume, tick, submit, giveUp, outcome, reset };
}
