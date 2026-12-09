import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_TICK_SECONDS,
  SPEED_PRESETS,
  normalizeAnswer,
  useGameState,
  type GameWord,
} from '../app/composables/useGameState';

const word = (term: string, id = term): GameWord => ({ id, term, meaning: `nghĩa của ${term}` });

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('normalizeAnswer', () => {
  it('folds the curly apostrophe phone keyboards insert', () => {
    expect(normalizeAnswer('Don’t')).toBe("don't");
    expect(normalizeAnswer('don‘t')).toBe("don't");
    expect(normalizeAnswer('donʼt')).toBe("don't");
  });

  it('collapses inner whitespace, trims, and ignores case', () => {
    expect(normalizeAnswer('  Ice \t  CREAM  ')).toBe('ice cream');
  });

  it('folds dash variants to a hyphen', () => {
    expect(normalizeAnswer('x–ray')).toBe('x-ray');
    expect(normalizeAnswer('x—ray')).toBe('x-ray');
  });

  it('keeps Vietnamese letters comparable whatever the Unicode form', () => {
    const decomposed = 'Tiếng'; // ê + combining acute
    expect(normalizeAnswer(decomposed)).toBe(normalizeAnswer('Tiếng'));
  });
});

describe('useGameState', () => {
  it('accepts an answer typed with smart punctuation and extra spaces', () => {
    const game = useGameState();
    game.start([word("don't")], 'medium');
    expect(game.submit('  Don’t ')).toBe(true);
    expect(game.score.value).toBe(1);
    game.reset();
  });

  it('matches a multi-word term typed with doubled spaces', () => {
    const game = useGameState();
    game.start([word('look after')], 'medium');
    expect(game.submit('look   after')).toBe(true);
    game.reset();
  });

  it('caps a huge dt so coming back to the tab does not drop every word', () => {
    const game = useGameState();
    game.start([word('apple')], 'medium');
    game.tick(120); // two minutes in a hidden tab
    const fallen = game.falling.value[0]!;
    expect(fallen.y).toBeCloseTo(SPEED_PRESETS.medium.base * MAX_TICK_SECONDS);
    expect(game.misses.value).toBe(0);
    game.reset();
  });

  it('ignores a negative dt', () => {
    const game = useGameState();
    game.start([word('apple')], 'medium');
    game.tick(-5);
    expect(game.falling.value[0]!.y).toBe(0);
    game.reset();
  });

  it('finishes as completed once every word is typed', () => {
    const game = useGameState();
    game.start([word('apple'), word('pear')], 'medium');
    expect(game.submit('apple')).toBe(true);
    expect(game.isFinished.value).toBe(false);

    vi.advanceTimersByTime(SPEED_PRESETS.medium.spawnIntervalMs);
    expect(game.falling.value.map((w) => w.term)).toEqual(['pear']);
    expect(game.submit('pear')).toBe(true);

    expect(game.isFinished.value).toBe(true);
    expect(game.isCompleted.value).toBe(true);
    game.reset();
  });

  it('puts a missed word back in the queue and keeps the round going', () => {
    const game = useGameState();
    game.start([word('apple')], 'fast');
    for (let i = 0; i < 200; i++) game.tick(MAX_TICK_SECONDS);

    expect(game.misses.value).toBeGreaterThanOrEqual(1);
    expect(game.isFinished.value).toBe(false);
    expect([...game.remaining.value, ...game.falling.value].map((w) => w.term)).toContain('apple');
    game.reset();
  });

  it('can be ended early, which is not a completed round', () => {
    const game = useGameState();
    game.start([word('apple'), word('pear')], 'medium');
    game.finish(false);
    expect(game.isFinished.value).toBe(true);
    expect(game.isCompleted.value).toBe(false);
    expect(game.falling.value).toEqual([]);
  });

  it('freezes falling, spawning, answers and the clock while paused', () => {
    const game = useGameState();
    game.start([word('apple'), word('pear')], 'medium');
    game.tick(0.05);
    const yBefore = game.falling.value[0]!.y;

    game.pause();
    game.tick(0.05);
    vi.advanceTimersByTime(SPEED_PRESETS.medium.spawnIntervalMs * 3);
    expect(game.falling.value).toHaveLength(1);
    expect(game.falling.value[0]!.y).toBe(yBefore);
    expect(game.submit('apple')).toBe(false);

    game.resume();
    vi.advanceTimersByTime(SPEED_PRESETS.medium.spawnIntervalMs);
    expect(game.falling.value).toHaveLength(2);

    // 3 intervals paused + 1 running: only the running time counts.
    game.finish(false);
    expect(game.elapsedSeconds.value).toBe(Math.round(SPEED_PRESETS.medium.spawnIntervalMs / 1000));
  });

  it('ends at once for an empty word list (why the play page blocks it)', () => {
    const game = useGameState();
    game.start([], 'medium');
    game.tick(0.016);
    expect(game.isFinished.value).toBe(true);
  });
});
