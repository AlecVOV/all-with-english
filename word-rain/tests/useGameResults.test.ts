import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  rows: [] as any[],
  calls: [] as Array<{ query: string; variables: any; authMode?: string }>,
  failCreates: 0,
  signedIn: false,
  groups: ['teachers'] as string[],
  /** one-off answers to the next createGameResult calls (audit 2 tests) */
  createQueue: [] as Array<(req: any) => any>,
}));

vi.mock('aws-amplify/data', () => ({
  generateClient: () => ({
    graphql: vi.fn(async (req: { query: string; variables: any; authMode?: string }) => {
      api.calls.push(req);
      if (req.query.includes('createGameResult')) {
        const once = api.createQueue.shift();
        if (once) return once(req);
        if (api.failCreates > 0) {
          api.failCreates--;
          throw { errors: [{ message: 'Network error' }] };
        }
        api.rows.push(req.variables.input);
        return { data: { createGameResult: { id: req.variables.input.id } } };
      }
      if (req.query.includes('resultsByTeacher')) {
        // the teacher index: only that teacher's rows, two per page
        const mine = api.rows.filter((r) => r.teacher === req.variables.teacher);
        const start = req.variables.nextToken ? Number(req.variables.nextToken) : 0;
        const items = mine.slice(start, start + 2);
        return { data: { resultsByTeacher: { items, nextToken: start + 2 < mine.length ? String(start + 2) : null } } };
      }
      if (req.query.includes('listGameResults')) {
        const start = req.variables.nextToken ? Number(req.variables.nextToken) : 0;
        const items = api.rows.slice(start, start + 2);
        return { data: { listGameResults: { items, nextToken: start + 2 < api.rows.length ? String(start + 2) : null } } };
      }
      throw new Error('unexpected');
    }),
  }),
}));
vi.mock('aws-amplify/auth', () => ({
  fetchAuthSession: vi.fn(async () => ({
    tokens: api.signedIn ? { idToken: { payload: { sub: 't-1', 'cognito:groups': api.groups } } } : undefined,
  })),
  signIn: vi.fn(),
  confirmSignIn: vi.fn(),
  signOut: vi.fn(),
}));

const round = (over: Partial<Record<string, unknown>> = {}) => ({
  wordSetId: 'set-1',
  rule: 'practice',
  style: 'type',
  speed: 'medium',
  points: 8,
  cleared: 6,
  misses: 1,
  seconds: 70,
  completed: true,
  missedIds: ['w2'],
  ...over,
});
const profile = {
  v: 2 as const,
  name: '  Minh   Anh ',
  avatar: { kind: 'cat' as const, color: 'cyan' as const },
  classes: [
    { code: 'AAAAAA', classId: 'c-0', className: '6B', teacher: 'sub-other', joinedAt: '2026-11-01T00:00:00Z' },
    { code: 'K7B2QX', classId: 'c-1', className: '7A', teacher: 'sub-teacher', joinedAt: '2026-12-01T00:00:00Z' },
  ],
  activeClassId: 'c-1',
};

beforeEach(() => {
  vi.resetModules(); // the teacher session is module state
  api.rows = [];
  api.calls = [];
  api.failCreates = 0;
  api.signedIn = false;
  api.groups = ['teachers'];
});

async function load() {
  return import('../app/composables/useGameResults');
}

