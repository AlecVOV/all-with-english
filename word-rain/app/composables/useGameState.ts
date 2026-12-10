import { ref, computed } from 'vue';

export interface GameWord {
  id: string;
  term: string;
  meaning: string;
}

export interface FallingWord extends GameWord {
  fallId: number;
  x: number; // percent, 0-100
  y: number; // percent, 0-100 (100 = bottom)
  speed: number; // percent per second
}

export type GameSpeed = 'slow' | 'medium' | 'fast';

/** practice: misses only go back to the queue; lives: the LIVES-th miss ends the round. */
export type GameRule = 'practice' | 'lives';
export const LIVES = 3;

export interface StartOptions {
  rule?: GameRule;
}

/** type: blocks show the meaning, type the English word. reverse: blocks show the word, pick its meaning. */
export type GameStyle = 'type' | 'reverse';

/** Meanings compare equal if they differ only in spacing or Unicode form. */
function sameMeaning(a: string, b: string): boolean {
  const n = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim();
  return n(a) === n(b);
}

/**
 * Answer buttons for reverse mode: the target's meaning plus up to n-1 other
 * meanings from the same lesson, shuffled. Duplicate meanings count once, so
 * a lesson with fewer than n distinct meanings gives fewer buttons.
 */
export function pickChoices(target: GameWord, pool: readonly GameWord[], n = 4, rand: () => number = Math.random): string[] {
  const others: string[] = [];
  for (const w of pool) {
    if (sameMeaning(w.meaning, target.meaning) || others.some((m) => sameMeaning(m, w.meaning))) continue;
    others.push(w.meaning);
  }
  // Fisher–Yates on the distractors, keep n-1, then shuffle the answer in
  for (let i = others.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [others[i], others[j]] = [others[j]!, others[i]!];
  }
  const choices = others.slice(0, n - 1);
  choices.splice(Math.floor(rand() * (choices.length + 1)), 0, target.meaning);
  return choices;
}

interface SpeedPreset {
  base: number; // percent/sec before any word is cleared
  step: number; // speed increase per word cleared
  spawnIntervalMs: number;
}

/**
 * Longest step tick() will simulate. requestAnimationFrame stops while the tab
 * is hidden, so the first frame after coming back can report a dt of minutes;
 * without a cap every falling word would jump to the bottom at once.
 */
export const MAX_TICK_SECONDS = 0.1;

/**
 * Canonical form used to compare what was typed with a term. Phone keyboards
 * "smart"-replace punctuation (iOS turns ' into ’), which would make a word
 * like "don't" impossible to type, so curly quotes and dash variants are
 * folded to ASCII; spaces are collapsed and case is ignored.
 */
