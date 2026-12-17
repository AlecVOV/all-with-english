import { ref, computed } from 'vue';

export interface GameWord {
  id: string;
  term: string;
  meaning: string;
  /** part of speech (round 11), shown as a small (n) tag; null when the lesson has none */
  pos?: string | null;
}

export interface FallingWord extends GameWord {
  fallId: number;
  x: number; // percent, 0-100
  y: number; // percent, 0-100 (100 = bottom)
  speed: number; // percent per second
  /** a golden word: hitting it triggers this power-up */
  power?: PowerType;
}

/**
 * Power-ups ride on golden words (POWER_CHANCE of the words spawned once the
 * first word has been typed). Hitting one:
 * - freeze: nothing falls or spawns for FREEZE_SECONDS
 * - double: points x2 for DOUBLE_SECONDS
 * - life: one life back (lives rule), or LIFE_POINTS points in practice
 * - bomb: every other word on screen goes back to the front of the queue
 *   (not cleared: the student still has to type them later)
 */
export type PowerType = 'freeze' | 'double' | 'life' | 'bomb';
export const POWER_TYPES: readonly PowerType[] = ['freeze', 'double', 'life', 'bomb'];
export const POWER_CHANCE = 0.12;
export const FREEZE_SECONDS = 5;
export const DOUBLE_SECONDS = 10;
export const LIFE_POINTS = 5;

export type GameSpeed = 'slow' | 'medium' | 'fast' | 'turbo';
export const GAME_SPEEDS: readonly GameSpeed[] = ['slow', 'medium', 'fast', 'turbo'];

/** practice: misses only go back to the queue; lives: the LIVES-th miss ends the round. */
export type GameRule = 'practice' | 'lives';
export const LIVES = 3;

/**
 * A wrong answer (a meaning button no falling word has, or a typed answer
 * that matches no falling word) costs the same in every style: the combo,
 * plus one life with the lives rule, or WRONG_POINTS points in practice
 * (never below 0). Without it, pressing all four buttons always won.
 */
export const WRONG_POINTS = 1;
export const WRONG_LIVES = 1;
export type WrongPenalty = 'life' | 'points';

export interface StartOptions {
  rule?: GameRule;
  /** golden power-up words (off unless asked for) */
  powerUps?: boolean;
  /** random source, for tests */
  rand?: () => number;
}

/**
 * type: blocks show the meaning, type the English word.
 * reverse: blocks show the word, pick its meaning.
 * listen: blocks show only blanks; the lowest word is read aloud, type what you hear.
 * copy (Gõ theo): blocks show the English word letter by letter; type it
 *   (letters light up as they are typed), Enter fires once it is complete.
 *   The broken block shows the meaning and IPA and says the word.
 */
export type GameStyle = 'type' | 'reverse' | 'listen' | 'copy';
export const GAME_STYLES: readonly GameStyle[] = ['type', 'reverse', 'listen', 'copy'];

export type LetterState = 'done' | 'wrong' | 'todo';

export interface TypedProgress {
  /** the term as compared (normalizeAnswer): one state per character of it */
  text: string;
  states: LetterState[];
  /** characters typed correctly from the start */
  matched: number;
  /** something typed does not fit the term (the first wrong letter is states[matched]) */
  wrong: boolean;
  /** the whole term typed, nothing extra: Enter fires */
  complete: boolean;
}

/**
 * Gõ theo: how far `typed` follows `term`, letter by letter. Letters typed
 * right are 'done'; the first letter that differs is 'wrong' (it flashes,
 * the word is not wiped); the rest are 'todo'. Same comparison as answers
 * (case, curly quotes, repeated spaces do not matter).
 */
export function typedProgress(term: string, typed: string): TypedProgress {
  const text = normalizeAnswer(term);
  // keep a trailing space: "look " is on its way to "look after"
  const t = normalizeAnswer(typed + '.').slice(0, -1);
  let matched = 0;
  while (matched < t.length && matched < text.length && t[matched] === text[matched]) matched++;
  const wrong = t.length > matched;
  const states: LetterState[] = [...text].map((_, i) => (i < matched ? 'done' : i === matched && wrong ? 'wrong' : 'todo'));
  if (wrong && matched >= text.length) states[text.length - 1] = 'wrong'; // typed past the end
  return { text, states, matched, wrong, complete: matched === text.length && !wrong && text.length > 0 };
}

