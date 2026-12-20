import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * 2026-12-20: online word chain fell behind between two phones in long
 * matches. watchMatch had only the subscription and an 8 s safety read; a
 * WebSocket that died quietly (screen off, network change) reported no
 * error, so moves came only every 8 s (60 s once reads failed).
 */
const api = vi.hoisted(() => ({
  match: null as any,
  reads: [] as number[],
  failReads: false,
  subscribed: 0,
  unsubscribed: 0,
  /** the latest subscription's push, to play the realtime side */
  push: null as null | ((row: any) => void),
  turnAnswers: [] as Array<(req: any) => any>,
}));

vi.mock('aws-amplify/data', () => ({
  generateClient: () => ({
    graphql: vi.fn((req: { query: string; variables: any }) => {
      const q = req.query;
      if (q.trimStart().startsWith('subscription')) {
        return {
          // a subscription that stays quiet: no data, no error
          subscribe: (o: { next: (v: any) => void }) => {
            api.subscribed += 1;
            api.push = (row) => o.next({ data: { onUpdateChainMatch: row } });
            return { unsubscribe: () => void (api.unsubscribed += 1) };
          },
        };
      }
      if (q.includes('getChainMatch')) {
        api.reads.push(Date.now());
        if (api.failReads) return Promise.reject(new Error('offline'));
        return Promise.resolve({ data: { getChainMatch: api.match && { ...api.match } } });
      }
      if (q.includes('updateChainMatch')) {
        const next = api.turnAnswers.shift();
        return next ? Promise.resolve().then(() => next(req)) : Promise.reject(new Error('unexpected turn'));
      }
      return Promise.reject(new Error('unexpected query'));
    }),
  }),
}));
vi.mock('aws-amplify/auth', () => ({ fetchAuthSession: vi.fn(async () => ({ tokens: undefined })), signIn: vi.fn(), confirmSignIn: vi.fn(), signOut: vi.fn() }));

import {
  CHAIN_DEADLINE_READ_MS,
  CHAIN_FALLBACK_POLL_MS,
  CHAIN_IDLE_POLL_MS,
  CHAIN_MAX_POLL_MS,
  CHAIN_WAIT_POLL_MS,
  chainPollMs,
  useChainMatch,
  waitingForOpponent,
  type ChainVia,
} from '../app/composables/useChainMatch';
import { setLiveState } from '../app/utils/liveConnection';
import { resetServerClock } from '../app/utils/serverClock';

const T0 = Date.parse('2026-12-20T08:00:00Z');
/** a playing match whose turn is `turn`, deadline `secondsLeft` from now */
const match = (turnNo: number, turn: 'A' | 'B', secondsLeft = 30, status = 'playing') => ({
  id: 'm1',
  code: 'ABCDEF',
  status,
  turn,
  turnNo,
  chain: '[]',
  heartsA: 3,
  heartsB: 3,
  scoreA: 0,
  scoreB: 0,
  seconds: 30,
  deadline: new Date(Date.now() + secondsLeft * 1000).toISOString(),
  updatedAt: new Date(Date.now()).toISOString(),
});
const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};
const readsSince = (t: number) => api.reads.filter((x) => x >= t).length;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
  resetServerClock();
  api.reads = [];
  api.failReads = false;
  api.subscribed = 0;
  api.unsubscribed = 0;
  api.push = null;
  api.turnAnswers = [];
});
afterEach(() => {
  setLiveState('Disconnected');
  vi.useRealTimers();
});

