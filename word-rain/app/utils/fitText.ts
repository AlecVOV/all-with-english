/**
 * Long words and phrases ("responsibility", "environmentally friendly",
 * "take care of somebody") in a pixel font that is very wide (Press Start 2P
 * is 1em per letter). Rule everywhere: never break inside a word, only at
 * the spaces of a phrase; when the longest word does not fit, the text gets
 * smaller, down to a floor that is still readable.
 */

/** The longest space-separated word of a text (hyphenated words count as one). */
export function longestToken(text: string): string {
  let best = '';
  for (const w of text.trim().split(/\s+/)) if ([...w].length > [...best].length) best = w;
  return best;
}

export interface FitOptions {
  /** width of one letter, in em (Press Start 2P: 1; VT323 about 0.5) */
  charEm?: number;
  /** CSS letter-spacing in px, added after every letter */
  spacingPx?: number;
  /** the size to use when everything fits */
  maxPx?: number;
  /** never smaller than this, even if the word then overflows */
  minPx?: number;
}

/**
 * Font size (whole px) at which the longest word of `text` fits in
 * `maxWidth` px, between minPx and maxPx. Phrases wrap at their spaces, so
 * only the longest single word has to fit on one line.
 */
export function fitFontSize(text: string, maxWidth: number, { charEm = 1, spacingPx = 0, maxPx = 24, minPx = 10 }: FitOptions = {}): number {
  const letters = [...longestToken(text)].length;
  if (!letters || !(maxWidth > 0) || !(charEm > 0)) return maxPx;
  const size = (maxWidth - letters * spacingPx) / (letters * charEm);
  return Math.max(minPx, Math.min(maxPx, Math.floor(size)));
}

/**
 * Side of a square-ish letter tile (boss, Điền chữ, Gõ theo) so that the
 * longest word's tiles fit on one row of `maxWidth` px with `gapPx` between.
 */
export function fitTileSize(text: string, maxWidth: number, { maxPx = 36, minPx = 14, gapPx = 4 } = {}): number {
  const letters = [...longestToken(text)].length;
  if (!letters || !(maxWidth > 0)) return maxPx;
  const size = (maxWidth - (letters - 1) * gapPx) / letters;
  return Math.max(minPx, Math.min(maxPx, Math.floor(size)));
}

/**
 * Left edge (px) of a falling block of measured width `blockWidth` whose
 * horizontal position is `xPct` (0–100) of a field `fieldWidth` wide: the
 * same anchor as the CSS `left: x%; translate(-x%)`, clamped so the block
 * never leaves the field. A block wider than the field starts at 0.
 */
export function blockLeft(xPct: number, blockWidth: number, fieldWidth: number): number {
  const x = Math.min(100, Math.max(0, xPct)) / 100;
  const left = x * fieldWidth - x * blockWidth;
  return Math.max(0, Math.min(Math.max(0, fieldWidth - blockWidth), left));
}

/**
 * A word too wide for the arcade font (Press Start 2P, ~1 em a letter):
 * shown in the pixel font (VT323, ~0.5 em) instead, so it stays big enough
 * to read from the back of the class rather than shrinking to a small size.
 * A phrase counts by its longest word (it wraps between words).
 */
export const ARCADE_MAX_LETTERS = 11;
export const isLongTerm = (text: string) => [...longestToken(text)].length > ARCADE_MAX_LETTERS;

/**
 * How the answer options sit: two columns, or one when an option is long
 * (more than LONG_OPTION characters it would wrap to three lines or more in
 * half the width). `small`: those long options also get a smaller font.
 */
export const LONG_OPTION = 40;
export function optionsLayout(options: readonly string[] | undefined): { columns: 1 | 2; small: boolean } {
  const longest = Math.max(0, ...(options ?? []).map((o) => [...o.trim()].length));
  return { columns: longest > LONG_OPTION ? 1 : 2, small: longest > LONG_OPTION * 2 };
}
