/**
 * What a theme is besides its CSS tokens (assets/css/themes/<id>.css):
 * name, browser theme-color, particles, celebrations, icons and an optional
 * 8-bit sound motif. Nothing here is stored on AWS.
 */
export const THEME_IDS = [
  'arcade',
  'noel',
  'tet',
  'halloween',
  'valentine',
  'trungthu',
  'sakura',
  'summer',
  'school',
  'music',
  'sports',
  'myth',
] as const;
export type ThemeId = (typeof THEME_IDS)[number];

/**
 * Pixel art as rows of characters, one per pixel:
 * '.' empty · '1'–'4' the theme's decoration colors (--t-d1…d4) ·
 * 'k' near-black · 'w' near-white · 'g' green · 'G' light green ·
 * 'o' orange · 'y' yellow · 'p' pink · 'b' blue · 'n' brown.
 */
export interface PixelArt {
  rows: string[];
}

export type ParticleMotion = 'fall' | 'diagonal' | 'rise' | 'float' | 'fly';

export interface ParticleKind {
  art: PixelArt;
  /** pixel size of one art pixel */
  scale: number;
  motion: ParticleMotion;
  /** seconds to cross the screen [min, max] */
  speed: [number, number];
  /** soft glow (fireflies, neon) */
  glow?: boolean;
}

export interface ThemeDef {
  id: ThemeId;
  /** Vietnamese display name */
  name: string;
  /** <meta name="theme-color"> */
  themeColor: string;
  /** preview swatches [page, card, accent] and decoration colors d1–d4 (same values as the CSS tokens) */
  preview: [string, string, string];
  deco: [string, string, string, string];
  /** ambient particles (several kinds mix); empty for none */
  particles: ParticleKind[];
  /** a small piece popped on a correct answer */
  correct: PixelArt;
  /** end-of-round celebration */
  clear: 'burst' | 'fireworks' | 'lanterns' | 'confetti' | 'rise';
  streak: PixelArt;
  /** up to 3 */
  icons: Array<{ name: string; art: PixelArt }>;
  /** notes [Hz, seconds] played on a correct answer, after the usual hit sound */
  motif?: Array<[number, number]>;
}

export const ART_COLORS: Record<string, string> = {
  '1': 'var(--t-d1)',
  '2': 'var(--t-d2)',
  '3': 'var(--t-d3)',
  '4': 'var(--t-d4)',
  k: '#1a1423',
  w: '#fbf7ef',
  g: '#2f8f46',
  G: '#7fd46b',
  o: '#ff8c2e',
  y: '#ffd23f',
  p: '#ff8fab',
  b: '#3a64e0',
  n: '#7a4b2a',
};

/** One SVG rect per horizontal run of same-colored pixels. */
export function artRects(art: PixelArt): Array<{ x: number; y: number; w: number; fill: string }> {
  const out: Array<{ x: number; y: number; w: number; fill: string }> = [];
  art.rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const ch = row[x]!;
      let w = 1;
      while (row[x + w] === ch) w++;
      const fill = ART_COLORS[ch];
      if (fill) out.push({ x, y, w, fill });
      x += w;
    }
  });
  return out;
}

export function artSize(art: PixelArt): { w: number; h: number } {
  return { w: Math.max(...art.rows.map((r) => r.length)), h: art.rows.length };
}