describe('the rhythm follows the match', () => {
  it('waiting for the other player: 2 s; my turn or the lobby: 8 s; realtime down or failed: 2.5 s', () => {
    expect(waitingForOpponent({ status: 'playing', turn: 'B', winner: null }, 'A')).toBe(true);
    expect(waitingForOpponent({ status: 'playing', turn: 'A', winner: null }, 'A')).toBe(false);
    expect(waitingForOpponent({ status: 'waiting', turn: 'A', winner: null }, 'B')).toBe(false);
    expect(waitingForOpponent({ status: 'playing', turn: 'B', winner: 'A' }, 'A')).toBe(false);
    expect(waitingForOpponent({ status: 'playing', turn: 'B', winner: null }, undefined)).toBe(false);
    expect(chainPollMs({ waiting: true, subscriptionFailed: false, dropped: false })).toBe(CHAIN_WAIT_POLL_MS);
    expect(chainPollMs({ waiting: false, subscriptionFailed: false, dropped: false })).toBe(CHAIN_IDLE_POLL_MS);
    expect(chainPollMs({ waiting: false, subscriptionFailed: false, dropped: true })).toBe(CHAIN_FALLBACK_POLL_MS);
    expect(chainPollMs({ waiting: false, subscriptionFailed: true, dropped: false })).toBe(CHAIN_FALLBACK_POLL_MS);
  });

  it('a quiet subscription (no error): the other player’s move still arrives within ~3 s while waiting for it', async () => {
    api.match = match(4, 'B'); // B's turn, I am A
    const seen: Array<{ turnNo: number; via: ChainVia; at: number }> = [];
    const stop = useChainMatch().watchMatch('m1', (r, via) => seen.push({ turnNo: r.turnNo, via, at: Date.now() }), { me: 'A' });
    await flush();
    expect(seen.map((s) => s.turnNo)).toEqual([4]);

    // B plays just after a read (the worst moment: 8.1 s, right after the reads at 8 s); the WebSocket says nothing
    await vi.advanceTimersByTimeAsync(8_100);
    const movedAt = Date.now();
    api.match = match(5, 'A');
    await vi.advanceTimersByTimeAsync(3_000);
    const got = seen.find((s) => s.turnNo === 5);
    expect(got?.via).toBe('poll');
    expect(got!.at - movedAt).toBeLessThanOrEqual(3_000);
    stop();
  });

  it('my own turn: only the slow safety read', async () => {
    api.match = match(5, 'A', 30);
    const stop = useChainMatch().watchMatch('m1', () => {}, { me: 'A' });
    await flush();
    const t = Date.now();
    await vi.advanceTimersByTimeAsync(24_000);
    expect(readsSince(t + 1)).toBe(3); // 8, 16, 24 s
    stop();
  });

  it('reads once more just after the other player’s deadline', async () => {
    // their deadline in 5 s; the 2 s rhythm alone would read at 6 s, the deadline read lands at 5 s + 1 s too
    api.match = match(6, 'B', 4.5);
    const deadline = Date.parse(api.match.deadline);
    const vias: ChainVia[] = [];
    const stop = useChainMatch().watchMatch('m1', (_r, via) => vias.push(via), { me: 'A' });
    await flush();
    await vi.advanceTimersByTimeAsync(deadline + CHAIN_DEADLINE_READ_MS - Date.now() - 1);
    const before = api.reads.length;
    api.match = match(7, 'A'); // B's device took the heart for the timeout
    await vi.advanceTimersByTimeAsync(1);
    expect(api.reads.length).toBe(before + 1);
    await flush();
    expect(vias.at(-1)).toBe('deadline');
    stop();
  });

  it('stops for good once the match has ended', async () => {
    api.match = match(8, 'B');
    const stop = useChainMatch().watchMatch('m1', () => {}, { me: 'A' });
    await flush();
    api.match = match(9, 'B', 30, 'ended');
    await vi.advanceTimersByTimeAsync(CHAIN_WAIT_POLL_MS);
    const n = api.reads.length;
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(api.reads.length).toBe(n);
    expect(api.unsubscribed).toBe(1);
    stop();
  });
});