describe('saveRound', () => {
  it('writes exactly one row, as a guest, with the class owner as teacher', async () => {
    const { useGameResults } = await load();
    expect(await useGameResults().saveRound(round(), profile)).toBe('saved');
    expect(api.rows).toHaveLength(1);
    expect(api.rows[0]).toMatchObject({ studentName: 'Minh Anh', classId: 'c-1', teacher: 'sub-teacher', points: 8, missedWordIds: ['w2'] });
    expect(api.calls.filter((c) => c.query.includes('createGameResult')).every((c) => !c.authMode)).toBe(true);
  });

  it('retries a dropped request without saving twice', async () => {
    api.failCreates = 1;
    const { useGameResults } = await load();
    expect(await useGameResults().saveRound(round(), profile)).toBe('saved');
    expect(api.rows).toHaveLength(1);
  });

  it('reports a failure instead of throwing when it cannot save', async () => {
    api.failCreates = 99;
    const { useGameResults } = await load();
    await expect(useGameResults().saveRound(round(), profile)).resolves.toBe('failed');
    expect(api.rows).toHaveLength(0);
  });

  it('skips a round quit before anything happened', async () => {
    const { useGameResults } = await load();
    expect(await useGameResults().saveRound(round({ cleared: 0, misses: 0 }), profile)).toBe('skipped');
    expect(api.calls).toHaveLength(0);
  });

  it('skips when a teacher is signed in (only guests may write results)', async () => {
    api.signedIn = true;
    const { useGameResults } = await load();
    expect(await useGameResults().saveRound(round(), profile)).toBe('skipped');
    expect(api.rows).toHaveLength(0);
  });

  it('saves without a class: no teacher, a placeholder name', async () => {
    const { useGameResults } = await load();
    const { emptyProfile } = await import('../app/utils/profile');
    await useGameResults().saveRound(round(), emptyProfile());
    expect(api.rows[0]).toMatchObject({ classId: null, teacher: null, studentName: '(không tên)' });
  });
});

describe('listResults', () => {
  it('reads every page as the signed-in teacher, through the teacher index (audit C4)', async () => {
    api.signedIn = true;
    api.rows = [1, 2, 3, 4, 5].map((i) => ({ id: `r${i}`, teacher: 't-1' }));
    api.rows.push({ id: 'other', teacher: 't-2' });
    const { useGameResults } = await load();
    const rows = await useGameResults().listResults();
    expect(rows.map((r) => r.id)).toEqual(['r1', 'r2', 'r3', 'r4', 'r5']);
    expect(api.calls.every((c) => c.authMode === 'userPool')).toBe(true);
    expect(api.calls.every((c) => c.query.includes('resultsByTeacher') && c.variables.teacher === 't-1')).toBe(true);
  });

  it('only the last 90 days, asked of the server and checked again (TTL deletes late) (audit 1.3)', async () => {
    api.signedIn = true;
    const old = new Date(Date.now() - 100 * 86400_000).toISOString();
    const recent = new Date(Date.now() - 5 * 86400_000).toISOString();
    api.rows = [{ id: 'old', teacher: 't-1', createdAt: old }, { id: 'new', teacher: 't-1', createdAt: recent }];
    const { useGameResults } = await load();
    expect((await useGameResults().listResults()).map((r) => r.id)).toEqual(['new']);
    const since = api.calls[0]!.variables.filter.createdAt.ge;
    expect(Date.parse(since)).toBeGreaterThan(Date.now() - 91 * 86400_000);
  });

  it('an admin still reads the whole table (rounds without a class too)', async () => {
    api.signedIn = true;
    api.groups = ['admins'];
    api.rows = [{ id: 'a', teacher: 't-1' }, { id: 'b', teacher: null }, { id: 'c', teacher: 't-2' }];
    const { useGameResults } = await load();
    const rows = await useGameResults().listResults();
    expect(rows.map((r) => r.id)).toEqual(['a', 'b', 'c']);
    expect(api.calls.every((c) => c.query.includes('listGameResults'))).toBe(true);
  });
});

