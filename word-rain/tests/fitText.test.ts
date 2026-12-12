import { describe, expect, it } from 'vitest';
import { blockLeft, fitFontSize, fitTileSize, longestToken } from '../app/utils/fitText';

describe('longestToken', () => {
  it('picks the longest space-separated word; hyphenated words stay whole', () => {
    expect(longestToken('environmentally friendly')).toBe('environmentally');
    expect(longestToken('take care of somebody')).toBe('somebody');
    expect(longestToken('well-known fact')).toBe('well-known');
    expect(longestToken('  ')).toBe('');
  });
});

describe('fitFontSize', () => {
  it('keeps the maximum when the longest word fits', () => {
    expect(fitFontSize('apple', 300, { charEm: 1, maxPx: 16, minPx: 8 })).toBe(16);
  });

  it('shrinks so the longest word fits on one line (Press Start 2P: 1em per letter)', () => {
    // "responsibility" = 14 letters in 140px → 10px
    expect(fitFontSize('responsibility', 140, { charEm: 1, maxPx: 16, minPx: 6 })).toBe(10);
  });

  it('only the longest word of a phrase has to fit (phrases wrap at spaces)', () => {
    const phrase = fitFontSize('take care of somebody', 160, { charEm: 1, maxPx: 24, minPx: 6 });
    expect(phrase).toBe(20); // "somebody": 8 letters
    expect(phrase).toBeGreaterThan(fitFontSize('takecareofsomebody', 160, { charEm: 1, maxPx: 24, minPx: 6 }));
  });

  it('counts letter spacing', () => {
    // 14 letters × (s + 2px) ≤ 196 → s = 12
    expect(fitFontSize('responsibility', 196, { charEm: 1, spacingPx: 2, maxPx: 24, minPx: 6 })).toBe(12);
  });

  it('never goes under the floor, even if the word then overflows', () => {
    expect(fitFontSize('pneumonoultramicroscopic', 80, { charEm: 1, maxPx: 16, minPx: 7 })).toBe(7);
  });

  it('the result really fits whenever it is above the floor', () => {
    for (const text of ['responsibility', 'environmentally friendly', 'take care of somebody', 'a']) {
      for (const width of [120, 180, 240, 330]) {
        const size = fitFontSize(text, width, { charEm: 0.5, maxPx: 24, minPx: 10 });
        if (size > 10) expect([...longestToken(text)].length * size * 0.5).toBeLessThanOrEqual(width);
      }
    }
  });

  it('nonsense inputs give the maximum instead of NaN', () => {
    expect(fitFontSize('', 100)).toBe(24);
    expect(fitFontSize('apple', 0, { maxPx: 20 })).toBe(20);
  });
});

describe('fitTileSize', () => {
  it('fits the longest word on one row of tiles', () => {
    // 14 tiles + 13 gaps of 4 in 330px → (330 - 52) / 14 = 19.8 → 19
    expect(fitTileSize('responsibility', 330, { maxPx: 36, minPx: 14, gapPx: 4 })).toBe(19);
    expect(fitTileSize('cat', 330, { maxPx: 36 })).toBe(36);
    expect(fitTileSize('environmentally friendly', 330, { maxPx: 36, minPx: 14, gapPx: 4 })).toBe(18);
  });
});

describe('blockLeft', () => {
  it('matches the CSS anchor (left x%, back x% of its width) and stays inside the field', () => {
    expect(blockLeft(0, 100, 400)).toBe(0);
    expect(blockLeft(100, 100, 400)).toBe(300);
    expect(blockLeft(50, 100, 400)).toBe(150);
    for (let x = 0; x <= 100; x += 7) {
      for (const w of [40, 120, 300, 399]) {
        const left = blockLeft(x, w, 400);
        expect(left).toBeGreaterThanOrEqual(0);
        expect(left + w).toBeLessThanOrEqual(400);
      }
    }
  });

  it('a block wider than the field starts at its left edge', () => {
    expect(blockLeft(80, 500, 400)).toBe(0);
  });
});
