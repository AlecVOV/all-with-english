import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_TICK_SECONDS,
  MIN_X_GAP,
  isPrefixMatch,
  maskTerm,
  SPEED_PRESETS,
  comboMultiplier,
  LIVES,
  pickChoices,
  blockMask,
  HINT_FROM_Y,
  normalizeAnswer,
  useGameState,
  blankMask,
  POWER_TYPES,
  FREEZE_SECONDS,
  DOUBLE_SECONDS,
  LIFE_POINTS,
  WRONG_POINTS,
  type GameWord,
  type PowerType,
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

describe('isPrefixMatch', () => {
  it('matches the start of a term, normalized', () => {
    expect(isPrefixMatch("don't", 'DON’')).toBe(true);
    expect(isPrefixMatch('look after', 'look  a')).toBe(true);
    expect(isPrefixMatch('apple', 'apx')).toBe(false);
  });

  it('matches nothing for empty or blank input', () => {
    expect(isPrefixMatch('apple', '')).toBe(false);
    expect(isPrefixMatch('apple', '   ')).toBe(false);
  });
});

describe('maskTerm', () => {
  it('shows typed letters then one blank per remaining letter', () => {
    expect(maskTerm('apple', 'a')).toBe('a____');
    expect(maskTerm('apple', 'ap')).toBe('ap___');
    expect(maskTerm('apple', 'apple')).toBe('apple');
  });

  it('keeps spaces, hyphens and apostrophes visible', () => {
    expect(maskTerm('look after', 'lo')).toBe('lo__ _____');
    expect(maskTerm("don't", 'do')).toBe("do_'_");
    expect(maskTerm('x-ray', 'x')).toBe('x-___');
  });

  it('follows normalization (case, curly apostrophe)', () => {
    expect(maskTerm("Don't", 'DON’')).toBe("don'_");
  });

  it('is null when the typed text does not start the term', () => {
    expect(maskTerm('apple', 'b')).toBeNull();
    expect(maskTerm('apple', '')).toBeNull();
  });
});

describe('blockMask (first-letter hint)', () => {
  const low = HINT_FROM_Y + 1;
  const high = HINT_FROM_Y - 1;

  it('shows nothing high up when the word is not being typed', () => {
    expect(blockMask('apple', high, '', false)).toBeNull();
    expect(blockMask('apple', HINT_FROM_Y, '', false)).toBeNull();
  });

  it('shows the first letter and blanks once the word is low', () => {
    expect(blockMask('apple', low, '', false)).toBe('a____');
    expect(blockMask('Look after', low, '', false)).toBe('l___ _____');
  });

  it('shows the typed letters while the word is the target, high or low', () => {
    expect(blockMask('apple', high, 'ap', true)).toBe('ap___');
    expect(blockMask('apple', low, 'app', true)).toBe('app__');
  });

  it('falls back to the hint when the typed text does not fit this word', () => {
    expect(blockMask('apple', low, 'x', true)).toBe('a____');
    expect(blockMask('apple', low, 'pe', false)).toBe('a____');
  });
});

describe('SPEED_PRESETS', () => {
  it('orders slow < medium < fast < turbo, in speed and in how often words come', () => {
    const { slow, medium, fast, turbo } = SPEED_PRESETS;
    for (const [a, b] of [[slow, medium], [medium, fast], [fast, turbo]] as const) {
      expect(a.base).toBeLessThan(b.base);
      expect(a.step).toBeLessThan(b.step);
      expect(a.spawnIntervalMs).toBeGreaterThan(b.spawnIntervalMs);
    }
  });

  it('medium lands a word in about 30 s (was about 40 s), slow stays under the old medium pace', () => {
    const seconds = (base: number) => 100 / base;
    expect(seconds(SPEED_PRESETS.medium.base)).toBeGreaterThan(25);
    expect(seconds(SPEED_PRESETS.medium.base)).toBeLessThan(35);
    expect(SPEED_PRESETS.slow.base).toBeLessThan(2.4); // the old medium
  });
});

