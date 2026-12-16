import { afterEach, describe, expect, it, vi } from 'vitest';
import { fillMeanings, MEANING_TIMEOUT_MS, type MeaningRow } from '../app/utils/chainReview';
import type { WordInfo } from '../app/utils/dictionary';

const row = (word: string, meaning: string | null = null): MeaningRow => ({ word, pos: null, meaning, source: null, loading: true });
const info = (gloss: string, source: WordInfo['source'] = 'dictionaryapi'): WordInfo => ({ ipa: null, audio: null, definition: gloss, example: null, partOfSpeech: 'noun', gloss, source });

afterEach(() => vi.useRealTimers());

describe('fillMeanings (end-of-game word list)', () => {
  it('the counter reaches the end even when one lookup never answers (the 22/23 bug)', async () => {
    vi.useFakeTimers();
    const rows = Array.from({ length: 23 }, (_, i) => row(`w${i}`));
    // before: a request with no time limit that never settled kept "Đang tra nghĩa 22/23…" forever
    const lookup = (w: string) => (w === 'w21' ? new Promise<WordInfo | null>(() => {}) : Promise.resolve(info(`meaning of ${w}`)));
    let done = false;
    void fillMeanings(rows, lookup).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(10);
    expect(rows.filter((r) => r.loading).map((r) => r.word)).toEqual(['w21']);
    await vi.advanceTimersByTimeAsync(MEANING_TIMEOUT_MS);
    expect(done).toBe(true);
    expect(rows.every((r) => !r.loading)).toBe(true);
    expect(rows[21]).toMatchObject({ meaning: null, pos: null, source: null });
  });

  it('a failing lookup shows no meaning, the others still fill', async () => {
    const rows = [row('a1'), row('b2')];
    await fillMeanings(rows, (w) => (w === 'a1' ? Promise.reject(new Error('down')) : Promise.resolve(info('B', 'wiktionary'))));
    expect(rows[0]).toMatchObject({ loading: false, meaning: null });
    expect(rows[1]).toMatchObject({ loading: false, meaning: 'B', pos: 'noun', source: 'wiktionary' });
  });

  it('keeps the lesson (Vietnamese) meaning and only takes the part of speech', async () => {
    const rows = [row('apple', 'quả táo')];
    await fillMeanings(rows, async () => info('A fruit.'));
    expect(rows[0]).toMatchObject({ meaning: 'quả táo', pos: 'noun', source: null });
  });

  it('never runs more than 3 lookups at once', async () => {
    let running = 0;
    let peak = 0;
    const rows = Array.from({ length: 10 }, (_, i) => row(`w${i}`));
    await fillMeanings(rows, async () => {
      running = running + 1;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 1));
      running = running - 1;
      return null;
    });
    expect(peak).toBe(3);
  });
});