describe('student profile', () => {
  it('round-trips and survives junk in storage', async () => {
    const { loadProfile, saveProfile } = await load();
    const store = new Map<string, string>();
    const fake = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) } as Storage;
    saveProfile(profile, fake);
    expect(loadProfile(fake)).toEqual(profile);
    store.set('wordrain:student', '{oops');
    expect(loadProfile(fake).name).toBe('');
    store.set('wordrain:student', '{"name": 5, "code": "K7B2QX"}');
    expect(loadProfile(fake)).toMatchObject({ name: '', classes: [], activeClassId: null });
  });

  it('a version 1 profile on a student’s phone becomes version 2 with its class active', async () => {
    const { loadProfile } = await load();
    const old = JSON.stringify({ name: 'Lan', code: 'K7B2QX', classId: 'c-1', className: '7A', teacher: 'sub-t' });
    const fake = { getItem: () => old, setItem: () => {} } as unknown as Storage;
    expect(loadProfile(fake)).toEqual({
      v: 2,
      name: 'Lan',
      avatar: { kind: 'cat', color: 'cyan' },
      classes: [{ code: 'K7B2QX', classId: 'c-1', className: '7A', teacher: 'sub-t', joinedAt: '' }],
      activeClassId: 'c-1',
    });
  });

  it('saves a round for the active class only', async () => {
    const { resultInput } = await load();
    const row = resultInput(round() as never, profile, 'id-1');
    expect(row).toMatchObject({ classId: 'c-1', teacher: 'sub-teacher', studentName: 'Minh Anh' });
    expect(resultInput(round() as never, { ...profile, activeClassId: null }, 'id-2')).toMatchObject({ classId: null, teacher: null });
  });

  it('a result expires 90 days later and stays within what the server accepts (audit 1.3, 1.5)', async () => {
    const { resultInput, RESULT_DAYS } = await load();
    const now = Date.UTC(2026, 11, 14);
    const many = Array.from({ length: 500 }, (_, i) => `w${i % 300}`);
    const row = resultInput({ ...(round() as object), missedIds: many, seconds: 999999.4 } as never, profile, 'id-3', now);
    expect(row.expiresAt).toBe(now / 1000 + RESULT_DAYS * 86400);
    expect(RESULT_DAYS).toBe(90);
    expect(row.missedWordIds).toHaveLength(200);
    expect(new Set(row.missedWordIds).size).toBe(200);
    expect(row.seconds).toBe(86400);
  });
});

describe('saveRound and a device clock that is off (audit 2)', () => {
  it('refused for the clock: sends once more with the server time, same id; a second refusal is shown, never silent', async () => {
    vi.resetModules();
    api.signedIn = false;
    api.rows = [];
    api.calls = [];
    const { CLOCK_SKEW_TEXT } = await import('../app/utils/apiGuard');
    const clock = await import('../app/utils/serverClock');
    const { useGameResults } = await import('../app/composables/useGameResults');
    // the server is 5 hours ahead: the first try is refused and carries its time (the plugin notes it)
    api.createQueue.push(async () => {
      clock.noteServerTime(Date.now() + 5 * 3_600_000, true);
      throw { errors: [{ message: CLOCK_SKEW_TEXT, errorType: 'ClockSkew' }] };
    });
    expect(await useGameResults().saveRound(round() as never, profile)).toBe('saved');
    expect(api.rows).toHaveLength(1);
    const sent = api.calls.filter((c) => c.query.includes('createGameResult'));
    expect(sent).toHaveLength(2);
    expect(sent[1]!.variables.input.id).toBe(sent[0]!.variables.input.id);
    expect(sent[1]!.variables.input.expiresAt - sent[0]!.variables.input.expiresAt).toBeGreaterThanOrEqual(5 * 3600 - 1);

    const refuse = async () => {
      throw { errors: [{ message: CLOCK_SKEW_TEXT, errorType: 'ClockSkew' }] };
    };
    api.createQueue.push(refuse, refuse);
    expect(await useGameResults().saveRound(round() as never, profile)).toBe('clock');
  });

  it('an older app is told so on the result screen', async () => {
    vi.resetModules();
    api.signedIn = false;
    const { APP_OUTDATED_TEXT } = await import('../app/utils/apiGuard');
    const { useGameResults } = await import('../app/composables/useGameResults');
    api.createQueue.push(async () => {
      throw { errors: [{ message: APP_OUTDATED_TEXT, errorType: 'AppOutdated' }] };
    });
    expect(await useGameResults().saveRound(round() as never, profile)).toBe('outdated');
  });
});