describe('useGameState', () => {
  it('accepts an answer typed with smart punctuation and extra spaces', () => {
    const game = useGameState();
    game.start([word("don't")], 'medium');
    expect(game.submit('  Don’t ')).toBeTruthy();
    expect(game.cleared.value).toBe(1);
    game.reset();
  });

  it('matches a multi-word term typed with doubled spaces', () => {
    const game = useGameState();
    game.start([word('look after')], 'medium');
    expect(game.submit('look   after')).toMatchObject({ term: 'look after' });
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
    expect(game.submit('apple')).toMatchObject({ term: 'apple' });
    expect(game.isFinished.value).toBe(false);

    vi.advanceTimersByTime(SPEED_PRESETS.medium.spawnIntervalMs);
    expect(game.falling.value.map((w) => w.term)).toEqual(['pear']);
    expect(game.submit('pear')).toMatchObject({ term: 'pear' });

    expect(game.isFinished.value).toBe(true);
    expect(game.isCompleted.value).toBe(true);
    game.reset();
  });

  it('puts a missed word back in the queue and keeps the round going', () => {
    const game = useGameState();
    game.start([word('apple')], 'fast');
    // long enough for the word to cross the whole field at the fast pace
    const seconds = Math.ceil(100 / SPEED_PRESETS.fast.base) + 1;
    for (let i = 0; i < seconds / MAX_TICK_SECONDS; i++) game.tick(MAX_TICK_SECONDS);

    expect(game.misses.value).toBeGreaterThanOrEqual(1);
    expect(game.isFinished.value).toBe(false);
    expect([...game.remaining.value, ...game.falling.value].map((w) => w.term)).toContain('apple');
    game.reset();
  });

  it('remembers each missed word once, even when it is missed again', () => {
    const game = useGameState();
    game.start([word('apple', 'id-a')], 'fast');
    const fall = () => {
      const seconds = Math.ceil(100 / SPEED_PRESETS.fast.base) + 1;
      for (let i = 0; i < seconds / MAX_TICK_SECONDS; i++) game.tick(MAX_TICK_SECONDS);
    };
    fall();
    vi.advanceTimersByTime(SPEED_PRESETS.fast.spawnIntervalMs); // missed word comes back
    fall();
    expect(game.misses.value).toBe(2);
    expect(game.missedIds.value).toEqual(['id-a']);

    game.start([word('apple', 'id-a')], 'fast');
    expect(game.missedIds.value).toEqual([]);
    game.reset();
  });

  it('has no missed words when every word is typed in time', () => {
    const game = useGameState();
    game.start([word('apple', 'id-a')], 'medium');
    game.submit('apple');
    expect(game.isCompleted.value).toBe(true);
    expect(game.missedIds.value).toEqual([]);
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
    expect(game.submit('apple')).toBeNull();

    game.resume();
    vi.advanceTimersByTime(SPEED_PRESETS.medium.spawnIntervalMs);
    expect(game.falling.value).toHaveLength(2);

    // 3 intervals paused + 1 running: only the running time counts.
    game.finish(false);
    expect(game.elapsedSeconds.value).toBe(Math.round(SPEED_PRESETS.medium.spawnIntervalMs / 1000));
  });

  it('togglePause flips between paused and running (Esc / ⏸)', () => {
    const game = useGameState();
    game.start([word('apple'), word('pear')], 'medium');
    expect(game.togglePause()).toBe(true);
    expect(game.isPaused.value).toBe(true);
    expect(game.togglePause()).toBe(false);
    expect(game.isPaused.value).toBe(false);
    expect(game.submit('apple')).toMatchObject({ term: 'apple' });
  });

  it('togglePause does nothing before a round starts or after it ends', () => {
    const game = useGameState();
    expect(game.togglePause()).toBe(false);
    game.start([word('apple')], 'medium');
    game.finish(false);
    expect(game.togglePause()).toBe(false);
  });

  it('spreads consecutive words apart horizontally so they do not overlap', () => {
    const game = useGameState();
    for (let round = 0; round < 20; round++) {
      game.start(Array.from({ length: 12 }, (_, i) => word(`w${i}`)), 'fast');
      vi.advanceTimersByTime(SPEED_PRESETS.fast.spawnIntervalMs * 11);
      const xs = game.falling.value.map((w) => w.x);
      expect(xs).toHaveLength(12);
      for (let i = 1; i < xs.length; i++) {
        expect(Math.abs(xs[i]! - xs[i - 1]!)).toBeGreaterThanOrEqual(MIN_X_GAP - 1e-9);
        expect(xs[i]).toBeGreaterThanOrEqual(10);
        expect(xs[i]).toBeLessThanOrEqual(90);
      }
    }
    game.reset();
  });

  it('ends at once for an empty word list (why the play page blocks it)', () => {
    const game = useGameState();
    game.start([], 'medium');
    game.tick(0.016);
    expect(game.isFinished.value).toBe(true);
  });
});

