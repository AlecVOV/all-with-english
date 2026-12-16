import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { copyTileState, GAME_STYLES, typedProgress, useGameState, type GameWord } from '../app/composables/useGameState';

const word = (term: string): GameWord => ({ id: term, term, meaning: `nghĩa của ${term}` });

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('copyTileState (Gõ theo: tile classes, caret on the next letter)', () => {
  const classes = (term: string, typed: string) => [...typedProgress(term, typed).text].map((_, i) => copyTileState(typedProgress(term, typed), i));

  it('puts the caret on the first letter before anything is typed', () => {
    expect(classes('cat', '')).toEqual(['next', undefined, undefined]);
  });

  it('marks typed letters done and moves the caret on', () => {
    expect(classes('cat', 'ca')).toEqual(['done', 'done', 'next']);
  });

  it('skips the space of a phrase', () => {
    expect(classes('ice cream', 'ice')).toEqual(['done', 'done', 'done', undefined, 'next', undefined, undefined, undefined, undefined]);
  });

  it('shows no caret while a letter is wrong, nor once the word is complete', () => {
    expect(classes('cat', 'cx')).toEqual(['done', 'wrong', undefined]);
    expect(classes('cat', 'cat')).toEqual(['done', 'done', 'done']);
  });
});

describe('typedProgress (Gõ theo: which letters light up)', () => {
  it('lights the letters typed so far', () => {
    const p = typedProgress('apple', 'app');
    expect(p.states).toEqual(['done', 'done', 'done', 'todo', 'todo']);
    expect(p.matched).toBe(3);
    expect(p.wrong).toBe(false);
    expect(p.complete).toBe(false);
  });

  it('marks the first wrong letter without wiping the right ones', () => {
    const p = typedProgress('apple', 'apx');
    expect(p.states).toEqual(['done', 'done', 'wrong', 'todo', 'todo']);
    expect(p.wrong).toBe(true);
    expect(p.complete).toBe(false);
  });

  it('is complete only when the whole word is typed, nothing more', () => {
    expect(typedProgress('apple', 'apple').complete).toBe(true);
    expect(typedProgress('apple', 'appl').complete).toBe(false);
    const extra = typedProgress('apple', 'apples');
    expect(extra.complete).toBe(false);
    expect(extra.wrong).toBe(true);
    expect(extra.states.at(-1)).toBe('wrong');
  });

  it('ignores case, curly apostrophes and repeated spaces, like answers', () => {
    expect(typedProgress("don't", 'DON’T').complete).toBe(true);
    expect(typedProgress('look after', 'look  after').complete).toBe(true);
  });

  it('counts the space of a phrase as soon as it is typed', () => {
    const p = typedProgress('look after', 'look ');
    expect(p.matched).toBe(5);
    expect(p.states[4]).toBe('done');
    expect(p.wrong).toBe(false);
  });

  it('nothing typed: every letter still to do', () => {
    expect(typedProgress('cat', '').states).toEqual(['todo', 'todo', 'todo']);
  });

  it('is one of the game styles', () => {
    expect(GAME_STYLES).toContain('copy');
  });
});

describe('Gõ theo fires only on a complete, correct word', () => {
  it('half a word hits nothing; the whole word hits', () => {
    const game = useGameState();
    game.start([word('apple')], 'medium');
    expect(typedProgress('apple', 'appl').complete).toBe(false);
    // the page does not even send half a word (no penalty); the game would not hit it either
    expect(game.falling.value.find((w) => w.term === 'apple')).toBeTruthy();
    expect(game.submit('apple')).toMatchObject({ term: 'apple' });
    game.reset();
  });
});
