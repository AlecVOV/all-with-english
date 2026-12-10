import { describe, expect, it } from 'vitest';
import { makeQr, playLink } from '../app/utils/qr';

/** Dark modules as a set of "x,y" from the generated path. */
function darkCells(path: string): Set<string> {
  return new Set([...path.matchAll(/M(\d+) (\d+)h1v1h-1z/g)].map((m) => `${m[1]},${m[2]}`));
}

describe('playLink', () => {
  it('joins origin and lesson id', () => {
    expect(playLink('https://main.d2eu1mn2ux8xtn.amplifyapp.com', 'abc-123')).toBe(
      'https://main.d2eu1mn2ux8xtn.amplifyapp.com/play/abc-123',
    );
    expect(playLink('http://localhost:3000/', 'a b')).toBe('http://localhost:3000/play/a%20b');
  });
});

describe('makeQr', () => {
  it('encodes a real-length share link into a valid QR grid', async () => {
    const link = playLink('https://main.d2eu1mn2ux8xtn.amplifyapp.com', '0f8fad5b-d9cb-469f-a165-70867728950e');
    const { size, path } = await makeQr(link);
    // QR sizes are 17 + 4 × version
    expect((size - 17) % 4).toBe(0);
    expect(size).toBeGreaterThanOrEqual(21);
    expect(size).toBeLessThanOrEqual(57); // small enough to scan from a projector

    // the three 7×7 finder squares: dark outer ring, light ring, dark 3×3 centre
    const dark = darkCells(path);
    for (const [ox, oy] of [
      [0, 0],
      [size - 7, 0],
      [0, size - 7],
    ]) {
      for (let i = 0; i < 7; i++) {
        expect(dark.has(`${ox + i},${oy}`)).toBe(true);
        expect(dark.has(`${ox + i},${oy + 6}`)).toBe(true);
      }
      expect(dark.has(`${ox + 1},${oy + 1}`)).toBe(false);
      expect(dark.has(`${ox + 3},${oy + 3}`)).toBe(true);
    }
  });

  it('is deterministic for the same text', async () => {
    const a = await makeQr('https://example.com/play/1');
    const b = await makeQr('https://example.com/play/1');
    expect(a).toEqual(b);
  });
});