describe('combo scoring', () => {
  const words = (n: number) => Array.from({ length: n }, (_, i) => word(`w${i}`));

  /** Spawn every word at once so each can be typed straight away. */
  function startAll(game: ReturnType<typeof useGameState>, n: number) {
    game.start(words(n), 'slow');
    vi.advanceTimersByTime(SPEED_PRESETS.slow.spawnIntervalMs * n);
  }

  it('multiplies by 2 from the 5th in a row and by 3 from the 10th', () => {
    expect([1, 4, 5, 9, 10, 25].map(comboMultiplier)).toEqual([1, 1, 2, 2, 3, 3]);
  });

  it('adds 1 x multiplier per word and keeps cleared as the plain word count', () => {
    const game = useGameState();
    startAll(game, 11);
    for (let i = 0; i < 11; i++) expect(game.submit(`w${i}`)).toBeTruthy();
    // 4 words x1, 5 words x2, 2 words x3
    expect(game.points.value).toBe(4 + 10 + 6);
    expect(game.cleared.value).toBe(11);
    expect(game.combo.value).toBe(11);
    expect(game.maxCombo.value).toBe(11);
    expect(game.lastGain.value).toBe(3);
  });

  it('resets the combo on a wrong answer but not on an empty one', () => {
    const game = useGameState();
    startAll(game, 6);
    game.submit('w0');
    game.submit('w1');
    expect(game.submit('   ')).toBeNull();
    expect(game.combo.value).toBe(2);
    expect(game.submit('nope')).toBeNull();
    expect(game.combo.value).toBe(0);
    expect(game.maxCombo.value).toBe(2);
    game.submit('w2');
    expect(game.combo.value).toBe(1);
    expect(game.multiplier.value).toBe(1);
    game.reset();
  });

  it('resets the combo when a word reaches the ground', () => {
    const game = useGameState();
    game.start([word('apple'), word('pear')], 'fast');
    vi.advanceTimersByTime(SPEED_PRESETS.fast.spawnIntervalMs);
    game.submit('apple');
    expect(game.combo.value).toBe(1);
    const seconds = Math.ceil(100 / SPEED_PRESETS.fast.base) + 1;
    for (let i = 0; i < seconds / MAX_TICK_SECONDS; i++) game.tick(MAX_TICK_SECONDS);
    expect(game.misses.value).toBeGreaterThanOrEqual(1);
    expect(game.combo.value).toBe(0);
    expect(game.maxCombo.value).toBe(1);
    game.reset();
  });

  it('starts every round from zero', () => {
    const game = useGameState();
    startAll(game, 2);
    game.submit('w0');
    game.start(words(2), 'slow');
    expect([game.points.value, game.combo.value, game.maxCombo.value, game.lastGain.value]).toEqual([0, 0, 0, 0]);
    game.reset();
  });
});

