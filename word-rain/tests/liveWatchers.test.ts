import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Audit (polling after the end): a battle screen or a word-chain review left
 * open used to poll AppSync every 8 s for as long as it stayed open. "ended"
 * is final, so the watchers stop there.
 */
const api = vi.hoisted(() => ({
  battle: null as any,
  players: [] as any[],
  match: null as any,
  calls: [] as string[],
  unsubscribed: 0,
  /** answers to updateChainMatch, in order (audit 2 tests) */
  turnAnswers: [] as Array<(req: any) => any>,
  turnInputs: [] as any[],
}));

vi.mock('aws-amplify/data', () => ({
  generateClient: () => ({
    graphql: vi.fn((req: { query: string; variables: any }) => {
      const q = req.query;
      if (q.trimStart().startsWith('subscription')) {
        return { subscribe: () => ({ unsubscribe: () => void (api.unsubscribed += 1) }) };
      }
      if (q.includes('getBattle')) {
        api.calls.push('getBattle');
        return Promise.resolve({ data: { getBattle: api.battle } });
      }
      // the players of a battle: a filtered list call today, the battleId index once the backend PR is in
      for (const op of ['listBattlePlayers', 'playersByBattle']) {
        if (q.includes(op)) {
          api.calls.push('listBattlePlayers');
          return Promise.resolve({ data: { [op]: { items: api.players, nextToken: null } } });
        }
      }
      if (q.includes('updateChainMatch')) {
        api.turnInputs.push(req.variables.input);
        const next = api.turnAnswers.shift();
        return next ? Promise.resolve().then(() => next(req)) : Promise.reject(new Error('unexpected turn'));
      }
      if (q.includes('getChainMatch')) {
        api.calls.push('getChainMatch');
        return Promise.resolve({ data: { getChainMatch: api.match } });
      }
      return Promise.reject(new Error('unexpected query'));
    }),
  }),
}));
vi.mock('aws-amplify/auth', () => ({
  fetchAuthSession: vi.fn(async () => ({ tokens: undefined })),
  signIn: vi.fn(),
  confirmSignIn: vi.fn(),
  signOut: vi.fn(),
}));

import { CONNECTED_POLL_MS, FALLBACK_POLL_MS, revealReadDelay, SAFETY_POLL_MS, safetyPollMs, SETTLE_MS, useBattle } from '../app/composables/useBattle';
import { setLiveState } from '../app/utils/liveConnection';
import { clockOffset, noteServerTime, resetServerClock } from '../app/utils/serverClock';
import { CLOCK_SKEW_TEXT } from '../app/utils/apiGuard';
import { useChainMatch } from '../app/composables/useChainMatch';

const battle = (status: string, updatedAt: string) => ({
  id: 'b1', code: 'ABCDEF', wordSetId: 'w', title: 't', status, questionIndex: 0, questionCount: 3, seconds: 20, questions: '[]', updatedAt,
});
const player = (id: string, hits: number) => ({ id, battleId: 'b1', name: id, score: hits * 100, hits, answeredIndex: 0, updatedAt: `2026-12-14T00:00:0${hits}Z` });
const count = (name: string) => api.calls.filter((c) => c === name).length;
/** let the mocked promises and the dataAuth() lookups settle */
const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

beforeEach(() => {
  vi.useFakeTimers();
  api.calls = [];
  api.unsubscribed = 0;
  api.players = [];
});
afterEach(() => vi.useRealTimers());

describe('watchBattle', () => {
  it('stops polling and unsubscribes once the battle has ended', async () => {
    api.battle = battle('question', '2026-12-14T00:00:01Z');
    const seen: string[] = [];
    useBattle().watchBattle('b1', (b) => seen.push(b.status));
    await flush();
    await vi.advanceTimersByTimeAsync(8000);
    expect(count('getBattle')).toBe(2);

    api.battle = battle('ended', '2026-12-14T00:00:09Z');
    await vi.advanceTimersByTimeAsync(8000);
    expect(seen.at(-1)).toBe('ended');
    const after = count('getBattle');
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(count('getBattle')).toBe(after);
    expect(api.unsubscribed).toBe(1);
  });

  it('keeps polling while the battle runs', async () => {
    api.battle = battle('question', '2026-12-14T00:00:01Z');
    const stop = useBattle().watchBattle('b1', () => {});
    await flush();
    await vi.advanceTimersByTimeAsync(80_000);
    expect(count('getBattle')).toBe(11);
    stop();
  });
});

