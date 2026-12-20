/**
 * The account sync's timing and its two-device result, with an in-memory
 * account (no AWS): useAccountProfile and the session are mocked.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';

const net = vi.hoisted(() => ({
  row: null as { raw: unknown; updatedAt: string | null } | null,
  loads: 0,
  saves: [] as unknown[],
  members: 0,
  fail: 0,
}));
const session = vi.hoisted(() => ({ value: null as { sub: string; email: string; groups: string[] } | null }));

vi.mock('aws-amplify/data', () => ({ generateClient: () => ({}) }));
vi.mock('aws-amplify/auth', () => ({ fetchAuthSession: vi.fn(async () => ({})), signIn: vi.fn(), signOut: vi.fn(), confirmSignIn: vi.fn() }));
vi.mock('../app/composables/useTeacher', () => ({
  ensureSession: async () => {},
  useTeacher: () => ({ session: { get value() { return session.value; } }, signedIn: ref(true) }),
}));
vi.mock('../app/composables/useAccountProfile', () => ({
  useAccountProfile: () => ({
    loadRow: async () => {
      net.loads = net.loads + 1;
      if (net.fail > 0) {
        net.fail = net.fail - 1;
        throw new Error('Network error');
      }
      return net.row ? JSON.parse(JSON.stringify(net.row)) : null;
    },
    saveRow: async (doc: unknown) => {
      net.saves.push(doc);
      net.row = { raw: JSON.parse(JSON.stringify(doc)), updatedAt: new Date().toISOString() };
      return net.row.updatedAt;
    },
    saveMembers: async () => {
      net.members = net.members + 1;
    },
  }),
}));

function keyStore(seed: Record<string, string> = {}) {
  const data = new Map(Object.entries(seed));
  return {
    data,
    get length() {
      return data.size;
    },
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
  };
}

type Sync = typeof import('../app/composables/useProgressSync');
let sync: Sync;

beforeEach(async () => {
  vi.resetModules();
  net.row = null;
  net.loads = 0;
  net.saves = [];
  net.members = 0;
  net.fail = 0;
  session.value = { sub: 'u1', email: 'hs@x.vn', groups: [] };
  (globalThis as { localStorage?: unknown }).localStorage = keyStore();
  sync = await import('../app/composables/useProgressSync');
  // the composables are loaded without a window (no watchers); the sync's own timers need one
  (globalThis as { window?: unknown }).window = globalThis;
});
afterEach(() => {
  sync.resetProgressSync();
  vi.useRealTimers();
  delete (globalThis as { window?: unknown }).window;
});

const device = (seed: Record<string, unknown>) =>
  keyStore(Object.fromEntries(Object.entries(seed).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)])));
const use = (s: ReturnType<typeof keyStore>) => ((globalThis as { localStorage?: unknown }).localStorage = s);
const json = (s: ReturnType<typeof keyStore>, k: string) => JSON.parse(s.getItem(k)!);

describe('useProgressSync', () => {
  it('two devices with different streaks and badges end up with the same merged progress', async () => {
    const a = device({ 'wordrain:streak': { last: '2026-12-16', count: 2, best: 2 }, 'wordrain:badges': ['first'], 'wordrain:stats': { wordsCleared: 40 } });
    const b = device({ 'wordrain:streak': { last: '2026-12-15', count: 6, best: 6 }, 'wordrain:badges': ['boss'], 'wordrain:stats': { wordsCleared: 90 } });
    use(a);
    expect(await sync.syncNow()).toBe(true);
    use(b);
    expect(await sync.syncNow()).toBe(true);
    use(a);
    expect(await sync.syncNow()).toBe(true);
    for (const s of [a, b]) {
      // (2026-12-20) the runs [15/12, 16/12] and [10/12, 15/12] overlap: one streak of 7 days (was 2, the bug)
      expect(json(s, 'wordrain:streak')).toEqual({ last: '2026-12-16', count: 7, best: 7 });
      expect(new Set(json(s, 'wordrain:badges'))).toEqual(new Set(['first', 'boss']));
      expect(json(s, 'wordrain:stats')).toEqual({ wordsCleared: 90 });
    }
    // the third sync found nothing new on the account: read, no write
    expect(net.loads).toBe(3);
    expect(net.saves).toHaveLength(2);
    expect(sync.useProgressSync().syncedAt.value).not.toBeNull();
  });

  it('reads a round-8 profile on the account and keeps its classes', async () => {
    net.row = { raw: { v: 2, name: 'Lan', avatar: { kind: 'cat', color: 'red' }, classes: [{ code: 'ABC234', classId: 'c1', className: '9A', teacher: 't', joinedAt: '2026-12-01' }], activeClassId: 'c1' }, updatedAt: null };
    const a = device({ 'wordrain:badges': ['first'] });
    use(a);
    await sync.syncNow();
    expect(json(a, 'wordrain:student').classes[0].classId).toBe('c1');
    const doc = net.saves[0] as { v: number; data: Record<string, string>; classes: unknown[] };
    expect(doc.v).toBe(3);
    expect(Object.keys(doc.data).sort()).toEqual(['wordrain:badges', 'wordrain:student']);
    expect(doc.classes).toHaveLength(1); // the copy an older app reads
  });

  it('pushes at most once every 2 minutes, however many rounds end', async () => {
    vi.useFakeTimers();
    use(device({ 'wordrain:badges': ['first'] }));
    await sync.syncNow();
    expect(net.loads).toBe(1);
    for (let i = 0; i < 10; i++) {
      sync.markProgressChanged();
      await vi.advanceTimersByTimeAsync(5_000);
    }
    expect(net.loads).toBe(1); // 50 s later: still waiting
    await vi.advanceTimersByTimeAsync(sync.SYNC_GAP_MS);
    expect(net.loads).toBe(2);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(net.loads).toBe(2); // nothing changed since
  });

  it('a network error is retried later with growing waits, never in a tight loop', async () => {
    vi.useFakeTimers();
    use(device({ 'wordrain:badges': ['first'] }));
    net.fail = 3;
    expect(await sync.syncNow()).toBe(false);
    expect(sync.useProgressSync().status.value).toBe('error');
    await vi.advanceTimersByTimeAsync(29_000);
    expect(net.loads).toBe(1);
    await vi.advanceTimersByTimeAsync(1_000); // 30 s
    expect(net.loads).toBe(2);
    await vi.advanceTimersByTimeAsync(59_000);
    expect(net.loads).toBe(2);
    await vi.advanceTimersByTimeAsync(1_000); // + 60 s
    expect(net.loads).toBe(3);
    await vi.advanceTimersByTimeAsync(120_000); // + 120 s: works
    expect(net.loads).toBe(4);
    expect(sync.useProgressSync().status.value).toBe('idle');
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    expect(net.loads).toBe(4);
  });

  it('does not upload more than 100 KB, and says so', async () => {
    use(device({ 'wordrain:srs:l1': { x: { box: 1, due: '2026-12-01', pad: 'y'.repeat(120_000) } } }));
    expect(await sync.syncNow()).toBe(false);
    expect(net.saves).toHaveLength(0);
    expect(sync.useProgressSync().error.value).toMatch(/100 KB/);
  });

  it('leaves alone an account written by a newer app', async () => {
    net.row = { raw: { v: 9, data: {} }, updatedAt: null };
    use(device({ 'wordrain:badges': ['first'] }));
    expect(await sync.syncNow()).toBe(false);
    expect(net.saves).toHaveLength(0);
    expect(sync.useProgressSync().error.value).toMatch(/bản app mới hơn/);
  });

  it('signed out: nothing is read or sent', async () => {
    session.value = null;
    use(device({ 'wordrain:badges': ['first'] }));
    sync.markProgressChanged();
    expect(await sync.syncNow()).toBe(false);
    expect(net.loads + net.saves.length).toBe(0);
    expect(sync.useProgressSync().status.value).toBe('off');
  });
});