describe('lives rule (3 mạng)', () => {
  const fallSeconds = Math.ceil(100 / SPEED_PRESETS.fast.base) + 1;
  /** Let whatever is falling reach the ground, then bring the next word in. */
  function dropOne(game: ReturnType<typeof useGameState>) {
    for (let i = 0; i < fallSeconds / MAX_TICK_SECONDS && game.isRunning.value; i++) game.tick(MAX_TICK_SECONDS);
    vi.advanceTimersByTime(SPEED_PRESETS.fast.spawnIntervalMs);
  }

  it('starts with LIVES lives and loses one per word that lands', () => {
    const game = useGameState();
    game.start([word('apple')], 'fast', { rule: 'lives' });
    expect(game.lives.value).toBe(LIVES);
    dropOne(game);
    expect(game.lives.value).toBe(LIVES - 1);
    expect(game.isRunning.value).toBe(true);
    game.reset();
  });

  it('ends the round, not completed, on the last life', () => {
    const game = useGameState();
    game.start([word('apple'), word('pear')], 'fast', { rule: 'lives' });
    game.submit('apple');
    vi.advanceTimersByTime(SPEED_PRESETS.fast.spawnIntervalMs); // pear comes in
    for (let i = 0; i < LIVES; i++) dropOne(game);
    expect(game.lives.value).toBe(0);
    expect(game.outOfLives.value).toBe(true);
    expect(game.isFinished.value).toBe(true);
    expect(game.isCompleted.value).toBe(false);
    expect(game.misses.value).toBe(LIVES);
    expect(game.leftAtEnd.value).toBe(1); // pear was never cleared
    expect(game.cleared.value).toBe(1);
  });

  it('a wrong answer costs a life, like a word reaching the ground', () => {
    const game = useGameState();
    game.start([word('apple')], 'fast', { rule: 'lives' });
    game.submit('nope');
    expect(game.lives.value).toBe(LIVES - 1);
    expect(game.wrong.value).toBe(1);
    expect(game.lastWrong.value?.penalty).toBe('life');
    game.reset();
  });

  it('losing the last life to wrong answers ends the round (lost, no boss)', () => {
    const game = useGameState();
    game.start([word('apple')], 'fast', { rule: 'lives' });
    for (let i = 0; i < LIVES; i++) game.submit(`wrong${i}`);
    expect(game.isFinished.value).toBe(true);
    expect(game.isCompleted.value).toBe(false);
    expect(game.outOfLives.value).toBe(true);
    expect(game.wrong.value).toBe(LIVES);
  });

  it('can still be cleared with lives left', () => {
    const game = useGameState();
    game.start([word('apple')], 'fast', { rule: 'lives' });
    dropOne(game);
    game.submit('apple');
    expect(game.isCompleted.value).toBe(true);
    expect(game.outOfLives.value).toBe(false);
    expect(game.lives.value).toBe(LIVES - 1);
  });

  it('practice mode has no lives and never ends on misses', () => {
    const game = useGameState();
    game.start([word('apple')], 'fast');
    expect(game.lives.value).toBeNull();
    for (let i = 0; i < LIVES + 2; i++) dropOne(game);
    expect(game.isRunning.value).toBe(true);
    expect(game.misses.value).toBe(LIVES + 2);
    game.reset();
  });

  it('records how many words were left when the player quits', () => {
    const game = useGameState();
    game.start([word('apple'), word('pear'), word('plum')], 'fast');
    game.submit('apple');
    game.finish(false);
    expect(game.leftAtEnd.value).toBe(2);
    game.finish(false); // a second finish changes nothing
    expect(game.leftAtEnd.value).toBe(2);
  });
});

