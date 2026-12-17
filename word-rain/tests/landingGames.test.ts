/**
 * The landing page cannot fall behind the app again (Word Form was missing
 * after round 11): every game of utils/games.ts has its card and its
 * screenshot there, and every count on the page comes from the app's data.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GAMES, gameShot, vietnameseNumber } from '../app/utils/games';
import { LANDING_META } from '../app/utils/landing';
import { QUESTION_KINDS } from '../app/utils/battle';
import { BADGES } from '../app/utils/achievements';
import { DEFAULT_THEME, THEME_IDS } from '../app/themes';

const root = join(__dirname, '..');
const landing = readFileSync(join(root, 'app/pages/gioi-thieu.vue'), 'utf8');
const hub = readFileSync(join(root, 'app/pages/games/[id].vue'), 'utf8');
const template = landing.slice(landing.indexOf('<template>'), landing.indexOf('</template>\n\n<style'));

/** width × height of a WebP file (lossy VP8, lossless VP8L or extended VP8X) */
function webpSize(buf: Buffer): { w: number; h: number } | null {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') return null;
  const chunk = buf.toString('ascii', 12, 16);
  if (chunk === 'VP8X') return { w: 1 + buf.readUIntLE(24, 3), h: 1 + buf.readUIntLE(27, 3) };
  if (chunk === 'VP8 ') return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff };
  if (chunk === 'VP8L') {
    const b = buf.readUInt32LE(21);
    return { w: (b & 0x3fff) + 1, h: ((b >> 14) & 0x3fff) + 1 };
  }
  return null;
}

describe('every game is on the landing page', () => {
  it('the landing page and the lesson page both list utils/games.ts', () => {
    expect(landing).toMatch(/import \{[^}]*\bGAMES\b[^}]*\} from '\.\.\/utils\/games'/);
    expect(template).toContain('v-for="g in GAMES"');
    expect(template).toContain(':src="gameShot(g)"');
    expect(template).toContain(':alt="g.alt"');
    expect(hub).toMatch(/from '\.\.\/\.\.\/utils\/games'/);
    // no second, hand-written list of games on either page
    expect(landing).not.toMatch(/name: 'WORD RAIN'/);
    expect(hub).not.toMatch(/name: 'WORD RAIN'/);
  });

  for (const g of GAMES) {
    it(`${g.id}: a phone screenshot (390 × 760 WebP) and alt text`, () => {
      const file = join(root, 'public', gameShot(g));
      expect(existsSync(file), file).toBe(true);
      expect(webpSize(readFileSync(file))).toEqual({ w: 390, h: 760 });
      expect(g.alt.length).toBeGreaterThan(20);
      expect(g.text.length).toBeGreaterThan(20);
    });
  }

  it('the ids are unique and Word Form is one of them', () => {
    expect(new Set(GAMES.map((g) => g.id)).size).toBe(GAMES.length);
    expect(GAMES.map((g) => g.id)).toContain('wordform');
  });
});

describe('the counts on the landing page come from the data', () => {
  it('the games heading counts the games', () => {
    expect(landing).toContain('vietnameseNumber(GAMES.length)');
    expect(vietnameseNumber(GAMES.length)).toBe('Tám');
  });

  it('battle kinds, question choices, themes and badges are computed, never typed', () => {
    expect(template).toContain('QUESTION_KINDS.length');
    expect(template).toContain("QUESTION_CHOICES.join(");
    expect(template).toContain('holidayThemes.length');
    expect(template).toContain('BADGES.length');
    expect(QUESTION_KINDS.length).toBe(7);
    expect(THEME_IDS.filter((t) => t !== DEFAULT_THEME).length).toBeGreaterThan(0);
    expect(BADGES.length).toBeGreaterThan(0);
  });

  it('no number of games, kinds, themes or badges written by hand in the text', () => {
    const words = ['Hai', 'Ba', 'Bốn', 'Năm', 'Sáu', 'Bảy', 'Tám', 'Chín', 'Mười'].join('|');
    expect(template).not.toMatch(new RegExp(`\\b(${words}) cách luyện`));
    expect(template).not.toMatch(/\b\d+ (kiểu câu|theme lễ hội|huy hiệu|cách luyện)/);
    expect(landing).not.toMatch(/['"`]\s*\d+ (kiểu câu|theme lễ hội|huy hiệu)/);
  });
});

describe('the share description', () => {
  it('names Word Form and stays under about 160 characters', () => {
    expect(LANDING_META.description).toContain('Word Form');
    expect([...LANDING_META.description].length).toBeLessThanOrEqual(160);
  });
});
