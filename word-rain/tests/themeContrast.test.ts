import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { THEME_IDS } from '../app/themes';

/**
 * Every theme's token file (app/assets/css/themes/<id>.css) is read as text and
 * every role pair is checked with the WCAG 2.x contrast formula:
 * text ≥ 4.5:1 on what it sits on, pixel outlines ≥ 3:1.
 */
const THEME_DIR = join(__dirname, '../app/assets/css/themes');

function tokens(id: string): Record<string, string> {
  const css = readFileSync(join(THEME_DIR, `${id}.css`), 'utf8');
  const out: Record<string, string> = {};
  for (const m of css.matchAll(/--t-([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) out[m[1]!] = m[2]!.toLowerCase();
  return out;
}

function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
}

const TEXT = ['text', 'muted', 'hl', 'info', 'ok', 'bad', 'warm'];

/** [label, foreground token, background token, minimum] */
function pairs(): Array<[string, string, string, number]> {
  const out: Array<[string, string, string, number]> = [];
  for (const k of TEXT) {
    for (const bg of ['bg', 'sunken', 'field']) out.push([`${k} on ${bg}`, k, bg, 4.5]);
    out.push([`s-${k} on surface`, `s-${k}`, 'surface', 4.5]);
  }
  out.push(['button text on accent', 'on-fill', 'f-acc', 4.5]);
  out.push(['button text on success', 'on-fill', 'f-ok', 4.5]);
  out.push(['button text on info', 'on-fill', 'f-info', 4.5]);
  out.push(['button text on danger', 'on-bad', 'f-bad', 4.5]);
  out.push(['button text on neutral', 'on-neu', 'f-neu', 4.5]);
  out.push(['chip text on shadow', 'on-shadow', 'shadow', 4.5]);
  out.push(['chip hint on shadow', 'on-shadow-alt', 'shadow', 4.5]);
  out.push(['outline on surface', 'outline', 'surface', 3]);
  out.push(['focus ring on bg', 'focus', 'bg', 3]);
  out.push(['chart bar on sunken', 'chart', 'sunken', 3]);
  out.push(['danger bar on its track', 'bar-bad', 'shadow', 3]);
  out.push(['count on a danger bar', 'on-fill', 'bar-bad', 4.5]);
  out.push(['chart hover on sunken', 'chart-hi', 'sunken', 3]);
  // Gõ theo tiles: each kind readable, and a typed tile stands apart from an untyped one by lightness alone
  out.push(['copy: untyped letter', 'copy-todo-fg', 'copy-todo', 4.5]);
  out.push(['copy: typed letter', 'copy-done-fg', 'copy-done', 4.5]);
  out.push(['copy: wrong letter', 'copy-wrong-fg', 'copy-wrong', 4.5]);
  out.push(['copy: typed tile vs untyped tile', 'copy-done', 'copy-todo', 3]);
  return out;
}

describe('theme contrast', () => {
  it('has a token file for every theme, and no stray files', () => {
    const files = readdirSync(THEME_DIR).filter((f) => f.endsWith('.css')).map((f) => f.replace('.css', ''));
    expect(files.sort()).toEqual([...THEME_IDS].sort());
  });

  for (const id of THEME_IDS) {
    it(`${id}: every role pair meets WCAG`, () => {
      const t = tokens(id);
      const failures: string[] = [];
      for (const [label, fg, bg, min] of pairs()) {
        expect(t[fg], `${id} is missing --t-${fg}`).toBeDefined();
        expect(t[bg], `${id} is missing --t-${bg}`).toBeDefined();
        const c = contrast(t[fg]!, t[bg]!);
        if (c < min) failures.push(`${label}: ${c.toFixed(2)} < ${min}`);
      }
      // a card's edge must show on the page: either its outline or its fill
      const edge = Math.max(contrast(t.outline!, t.bg!), contrast(t.surface!, t.bg!));
      if (edge < 3) failures.push(`card edge on bg: ${edge.toFixed(2)} < 3`);
      expect(failures).toEqual([]);
    });
  }

  it('computes contrast like WCAG', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
  });
});

describe('components use roles, not the raw palette', () => {
  /** files allowed to keep --px-* colors: sprites (same in every theme) and QR codes (must stay dark on light) */
  const ALLOWED: Record<string, number> = {
    'BossSprite.vue': Infinity,
    'PixelMedal.vue': Infinity,
    'ThemeIcon.vue': Infinity,
    'PixelAvatar.vue': Infinity, // the student's avatar sprite
    'BootScreen.vue': 17, // the cloud and the two player sprites
    'WordRainGame.vue': 4, // the cannon sprite
    'ShareLesson.vue': 1, // QR code
    'host.vue': 2, // QR code
    'ChainOnline.vue': 2, // QR code
  };

  function vueFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? vueFiles(join(dir, e.name)) : e.name.endsWith('.vue') ? [join(dir, e.name)] : [],
    );
  }

  it('never uses :global() in a scoped style (Vue drops what follows it: once it hid the whole page)', () => {
    const offenders = vueFiles(join(__dirname, '../app')).filter((f) => /:global\(/.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('keeps --px-* to sprites and QR codes', () => {
    const offenders: string[] = [];
    for (const f of vueFiles(join(__dirname, '../app'))) {
      const n = (readFileSync(f, 'utf8').match(/var\(--px-/g) ?? []).length;
      const name = f.split(/[\\/]/).pop()!;
      if (n > (ALLOWED[name] ?? 0)) offenders.push(`${name}: ${n}`);
    }
    expect(offenders).toEqual([]);
  });
});
