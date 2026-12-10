import { beforeEach, describe, expect, it } from 'vitest';
import { readBest, recordScore, scoreVariant } from '../app/utils/highScore';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  clear() {
    this.map.clear();
  }
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  key(i: number) {
    return [...this.map.keys()][i] ?? null;
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
  setItem(k: string, v: string) {
    this.map.set(k, String(v));
  }
}

let store: MemoryStorage;
beforeEach(() => {
  store = new MemoryStorage();
});

describe('recordScore', () => {
  it('keeps the first score as the record without calling it "new"', () => {
    expect(recordScore('set-1', 'fast', 8, store)).toEqual({ best: 8, previous: null, isNew: false });
    expect(readBest('set-1', 'fast', store)).toBe(8);
  });

  it('flags a beaten record as new and saves it', () => {
    recordScore('set-1', 'fast', 8, store);
    expect(recordScore('set-1', 'fast', 12, store)).toEqual({ best: 12, previous: 8, isNew: true });
    expect(readBest('set-1', 'fast', store)).toBe(12);
  });

  it('keeps the record on an equal or lower score', () => {
    recordScore('set-1', 'fast', 8, store);
    expect(recordScore('set-1', 'fast', 8, store)).toEqual({ best: 8, previous: 8, isNew: false });
    expect(recordScore('set-1', 'fast', 3, store)).toEqual({ best: 8, previous: 8, isNew: false });
  });

  it('separates records by speed and by lesson', () => {
    recordScore('set-1', 'fast', 8, store);
    recordScore('set-1', 'slow', 3, store);
    recordScore('set-2', 'fast', 20, store);
    expect(readBest('set-1', 'fast', store)).toBe(8);
    expect(readBest('set-1', 'slow', store)).toBe(3);
    expect(readBest('set-1', 'medium', store)).toBeNull();
    expect(readBest('set-2', 'fast', store)).toBe(20);
    expect(store.getItem('wordrain:best:set-1')).toBe('{"fast":8,"slow":3}');
  });

  it('does not save a zero score', () => {
    expect(recordScore('set-1', 'fast', 0, store)).toEqual({ best: 0, previous: null, isNew: false });
    expect(store.length).toBe(0);
  });

  it('survives a corrupt stored value', () => {
    store.setItem('wordrain:best:set-1', '{not json');
    expect(readBest('set-1', 'fast', store)).toBeNull();
    expect(recordScore('set-1', 'fast', 5, store).best).toBe(5);
    store.setItem('wordrain:best:set-2', '{"fast":"9","slow":-1,"medium":4}');
    expect(readBest('set-2', 'fast', store)).toBeNull();
    expect(readBest('set-2', 'slow', store)).toBeNull();
    expect(readBest('set-2', 'medium', store)).toBe(4);
  });

  it('works without any storage', () => {
    expect(recordScore('set-1', 'fast', 5, null)).toEqual({ best: 5, previous: null, isNew: false });
    expect(readBest('set-1', 'fast', null)).toBeNull();
  });
});

describe('scoreVariant', () => {
  it('keeps the plain speed for practice so older records still count', () => {
    expect(scoreVariant('fast')).toBe('fast');
    expect(scoreVariant('fast', 'practice')).toBe('fast');
  });

  it('gives the lives rule its own record per speed', () => {
    expect(scoreVariant('fast', 'lives')).toBe('lives-fast');
    recordScore('set-1', scoreVariant('fast'), 10, store);
    recordScore('set-1', scoreVariant('fast', 'lives'), 4, store);
    expect(readBest('set-1', 'fast', store)).toBe(10);
    expect(readBest('set-1', 'lives-fast', store)).toBe(4);
  });
});

describe('scoreVariant with the reverse style', () => {
  it('keeps typing records where they were and gives reverse its own', () => {
    expect(scoreVariant('fast', 'practice', 'type')).toBe('fast');
    expect(scoreVariant('fast', 'lives', 'type')).toBe('lives-fast');
    expect(scoreVariant('fast', 'practice', 'reverse')).toBe('reverse-fast');
    expect(scoreVariant('slow', 'lives', 'reverse')).toBe('reverse-lives-slow');
  });
});
