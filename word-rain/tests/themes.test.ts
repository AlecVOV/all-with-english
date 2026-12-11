import { describe, expect, it } from 'vitest';
import { THEME_IDS, THEMES } from '../app/themes';
import { seasonKey, seasonOn, TET, TRUNG_THU } from '../app/themes/seasons';
import { artRects, artSize } from '../app/themes/types';
import { loadTheme, loadTried, rememberTried } from '../app/composables/useTheme';

function memStore() {
  const data: Record<string, string> = {};
  return { getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => void (data[k] = v) };
}

describe('theme definitions', () => {
  it('has all 12 themes (Arcade + 11 holidays), each with its own id', () => {
    expect(THEME_IDS).toHaveLength(12);
    for (const id of THEME_IDS) expect(THEMES[id].id).toBe(id);
  });

  it('keeps to at most 3 icons and valid pixel art', () => {
    for (const id of THEME_IDS) {
      const t = THEMES[id];
      expect(t.icons.length).toBeLessThanOrEqual(3);
      for (const art of [t.streak, t.correct, ...t.icons.map((i) => i.art), ...t.particles.map((p) => p.art)]) {
        expect(art.rows.length).toBeGreaterThan(0);
        expect(artRects(art).length).toBeGreaterThan(0);
        expect(artSize(art).w).toBeLessThanOrEqual(16);
      }
    }
  });

  it('names no sports brands', () => {
    const text = JSON.stringify(THEMES).toLowerCase();
    for (const banned of ['olympic', 'world cup', 'fifa']) expect(text).not.toContain(banned);
  });
});

describe('saved theme', () => {
  it('defaults to Arcade and ignores unknown values', () => {
    const s = memStore();
    expect(loadTheme(s)).toBe('arcade');
    s.setItem('wordrain:theme', 'noel');
    expect(loadTheme(s)).toBe('noel');
    s.setItem('wordrain:theme', 'nope');
    expect(loadTheme(s)).toBe('arcade');
    expect(loadTheme(null)).toBe('arcade');
  });

  it('remembers every theme tried, once each, in theme order', () => {
    const s = memStore();
    rememberTried(s, 'tet');
    rememberTried(s, 'arcade');
    rememberTried(s, 'tet');
    expect(loadTried(s)).toEqual(['arcade', 'tet']);
  });
});

describe('seasons', () => {
  it('has a lunar table for 2027–2030', () => {
    expect(Object.keys(TET)).toEqual(['2027', '2028', '2029', '2030']);
    expect(Object.keys(TRUNG_THU)).toEqual(['2027', '2028', '2029', '2030']);
  });

  it('suggests Tết three weeks ahead and a few days after', () => {
    expect(seasonOn('2027-01-20')?.theme).toBe('tet');
    expect(seasonOn('2027-02-12')?.theme).toBe('tet');
    expect(seasonOn('2027-02-13')?.theme).toBe('valentine');
    // Tết 2028 begins in January
    expect(seasonOn('2028-01-10')).toMatchObject({ theme: 'tet', year: 2028 });
  });

  it('Tết wins over Valentine when they overlap (2029)', () => {
    expect(seasonOn('2029-02-14')?.theme).toBe('tet');
  });

  it('knows the solar holidays', () => {
    expect(seasonOn('2026-12-11')?.theme).toBe('noel');
    expect(seasonOn('2027-10-31')?.theme).toBe('halloween');
    expect(seasonOn('2027-08-28')?.theme).toBe('school');
    // Trung Thu 2027 starts on 1 Sep and wins over the back-to-school days it overlaps
    expect(seasonOn('2027-09-05')?.theme).toBe('trungthu');
    expect(seasonOn('2027-09-14')?.theme).toBe('trungthu');
    expect(seasonOn('2027-07-01')).toBeNull();
  });

  it('dismissing hides one season, not the next year', () => {
    const a = seasonOn('2026-12-11')!;
    const b = seasonOn('2027-12-11')!;
    expect(seasonKey(a)).not.toBe(seasonKey(b));
  });
});