describe('wrong answers', () => {
  it('practice: a wrong answer takes points, never below 0, and is counted', () => {
    const game = useGameState();
    game.start(['w0', 'w1', 'w2', 'w3'].map((t) => word(t)), 'slow');
    vi.advanceTimersByTime(SPEED_PRESETS.slow.spawnIntervalMs * 4);
    game.submit('w0');
    game.submit('w1');
    expect(game.points.value).toBe(2);
    game.submit('nope');
    expect(game.points.value).toBe(2 - WRONG_POINTS);
    expect(game.lastWrong.value?.penalty).toBe('points');
    for (let i = 0; i < 5; i++) game.submit('nope');
    expect(game.points.value).toBe(0);
    expect(game.wrong.value).toBe(6);
    expect(game.isRunning.value).toBe(true);
    game.reset();
  });

  it('typing, listening and picking a meaning cost the same', () => {
    const typed = useGameState();
    typed.start([word('apple')], 'fast', { rule: 'lives' });
    typed.submit('pear');
    const picked = useGameState();
    picked.start([word('apple')], 'fast', { rule: 'lives' });
    picked.submitMeaning('nghĩa của pear');
    expect(picked.lives.value).toBe(typed.lives.value);
    expect(picked.wrong.value).toBe(typed.wrong.value);
    typed.reset();
    picked.reset();
  });

  it('an empty answer is not wrong', () => {
    const game = useGameState();
    game.start([word('apple')], 'fast', { rule: 'lives' });
    game.submit('   ');
    expect(game.lives.value).toBe(LIVES);
    expect(game.wrong.value).toBe(0);
    game.reset();
  });

  it('pressing every button no longer clears a reverse round for free', () => {
    const lesson = ['apple', 'pear', 'plum', 'fig'].map((t) => word(t));
    const game = useGameState();
    game.start(lesson, 'slow', { rule: 'lives' });
    // the falling word is apple; try the three other meanings first
    for (const m of ['nghĩa của pear', 'nghĩa của plum', 'nghĩa của fig']) game.submitMeaning(m);
    expect(game.outOfLives.value).toBe(true);
    expect(game.cleared.value).toBe(0);
  });
});

describe('reverse mode (chọn nghĩa)', () => {
  const lesson = ['apple', 'pear', 'plum', 'fig', 'kiwi', 'lime'].map((t) => word(t));

  it('offers the right meaning plus 3 others from the lesson', () => {
    for (let k = 0; k < 20; k++) {
      const choices = pickChoices(lesson[0]!, lesson);
      expect(choices).toHaveLength(4);
      expect(choices).toContain('nghĩa của apple');
      expect(new Set(choices).size).toBe(4);
      for (const c of choices) expect(lesson.map((w) => w.meaning)).toContain(c);
    }
  });

  it('gives fewer buttons for a lesson with fewer than 4 distinct meanings', () => {
    expect(pickChoices(lesson[0]!, lesson.slice(0, 2)).sort()).toEqual(['nghĩa của apple', 'nghĩa của pear']);
    expect(pickChoices(lesson[0]!, lesson.slice(0, 1))).toEqual(['nghĩa của apple']);
    const twins = [word('big'), { id: 'large', term: 'large', meaning: ' nghĩa của  big' }, word('small')];
    expect(pickChoices(twins[0]!, twins)).toHaveLength(2); // "big" and "large" share a meaning
  });

  it('puts the answer in every position over time', () => {
    const seen = new Set<number>();
    for (let k = 0; k < 200; k++) seen.add(pickChoices(lesson[0]!, lesson).indexOf('nghĩa của apple'));
    expect([...seen].sort()).toEqual([0, 1, 2, 3]);
  });

  it('a picked meaning hits the lowest falling word with it', () => {
    const game = useGameState();
    game.start([word('apple'), word('pear')], 'slow');
    vi.advanceTimersByTime(SPEED_PRESETS.slow.spawnIntervalMs);
    expect(game.submitMeaning('nghĩa của pear')).toMatchObject({ term: 'pear' });
    expect(game.cleared.value).toBe(1);
    expect(game.combo.value).toBe(1);
    game.reset();
  });

  it('a meaning no falling word has is wrong and breaks the combo', () => {
    const game = useGameState();
    game.start([word('apple'), word('pear')], 'slow');
    game.submitMeaning('nghĩa của apple');
    expect(game.submitMeaning('nghĩa của pear')).toBeNull(); // pear has not spawned yet
    expect(game.combo.value).toBe(0);
    game.reset();
  });
});

describe('blankMask', () => {
  it('shows one blank per letter and keeps spaces and punctuation', () => {
    expect(blankMask('Apple')).toBe('_____');
    expect(blankMask("don't")).toBe("___'_");
    expect(blankMask('look after')).toBe('____ _____');
  });
});