export function normalizeAnswer(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[‘’‚‛′ʼ`´]/g, "'")
    .replace(/[“”„‟″]/g, '"')
    .replace(/[‐-―−]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** True when what has been typed so far is the start of `term` (used to highlight targets). */
export function isPrefixMatch(term: string, typed: string): boolean {
  const t = normalizeAnswer(typed);
  return t.length > 0 && normalizeAnswer(term).startsWith(t);
}

/** Minimum horizontal distance (in % of the field) between two consecutive words. */
export const MIN_X_GAP = 30;

/**
 * Students found the original "slow" (3.5 %/s) already fast, so it is now
 * "fast", and medium/slow fall slower still. Spawn intervals grow with the
 * fall time so a slow round isn't crowded with words.
 * Time for a word to cross the field at the start of a round:
 * fast ≈ 29 s, medium ≈ 42 s, slow ≈ 63 s.
 */
/**
 * What the target block shows while the student types: the typed part of the
 * term, then one "_" per letter still to type. Spaces, hyphens and apostrophes
 * stay visible ("look after" + "lo" → "lo__ _____", "don't" + "do" → "do_'_").
 * Returns null when the typed text is not the start of the term.
 */
export function maskTerm(term: string, typed: string): string | null {
  if (!isPrefixMatch(term, typed)) return null;
  const t = normalizeAnswer(term);
  const done = normalizeAnswer(typed).length;
  return t.slice(0, done) + t.slice(done).replace(/[^\s'\-]/g, '_');
}

/**
 * Points multiplier for a combo (correct answers in a row): x1, then x2 from
 * the 5th in a row, x3 from the 10th. A word reaching the ground or a wrong
 * answer resets the combo.
 */
export const COMBO_STEPS = [
  { from: 10, multiplier: 3 },
  { from: 5, multiplier: 2 },
] as const;

export function comboMultiplier(combo: number): number {
  return COMBO_STEPS.find((s) => combo >= s.from)?.multiplier ?? 1;
}

/** Below this height (y, 0–100) a falling word shows its first letter as a hint. */
export const HINT_FROM_Y = 70;

/**
 * What a block shows under its meaning: while it is the target, the typed
 * letters and blanks (maskTerm); once it has fallen past HINT_FROM_Y, at least
 * the first letter ("a____"). Null when it shows nothing. Hints do not change
 * scoring.
 */
export function blockMask(term: string, y: number, typed: string, isTarget: boolean): string | null {
  // a typed prefix always has at least one letter, so it never shows less than the hint
  const typedMask = isTarget ? maskTerm(term, typed) : null;
  if (typedMask !== null) return typedMask;
  return y > HINT_FROM_Y ? maskTerm(term, normalizeAnswer(term).slice(0, 1)) : null;
}

export const SPEED_LABELS: Record<GameSpeed, string> = { slow: 'Chậm', medium: 'Vừa', fast: 'Nhanh' };

export const SPEED_PRESETS: Record<GameSpeed, SpeedPreset> = {
  slow: { base: 1.6, step: 0.08, spawnIntervalMs: 4600 },
  medium: { base: 2.4, step: 0.12, spawnIntervalMs: 3800 },
  fast: { base: 3.5, step: 0.18, spawnIntervalMs: 3200 },
};

/**
 * All game-round state lives here, client-only. "Chơi lại" just calls
 * start() again with the same word list — no DynamoDB read/write needed.
 */
export function useGameState() {
  const queue = ref<GameWord[]>([]);
  const remaining = ref<GameWord[]>([]);
  const falling = ref<FallingWord[]>([]);
  /** Words typed correctly this round: drives progress, speed and the end of the round. */
  const cleared = ref(0);
  /** Points: each cleared word is worth comboMultiplier(combo) at the moment it is typed. */
  const points = ref(0);
  /** Correct answers in a row; reset by a miss or a wrong answer. */
  const combo = ref(0);
  const maxCombo = ref(0);
  /** Points the last correct answer earned (shown next to the explosion). */
  const lastGain = ref(0);
  const multiplier = computed(() => comboMultiplier(combo.value));
  const misses = ref(0);
  /** Ids of every word that reached the ground at least once this round, in first-miss order. */
  const missedIds = ref<string[]>([]);
  const startedAt = ref<number | null>(null);
  const finishedAt = ref<number | null>(null);
  const isRunning = ref(false);
  const isPaused = ref(false);
  /** True when the round ended because every word was typed, false if the player quit. */
  const isCompleted = ref(false);
  /** Lives left in 'lives' mode; null in practice mode (unlimited). */
  const lives = ref<number | null>(null);
  /** The round ended because the last life was lost. */
  const outOfLives = ref(false);
  /** Words not yet cleared when the round ended (finish() empties the field). */
  const leftAtEnd = ref(0);

  let fallCounter = 0;
  let spawnTimer: ReturnType<typeof setInterval> | null = null;
  let preset: SpeedPreset = SPEED_PRESETS.medium;
  let lastSpawnX: number | null = null;
  let pausedAt: number | null = null;
  let pausedTotalMs = 0;

  const isFinished = computed(
    () => isRunning.value === false && finishedAt.value !== null
  );

  const elapsedSeconds = computed(() => {
    if (!startedAt.value) return 0;
    const end = finishedAt.value ?? Date.now();
    const paused = pausedTotalMs + (pausedAt !== null ? end - pausedAt : 0);
    return Math.max(0, Math.round((end - startedAt.value - paused) / 1000));
  });

  function stopSpawning() {
    if (spawnTimer) {
      clearInterval(spawnTimer);
      spawnTimer = null;
    }
  }

  function startSpawning() {
    stopSpawning();
    spawnTimer = setInterval(() => {
      if (remaining.value.length > 0) {
        spawnNext();
      }
    }, preset.spawnIntervalMs);
  }

  /**
   * Horizontal position (10–90%) for a new word, at least MIN_X_GAP away from
   * the previous one: consecutive words are only about one block apart
   * vertically, so on a narrow phone screen they would otherwise overlap.
   */
  function pickX(): number {
    let x = 10 + Math.random() * 80;
    if (lastSpawnX !== null && Math.abs(x - lastSpawnX) < MIN_X_GAP) {
      // mirror into the other side of the field, then clamp to the range
      x = lastSpawnX < 50 ? Math.max(x, lastSpawnX + MIN_X_GAP) : Math.min(x, lastSpawnX - MIN_X_GAP);
      x = Math.min(90, Math.max(10, x));
    }
    lastSpawnX = x;
    return x;
  }

  function spawnNext() {
    if (remaining.value.length === 0) return;
    const word = remaining.value.shift()!;
    fallCounter += 1;
    falling.value.push({
      ...word,
      fallId: fallCounter,
      x: pickX(),
      y: 0,
      speed: preset.base + cleared.value * preset.step,
    });
  }

  function start(words: GameWord[], speed: GameSpeed = 'medium', options: StartOptions = {}) {
    stopSpawning();
    lives.value = options.rule === 'lives' ? LIVES : null;
    outOfLives.value = false;
    leftAtEnd.value = 0;
    preset = SPEED_PRESETS[speed];
    queue.value = words;
    remaining.value = [...words];
    falling.value = [];
    cleared.value = 0;
    misses.value = 0;
    missedIds.value = [];
    points.value = 0;
    combo.value = 0;
    maxCombo.value = 0;
    lastGain.value = 0;
    startedAt.value = Date.now();
    finishedAt.value = null;
    isRunning.value = true;
    isPaused.value = false;
    isCompleted.value = false;
    pausedAt = null;
    pausedTotalMs = 0;
    fallCounter = 0;
    lastSpawnX = null;

    spawnNext();
    startSpawning();
  }

  /** Freeze the round: no falling, no spawning, and the clock stops. */
  function pause() {
    if (!isRunning.value || isPaused.value) return;
    isPaused.value = true;
    pausedAt = Date.now();
    stopSpawning();
  }

  function resume() {
    if (!isRunning.value || !isPaused.value) return;
    if (pausedAt !== null) pausedTotalMs += Date.now() - pausedAt;
    pausedAt = null;
    isPaused.value = false;
    startSpawning();
  }

  /** Pause a running round, or resume a paused one. Returns whether it is now paused. */
  function togglePause(): boolean {
    if (isPaused.value) resume();
    else pause();
    return isPaused.value;
  }

  function finish(completed = false) {
    if (!isRunning.value) return;
    leftAtEnd.value = remaining.value.length + falling.value.length;
    isCompleted.value = completed;
    if (pausedAt !== null) pausedTotalMs += Date.now() - pausedAt;
    pausedAt = null;
    isPaused.value = false;
    isRunning.value = false;
    finishedAt.value = Date.now();
    stopSpawning();
    falling.value = [];
  }

  /** Advance falling words by dt seconds (capped at MAX_TICK_SECONDS). */
  function tick(dt: number) {
    if (!isRunning.value || isPaused.value) return;
    dt = Math.min(Math.max(dt, 0), MAX_TICK_SECONDS);
    const missedNow: FallingWord[] = [];

    falling.value = falling.value.filter((w) => {
      w.y += w.speed * dt;
      if (w.y >= 100) {
        missedNow.push(w);
        return false;
      }
      return true;
    });

    if (missedNow.length > 0) {
      misses.value += missedNow.length;
      combo.value = 0;
      for (const w of missedNow) if (!missedIds.value.includes(w.id)) missedIds.value.push(w.id);
      // Missed words go back to the end of the queue to be retried.
      remaining.value.push(...missedNow.map(({ fallId, x, y, speed, ...w }) => w));
      if (lives.value !== null) {
        lives.value = Math.max(0, lives.value - missedNow.length);
        if (lives.value === 0) {
          outOfLives.value = true;
          finish(false);
          return;
        }
      }
    }

    if (
      remaining.value.length === 0 &&
      falling.value.length === 0 &&
      isRunning.value
    ) {
      finish(true);
    }
  }

  /**
   * Try to match typed text against currently falling words (closest to
   * bottom wins). Returns the word that was hit, or null. A non-empty answer
   * that hits nothing breaks the combo; an empty one is ignored.
   */
  function submit(typed: string): FallingWord | null {
    if (!isRunning.value || isPaused.value) return null;
    const normalized = normalizeAnswer(typed);
    if (!normalized) return null;
    return hitLowest((w) => normalizeAnswer(w.term) === normalized);
  }

  /**
   * Reverse mode: a meaning button was pressed. Hits the lowest falling word
   * with that meaning; a meaning no falling word has breaks the combo.
   */
  function submitMeaning(meaning: string): FallingWord | null {
    if (!isRunning.value || isPaused.value) return null;
    return hitLowest((w) => sameMeaning(w.meaning, meaning));
  }

  function hitLowest(matches: (w: FallingWord) => boolean): FallingWord | null {
    const candidates = falling.value.filter(matches).sort((a, b) => b.y - a.y);

    const hit = candidates[0];
    if (!hit) {
      combo.value = 0;
      return null;
    }

    falling.value = falling.value.filter((w) => w.fallId !== hit.fallId);
    cleared.value += 1;
    combo.value += 1;
    maxCombo.value = Math.max(maxCombo.value, combo.value);
    lastGain.value = comboMultiplier(combo.value);
    points.value += lastGain.value;

    if (
      remaining.value.length === 0 &&
      falling.value.length === 0 &&
      isRunning.value
    ) {
      finish(true);
    }

    return hit;
  }

  function reset() {
    stopSpawning();
    queue.value = [];
    remaining.value = [];
    falling.value = [];
    cleared.value = 0;
    misses.value = 0;
    missedIds.value = [];
    points.value = 0;
    combo.value = 0;
    maxCombo.value = 0;
    lastGain.value = 0;
    startedAt.value = null;
    finishedAt.value = null;
    isRunning.value = false;
    isPaused.value = false;
    isCompleted.value = false;
    lives.value = null;
    outOfLives.value = false;
    leftAtEnd.value = 0;
    pausedAt = null;
    pausedTotalMs = 0;
  }

  return {
    queue,
    remaining,
    falling,
    cleared,
    points,
    combo,
    maxCombo,
    multiplier,
    lastGain,
    misses,
    missedIds,
    isRunning,
    isPaused,
    isCompleted,
    lives,
    outOfLives,
    leftAtEnd,
    isFinished,
    elapsedSeconds,
    start,
    tick,
    pause,
    resume,
    togglePause,
    submit,
    submitMeaning,
    finish,
    reset,
  };
}