describe('watchPlayers().settle', () => {
  it('reads the players once more after the end, then stops for good', async () => {
    api.players = [player('p1', 1)];
    let latest: any[] = [];
    const stop = useBattle().watchPlayers('b1', (list) => (latest = list));
    await flush();
    await vi.advanceTimersByTimeAsync(8000);
    expect(count('listBattlePlayers')).toBe(2);

    stop.settle();
    expect(api.unsubscribed).toBe(2); // onCreate + onUpdate
    // an answer that arrived at the last second
    api.players = [player('p1', 1), player('p2', 2)];
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
    expect(count('listBattlePlayers')).toBe(3);
    expect(latest.map((p) => p.id).sort()).toEqual(['p1', 'p2']);

    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(count('listBattlePlayers')).toBe(3);
  });

  it('stop() after settle() cancels the last read', async () => {
    const stop = useBattle().watchPlayers('b1', () => {});
    await flush();
    stop.settle();
    stop();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(count('listBattlePlayers')).toBe(1);
  });
});

describe('watchMatch', () => {
  const match = (status: string, turnNo: number) => ({ id: 'm1', code: 'ABCDEF', status, turnNo, chain: '[]' });

  it('stops polling and unsubscribes once the match has ended', async () => {
    api.match = match('playing', 3);
    const seen: string[] = [];
    useChainMatch().watchMatch('m1', (r) => seen.push(r.status));
    await flush();
    await vi.advanceTimersByTimeAsync(8000);
    expect(count('getChainMatch')).toBe(2);

    api.match = match('ended', 4);
    await vi.advanceTimersByTimeAsync(8000);
    expect(seen.at(-1)).toBe('ended');
    const after = count('getChainMatch');
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(count('getChainMatch')).toBe(after);
    expect(api.unsubscribed).toBe(1);
  });
});

describe('battle cost (audit 2): a slow safety net while realtime is up', () => {
  afterEach(() => setLiveState('Disconnected'));

  it('8 s until realtime is known to be up, 30 s while it is, 2.5 s once a subscription failed', () => {
    expect(safetyPollMs(false, false)).toBe(SAFETY_POLL_MS);
    expect(safetyPollMs(false, true)).toBe(CONNECTED_POLL_MS);
    expect(CONNECTED_POLL_MS).toBe(30_000);
    expect(safetyPollMs(true, true)).toBe(FALLBACK_POLL_MS);
  });

  it('watchBattle follows the connection state', async () => {
    api.battle = battle('question', '2026-12-14T00:00:01Z');
    const stop = useBattle().watchBattle('b1', () => {});
    await flush();
    setLiveState('Connected');
    const before = count('getBattle');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(count('getBattle') - before).toBe(2);
    setLiveState('ConnectionDisrupted');
    const mid = count('getBattle');
    await vi.advanceTimersByTimeAsync(16_000);
    expect(count('getBattle') - mid).toBe(2);
    stop();
  });

  it('phones read the players 0.6–2 s after the reveal, spread out', () => {
    expect(revealReadDelay(() => 0)).toBe(600);
    expect(revealReadDelay(() => 0.999)).toBeLessThan(2000);
  });
});

describe('word chain turns and a device clock that is off (audit 2)', () => {
  afterEach(() => resetServerClock());

  it('a turn refused for the clock is sent once more, the deadline still "so many seconds from now" by the server', async () => {
    const row = { id: 'm1', turnNo: 4, updatedAt: '2026-12-14T00:00:00Z' };
    api.turnInputs = [];
    api.turnAnswers = [
      () => {
        noteServerTime(Date.now() + 3 * 3_600_000, true); // what the plugin does with errorInfo.serverNow
        throw { errors: [{ message: CLOCK_SKEW_TEXT, errorType: 'ClockSkew' }] };
      },
      () => ({ data: { updateChainMatch: { ...row, updatedAt: new Date(Date.now() + 3 * 3_600_000).toISOString() } } }),
    ];
    const deadline = new Date(Date.now() + 15_000).toISOString();
    const written = await useChainMatch().writeTurn('m1', 3, { turnNo: 4, deadline });
    expect(written?.id).toBe('m1');
    expect(api.turnInputs).toHaveLength(2);
    const ahead = Date.parse(api.turnInputs[1].deadline) - Date.parse(api.turnInputs[0].deadline);
    expect(Math.abs(ahead - 3 * 3_600_000)).toBeLessThan(50);
    expect(Math.abs(clockOffset() - 3 * 3_600_000)).toBeLessThan(50);
  });
});