describe('power-ups', () => {
  /** Always golden; the power is POWER_TYPES[index]. */
  const always = (index: number) => {
    let n = 0;
    // spawnNext asks rand() twice for a golden word: chance, then which power
    return () => (n++ % 2 === 0 ? 0 : (index + 0.5) / POWER_TYPES.length);
  };
  const words = ['a1', 'b2', 'c3', 'd4', 'e5'].map((t) => word(t));

  /** Start, type the first word (never golden), let the second one spawn golden. */
  function setup(type: PowerType, rule: 'practice' | 'lives' = 'practice') {
    const game = useGameState();
    game.start(words, 'medium', { rule, powerUps: true, rand: always(POWER_TYPES.indexOf(type)) });
    expect(game.falling.value[0]!.power).toBeUndefined();
    game.submit('a1');
    vi.advanceTimersByTime(SPEED_PRESETS.medium.spawnIntervalMs);
    const golden = game.falling.value.find((w) => w.power);
    expect(golden?.power).toBe(type);
    return { game, golden: golden! };
  }

  it('are off unless asked for', () => {
    const game = useGameState();
    game.start(words, 'medium', { rand: () => 0 });
    game.submit('a1');
    vi.advanceTimersByTime(SPEED_PRESETS.medium.spawnIntervalMs * 3);
    expect(game.falling.value.some((w) => w.power)).toBe(false);
    game.reset();
  });

  it('freeze stops falling and spawning for a while', () => {
    const { game, golden } = setup('freeze');
    game.submit(golden.term);
    expect(game.lastPower.value?.type).toBe('freeze');
    vi.advanceTimersByTime(SPEED_PRESETS.medium.spawnIntervalMs);
    const before = game.falling.value.map((w) => w.y);
    const count = game.falling.value.length;
    game.tick(0.1);
    expect(game.falling.value.map((w) => w.y)).toEqual(before);
    vi.advanceTimersByTime(SPEED_PRESETS.medium.spawnIntervalMs);
    expect(game.falling.value.length).toBe(count);
    for (let i = 0; i < FREEZE_SECONDS * 10 + 1; i++) game.tick(0.1);
    expect(game.freezeLeft.value).toBe(0);
    game.tick(0.1);
    expect(game.falling.value.every((w, i) => w.y > (before[i] ?? 0) || before[i] === undefined)).toBe(true);
    game.reset();
  });

  it('double gives twice the points for a while', () => {
    const { game, golden } = setup('double');
    game.submit(golden.term);
    expect(game.lastGain.value).toBe(1); // the golden word itself scores normally
    vi.advanceTimersByTime(SPEED_PRESETS.medium.spawnIntervalMs);
    const next = game.falling.value[0]!;
    const before = game.points.value;
    game.submit(next.term);
    expect(game.points.value - before).toBe(2);
    for (let i = 0; i < DOUBLE_SECONDS * 10 + 1; i++) game.tick(0.1);
    expect(game.doubleLeft.value).toBe(0);
    game.reset();
  });

  it('life gives a life back in lives mode, points in practice', () => {
    const lives = setup('life', 'lives');
    // lose a life first: let the first falling word reach the ground
    const g = lives.game;
    const other = g.falling.value.find((w) => !w.power);
    if (other) other.y = 99.99;
    g.tick(0.1);
    const after = g.lives.value!;
    g.submit(lives.golden.term);
    expect(g.lives.value).toBe(Math.min(LIVES, after + 1));
    g.reset();

    const practice = setup('life');
    const before = practice.game.points.value;
    practice.game.submit(practice.golden.term);
    expect(practice.game.points.value - before).toBe(1 + LIFE_POINTS);
    practice.game.reset();
  });

  it('bomb sends the other words back to the front of the queue, not cleared', () => {
    const { game, golden } = setup('bomb');
    vi.advanceTimersByTime(SPEED_PRESETS.medium.spawnIntervalMs);
    const others = game.falling.value.filter((w) => w.fallId !== golden.fallId).map((w) => w.id);
    expect(others.length).toBeGreaterThan(0);
    const cleared = game.cleared.value;
    game.submit(golden.term);
    expect(game.falling.value).toHaveLength(0);
    expect(game.cleared.value).toBe(cleared + 1);
    expect(game.remaining.value.slice(0, others.length).map((w) => w.id)).toEqual(others);
    expect(game.remaining.value.every((w) => !('power' in w) && !('fallId' in w))).toBe(true);
    game.reset();
  });
});