describe('waking up and the realtime connection', () => {
  it('wake: reads at once and subscribes again (the old subscription closed)', async () => {
    api.match = match(3, 'A');
    const vias: ChainVia[] = [];
    const stop = useChainMatch().watchMatch('m1', (_r, via) => vias.push(via), { me: 'A' });
    await flush();
    expect(api.subscribed).toBe(1);
    const n = api.reads.length;
    api.match = match(4, 'A');
    stop.wake();
    await flush();
    expect(api.reads.length).toBe(n + 1);
    expect(vias.at(-1)).toBe('wake');
    expect(api.unsubscribed).toBe(1);
    expect(api.subscribed).toBe(2);
    stop();
  });

  it('wake resets a backed-off rhythm', async () => {
    api.match = match(3, 'A');
    const stop = useChainMatch().watchMatch('m1', () => {}, { me: 'A' });
    await flush();
    api.failReads = true;
    await vi.advanceTimersByTimeAsync(60_000); // backed off to 10 s
    api.failReads = false;
    stop.wake();
    await flush();
    const t = Date.now();
    await vi.advanceTimersByTimeAsync(CHAIN_IDLE_POLL_MS);
    expect(readsSince(t + 1)).toBe(1);
    stop();
  });

  it('realtime drops: fast reads until it is back; back: subscribe again and read now', async () => {
    api.match = match(3, 'A');
    const stop = useChainMatch().watchMatch('m1', () => {}, { me: 'A' });
    await flush();
    setLiveState('Connected');
    await vi.advanceTimersByTimeAsync(11_000); // past the resubscribe cooldown
    setLiveState('ConnectionDisrupted');
    const t = Date.now();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(readsSince(t + 1)).toBe(4); // every 2.5 s
    const n = api.reads.length;
    setLiveState('Connected');
    await flush();
    expect(api.reads.length).toBe(n + 1);
    expect(api.subscribed).toBe(2);
    // and back to the slow rhythm
    const t2 = Date.now();
    await vi.advanceTimersByTimeAsync(16_000);
    expect(readsSince(t2 + 1)).toBe(2);
    stop();
  });

  it('"connected again" right after our own resubscribe only reads (no subscribe loop)', async () => {
    api.match = match(3, 'A');
    const stop = useChainMatch().watchMatch('m1', () => {}, { me: 'A' });
    await flush();
    setLiveState('Connected');
    stop.wake();
    await flush();
    expect(api.subscribed).toBe(2);
    setLiveState('Disconnected');
    setLiveState('Connected');
    await flush();
    expect(api.subscribed).toBe(2);
    stop();
  });
});

describe('the poll on the game screen', () => {
  it('never waits more than 10 s, even while every read fails', async () => {
    api.match = match(3, 'A');
    const stop = useChainMatch().watchMatch('m1', () => {}, { me: 'A' });
    await flush();
    api.failReads = true;
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    const gaps = api.reads.slice(1).map((t, i) => t - api.reads[i]!);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(CHAIN_MAX_POLL_MS);
    expect(gaps.at(-1)).toBe(CHAIN_MAX_POLL_MS);
    stop();
  });
});

describe('a turn write that lost the race', () => {
  it('reads the winning state at once, not at the next poll', async () => {
    api.match = match(5, 'A');
    const vias: ChainVia[] = [];
    const chain = useChainMatch();
    const stop = chain.watchMatch('m1', (_r, via) => vias.push(via), { me: 'A' });
    await flush();
    const n = api.reads.length;
    api.match = match(6, 'B');
    api.turnAnswers = [
      () => {
        throw { errors: [{ errorType: 'DynamoDB:ConditionalCheckFailedException', message: 'The conditional request failed' }] };
      },
    ];
    expect(await chain.writeTurn('m1', 5, { turnNo: 6 })).toBeNull();
    await flush();
    expect(api.reads.length).toBe(n + 1);
    expect(vias.at(-1)).toBe('lost');
    stop();
  });
});

describe('?debug=chain', () => {
  it('every row received is reported, repeats too, with how it came', async () => {
    api.match = match(2, 'B');
    const log: Array<[number, ChainVia, boolean]> = [];
    const stop = useChainMatch().watchMatch('m1', () => {}, { me: 'A', onArrive: (r, via, fresh) => log.push([r.turnNo, via, fresh]) });
    await flush();
    api.push!({ ...api.match }); // the same copy again, by the subscription
    api.match = match(3, 'A');
    api.push!({ ...api.match });
    expect(log).toEqual([
      [2, 'poll', true],
      [2, 'sub', false],
      [3, 'sub', true],
    ]);
    stop();
  });
});
