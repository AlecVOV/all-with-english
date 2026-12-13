import { describe, expect, it } from 'vitest';
import { makeBackup, type KeyStore } from '../app/utils/backup';
import {
  fromBase64Url,
  hasMovePackage,
  isOldHost,
  MAX_FRAGMENT,
  MOVE_KEY,
  moveSummary,
  moveUrl,
  packForMove,
  startMoveImport,
  toBase64Url,
  unpackMove,
} from '../app/utils/moveHouse';

function memoryStore(init: Record<string, string> = {}): KeyStore & { dump: () => Record<string, string> } {
  const m = new Map(Object.entries(init));
  return {
    get length() {
      return m.size;
    },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
    dump: () => Object.fromEntries(m),
  };
}

const OLD = {
  'wordrain:student': JSON.stringify({ v: 2, name: 'Lan', classes: [{ classId: 'c1', className: '9A1', code: 'ABCDEF' }], activeClassId: 'c1' }),
  'wordrain:streak': '{"days":12}',
  'wordrain:theme': '"tet"',
  'wordrain:history': JSON.stringify([{ title: 'Unit 1 – Gia đình', points: 120 }]),
  // caches stay behind
  'wordrain:offline:list': '[]',
  'wordrain:dict': '{}',
};

async function packed(store = memoryStore(OLD)) {
  const r = await packForMove(makeBackup(store, new Date('2026-12-13T08:00:00Z')));
  if (!r.ok) throw new Error(r.reason);
  return r.fragment;
}

describe('which address', () => {
  it('knows the old one by hostname only', () => {
    expect(isOldHost('main.d2eu1mn2ux8xtn.amplifyapp.com')).toBe(true);
    expect(isOldHost('MAIN.d2eu1mn2ux8xtn.amplifyapp.com')).toBe(true);
    expect(isOldHost('word-rain.chilonthon.com')).toBe(false);
    expect(isOldHost('localhost')).toBe(false);
  });
});

describe('pack → unpack', () => {
  it('carries every backed-up entry, accents included, and nothing else', async () => {
    const fragment = await packed();
    expect(fragment.startsWith(`#${MOVE_KEY}=1.`)).toBe(true);
    expect(fragment).toMatch(/^#[\w=.-]+$/);
    expect(moveUrl(fragment)).toBe(`https://word-rain.chilonthon.com/${fragment}`);
    const r = await unpackMove(fragment);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.backup.data).toEqual({
      'wordrain:student': OLD['wordrain:student'],
      'wordrain:streak': OLD['wordrain:streak'],
      'wordrain:theme': OLD['wordrain:theme'],
      'wordrain:history': OLD['wordrain:history'],
    });
    expect(moveSummary(r.backup)).toEqual({ name: 'Lan', classes: ['9A1'], entries: 4, exportedAt: '2026-12-13T08:00:00.000Z' });
  });

  it('base64url round-trips any bytes', () => {
    const bytes = new Uint8Array(70_000).map((_, i) => (i * 7) % 256);
    expect(fromBase64Url(toBase64Url(bytes))).toEqual(bytes);
    expect(fromBase64Url('a+b/')).toBeNull();
  });

  it('too much data for a link → the backup file instead', async () => {
    const big: Record<string, string> = {};
    // random text does not compress
    const noise = () => toBase64Url(crypto.getRandomValues(new Uint8Array(1500)));
    for (let i = 0; i < 100; i++) big[`wordrain:srs:${i}`] = noise();
    const r = await packForMove(makeBackup(memoryStore(big)));
    expect(r).toEqual({ ok: false, reason: 'too-big' });
  });
});

describe('bad packages are refused', () => {
  it('cut, edited or not ours', async () => {
    const fragment = await packed();
    expect(hasMovePackage('#top')).toBe(false);
    for (const bad of [fragment.slice(0, fragment.length - 20), fragment.replace(/\.(.{8})/, '.AAAAAAAA'), `#${MOVE_KEY}=1.!!!`, `#${MOVE_KEY}=1.`, `#${MOVE_KEY}=x.abc`, `#${MOVE_KEY}=abc`]) {
      const r = await unpackMove(bad);
      expect(r.ok, bad.slice(0, 30)).toBe(false);
    }
  });

  it('a newer package asks to update the app; an unknown older one is refused', async () => {
    const fragment = await packed();
    const r = await unpackMove(fragment.replace(`${MOVE_KEY}=1.`, `${MOVE_KEY}=2.`));
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/mới hơn/) });
    const old = await unpackMove(fragment.replace(`${MOVE_KEY}=1.`, `${MOVE_KEY}=0.`));
    expect(old.ok).toBe(false);
  });

  it('the backup inside must pass the backup checks (format, version, our keys only)', async () => {
    const gz = async (text: string) => {
      const s = new Blob([new TextEncoder().encode(text)]).stream().pipeThrough(new CompressionStream('gzip'));
      return `#${MOVE_KEY}=1.${toBase64Url(new Uint8Array(await new Response(s).arrayBuffer()))}`;
    };
    const foreign = await unpackMove(await gz(JSON.stringify({ format: 'word-rain-backup', version: 1, data: { 'amplify-token': 'x' } })));
    expect(foreign.ok).toBe(false);
    const newer = await unpackMove(await gz(JSON.stringify({ format: 'word-rain-backup', version: 99, data: {} })));
    expect(newer).toMatchObject({ ok: false, error: expect.stringMatching(/mới hơn/) });
    const notJson = await unpackMove(await gz('hello'));
    expect(notJson.ok).toBe(false);
  });

  it('refuses a small link that unpacks to too much (no zip bomb)', async () => {
    const huge = '{"format":"word-rain-backup","version":1,"data":{"wordrain:x":"' + 'a'.repeat(3_000_000) + '"}}';
    const s = new Blob([new TextEncoder().encode(huge)]).stream().pipeThrough(new CompressionStream('gzip'));
    const frag = `#${MOVE_KEY}=1.${toBase64Url(new Uint8Array(await new Response(s).arrayBuffer()))}`;
    expect(frag.length).toBeLessThan(MAX_FRAGMENT);
    expect(await unpackMove(frag)).toMatchObject({ ok: false, error: expect.stringMatching(/quá lớn/) });
  });
});

describe('the new address writes only after the student confirms', () => {
  it('nothing is written while previewing; confirm writes the backup', async () => {
    const fragment = await packed();
    const target = memoryStore({ 'wordrain:theme': '"arcade"', 'wordrain:role': '"student"', 'wordrain:streak': '{"days":1}' });
    const before = target.dump();
    const job = startMoveImport(target, fragment);
    const r = await job.preview;
    expect(r.ok).toBe(true);
    // settings the app writes on its own are not counted, learning data is
    expect(job.existing()).toBe(1);
    expect(target.dump()).toEqual(before);
    expect(job.confirm()).toBe(true);
    expect(target.getItem('wordrain:theme')).toBe('"tet"');
    expect(target.getItem('wordrain:student')).toBe(OLD['wordrain:student']);
    // a second confirm does nothing
    expect(job.confirm()).toBe(false);
  });

  it('a confirm before the preview finished, or after a refused package, writes nothing', async () => {
    const target = memoryStore({ 'wordrain:theme': '"arcade"' });
    const early = startMoveImport(target, await packed());
    expect(early.confirm()).toBe(false);
    await early.preview;
    const bad = startMoveImport(target, `#${MOVE_KEY}=1.AAAA`);
    expect((await bad.preview).ok).toBe(false);
    expect(bad.confirm()).toBe(false);
    expect(target.dump()).toEqual({ 'wordrain:theme': '"arcade"' });
  });
});
