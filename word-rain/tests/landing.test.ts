import { describe, expect, it } from 'vitest';
import { absoluteUrl, landingHeadTags, LANDING_META, withLandingHead } from '../app/utils/landing';

const SITE = 'https://main.d2eu1mn2ux8xtn.amplifyapp.com/';

describe('landing share tags', () => {
  it('has every tag Zalo/Facebook read, with absolute URLs', () => {
    const tags = landingHeadTags(SITE);
    for (const t of ['<title>', 'name="description"', 'og:title', 'og:description', 'og:image"', 'og:url', 'og:image:width" content="1200"', 'og:image:height" content="630"'])
      expect(tags).toContain(t);
    expect(tags).toContain('content="https://main.d2eu1mn2ux8xtn.amplifyapp.com/gioi-thieu"');
    expect(tags).toContain('content="https://main.d2eu1mn2ux8xtn.amplifyapp.com/landing/og.png"');
  });

  it('replaces the app’s generic title and description instead of adding a second one', () => {
    const head = '<meta charset="utf-8">\n<title>Word Rain</title>\n<meta name="description" content="Game từ vựng">';
    const out = withLandingHead(head, SITE);
    expect(out.match(/<title>/g)).toHaveLength(1);
    expect(out.match(/name="description"/g)).toHaveLength(1);
    expect(out).toContain(LANDING_META.title);
  });

  it('escapes quotes', () => {
    expect(landingHeadTags('https://x"y')).not.toContain('x"y');
  });

  it('joins URLs with exactly one slash', () => {
    expect(absoluteUrl('https://a.vn/', '/b')).toBe('https://a.vn/b');
    expect(absoluteUrl('https://a.vn', 'b')).toBe('https://a.vn/b');
  });
});
