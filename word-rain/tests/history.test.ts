import { describe, expect, it } from 'vitest';
import { addHistory, HISTORY_MAX, loadHistory, type HistoryEntry } from '../app/utils/history';

function memStore() {
  const data: Record<string, string> = {};
  return { getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => void (data[k] = v) };
}
const entry = (n: number): HistoryEntry => ({
  at: `2026-12-${String((n % 28) + 1).padStart(2, '0')}T00:00:00Z`,
  wordSetId: `s${n}`,
  title: `Bài ${n}`,
  style: 'type',
  speed: 'medium',
  rule: 'practice',
  points: n,
  cleared: n,
  misses: 0,
  completed: true,
  className: null,
});

describe('play history on this device', () => {
  it('keeps the newest first, at most HISTORY_MAX', () => {
    const store = memStore();
    for (let i = 0; i < HISTORY_MAX + 5; i++) addHistory(store, entry(i));
    const h = loadHistory(store);
    expect(h).toHaveLength(HISTORY_MAX);
    expect(h[0]!.wordSetId).toBe(`s${HISTORY_MAX + 4}`);
  });

  it('ignores junk', () => {
    const store = memStore();
    store.setItem('wordrain:history', JSON.stringify([{ nope: 1 }, entry(1)]));
    expect(loadHistory(store)).toHaveLength(1);
    store.setItem('wordrain:history', '{bad');
    expect(loadHistory(store)).toEqual([]);
  });
});