/**
 * Gõ theo: the class of the tile at index i of the target word. 'next' is
 * the letter to type now (a blinking caret; a space is not a tile, so the
 * caret skips it); untyped letters after it get nothing (plain todo tiles).
 */
export function copyTileState(p: TypedProgress, i: number): 'done' | 'wrong' | 'next' | undefined {
  const state = p.states[i];
  if (state === 'done' || state === 'wrong') return state;
  if (p.wrong || p.complete) return undefined;
  const next = p.text[p.matched] === ' ' ? p.matched + 1 : p.matched;
  return i === next ? 'next' : undefined;
}

/** One "_" per letter of the term; spaces, hyphens and apostrophes stay ("don't" → "___'_"). */
export function blankMask(term: string): string {
  return normalizeAnswer(term).replace(/[^\s'\-]/g, '_');
}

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

export const SPEED_LABELS: Record<GameSpeed, string> = { slow: 'Chậm', medium: 'Vừa', fast: 'Nhanh', turbo: 'Siêu tốc' };

/**
 * Round 6: the old pace (medium ≈ 40 s for a word to land) bored students,
 * so every level is about 35–40% faster with words coming sooner, and
 * "Siêu tốc" is for the strong ones. Time for a word to cross the field at
 * the start of a round (it speeds up by `step` %/s per word typed):
 * slow ≈ 45 s, medium ≈ 30 s, fast ≈ 21 s, turbo ≈ 15 s.
 * Slow stays slower than the old medium, for students who type slowly.
 */
export const SPEED_PRESETS: Record<GameSpeed, SpeedPreset> = {
  slow: { base: 2.2, step: 0.1, spawnIntervalMs: 4000 },
  medium: { base: 3.3, step: 0.15, spawnIntervalMs: 3000 },
  fast: { base: 4.8, step: 0.22, spawnIntervalMs: 2400 },
  turbo: { base: 6.6, step: 0.3, spawnIntervalMs: 1900 },
};

/** A falling word back to a plain queued word (no position, speed or power). */
function toQueued({ fallId, x, y, speed, power, ...w }: FallingWord): GameWord {
  return w;
}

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
  /** Wrong answers this round (see WRONG_POINTS); empty answers do not count. */
  const wrong = ref(0);
  /** What the last wrong answer cost, and a counter that changes each time (for effects). */
  const lastWrong = ref<{ penalty: WrongPenalty; id: number } | null>(null);
  let wrongCounter = 0;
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
  /** Seconds of play (pauses excluded): the clock power-ups run on. */
  const clock = ref(0);
  const frozenUntil = ref(0);
  const doubleUntil = ref(0);
  /** The power-up just triggered (id changes every time), for effects and sound. */
  const lastPower = ref<{ type: PowerType; id: number } | null>(null);
  const freezeLeft = computed(() => Math.max(0, frozenUntil.value - clock.value));
  const doubleLeft = computed(() => Math.max(0, doubleUntil.value - clock.value));
  let powerUps = false;
  let rand: () => number = Math.random;
  let powerCounter = 0;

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
      if (remaining.value.length > 0 && freezeLeft.value <= 0) {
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
    const golden = powerUps && cleared.value > 0 && rand() < POWER_CHANCE;
    falling.value.push({
      ...word,
      fallId: fallCounter,
      x: pickX(),
      y: 0,
      speed: preset.base + cleared.value * preset.step,
      ...(golden ? { power: POWER_TYPES[Math.floor(rand() * POWER_TYPES.length)]! } : {}),
    });
  }

  function start(words: GameWord[], speed: GameSpeed = 'medium', options: StartOptions = {}) {
    stopSpawning();
    lives.value = options.rule === 'lives' ? LIVES : null;
    outOfLives.value = false;
    powerUps = options.powerUps ?? false;
    rand = options.rand ?? Math.random;
    clock.value = 0;
    frozenUntil.value = 0;
    doubleUntil.value = 0;
    lastPower.value = null;
    leftAtEnd.value = 0;
    preset = SPEED_PRESETS[speed];
    queue.value = words;
    remaining.value = [...words];
    falling.value = [];
    cleared.value = 0;
    misses.value = 0;
    missedIds.value = [];
    wrong.value = 0;
    lastWrong.value = null;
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
    const frozen = freezeLeft.value > 0;
    clock.value += dt;
    if (frozen) return;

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
      remaining.value.push(...missedNow.map(toQueued));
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
   * that hits nothing is a wrong answer (penalizeWrong); an empty one is ignored.
   */
  function submit(typed: string): FallingWord | null {
    if (!isRunning.value || isPaused.value) return null;
    const normalized = normalizeAnswer(typed);
    if (!normalized) return null;
    return hitLowest((w) => normalizeAnswer(w.term) === normalized);
  }

  /**
   * Reverse mode: a meaning button was pressed. Hits the lowest falling word
   * with that meaning; a meaning no falling word has is a wrong answer.
   */
  function submitMeaning(meaning: string): FallingWord | null {
    if (!isRunning.value || isPaused.value) return null;
    return hitLowest((w) => sameMeaning(w.meaning, meaning));
  }

  /** A wrong answer: combo lost, then a life (lives rule, the last one ends the round) or points. */
  function penalizeWrong() {
    combo.value = 0;
    wrong.value += 1;
    const penalty: WrongPenalty = lives.value !== null ? 'life' : 'points';
    lastWrong.value = { penalty, id: ++wrongCounter };
    if (lives.value !== null) {
      lives.value = Math.max(0, lives.value - WRONG_LIVES);
      if (lives.value === 0) {
        outOfLives.value = true;
        finish(false);
      }
    } else {
      points.value = Math.max(0, points.value - WRONG_POINTS);
    }
  }

  function hitLowest(matches: (w: FallingWord) => boolean): FallingWord | null {
    const candidates = falling.value.filter(matches).sort((a, b) => b.y - a.y);

    const hit = candidates[0];
    if (!hit) {
      // nothing on screen to answer (between two words): not the player's fault
      if (falling.value.length > 0) penalizeWrong();
      else combo.value = 0;
      return null;
    }

    falling.value = falling.value.filter((w) => w.fallId !== hit.fallId);
    cleared.value += 1;
    combo.value += 1;
    maxCombo.value = Math.max(maxCombo.value, combo.value);
    lastGain.value = comboMultiplier(combo.value) * (doubleLeft.value > 0 ? 2 : 1);
    points.value += lastGain.value;
    if (hit.power) applyPower(hit.power);

    if (
      remaining.value.length === 0 &&
      falling.value.length === 0 &&
      isRunning.value
    ) {
      finish(true);
    }

    return hit;
  }

  function applyPower(type: PowerType) {
    if (type === 'freeze') frozenUntil.value = clock.value + FREEZE_SECONDS;
    else if (type === 'double') doubleUntil.value = clock.value + DOUBLE_SECONDS;
    else if (type === 'life') {
      if (lives.value !== null) lives.value = Math.min(LIVES, lives.value + 1);
      else points.value += LIFE_POINTS;
    } else {
      remaining.value.unshift(...falling.value.map(toQueued));
      falling.value = [];
    }
    lastPower.value = { type, id: ++powerCounter };
  }

  function reset() {
    stopSpawning();
    queue.value = [];
    remaining.value = [];
    falling.value = [];
    cleared.value = 0;
    misses.value = 0;
    missedIds.value = [];
    wrong.value = 0;
    lastWrong.value = null;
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
    clock.value = 0;
    frozenUntil.value = 0;
    doubleUntil.value = 0;
    lastPower.value = null;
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
    wrong,
    lastWrong,
    isRunning,
    isPaused,
    isCompleted,
    lives,
    outOfLives,
    leftAtEnd,
    freezeLeft,
    doubleLeft,
    lastPower,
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
