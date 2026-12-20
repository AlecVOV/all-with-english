import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * 2026-12-20: on the projector screen, one failed write used to stop the
 * battle for good (a failed reveal: stuck on "question" with the clock
 * stopped; a failed "next": the auto advance already off). The flow now
 * retries each step (1 s, 2 s, 4 s), then shows "Thử lại".
 */
const srv = vi.hoisted(() => ({
  row: null as any,
  /** how each updateBattle call ends, in order: 'fail', 'ok', or 'lost' (written, answer lost); default ok */
  plan: [] as Array<'fail' | 'ok' | 'lost'>,
  writes: [] as any[],
}));

vi.mock('aws-amplify/data', () => ({
  generateClient: () => ({
    graphql: vi.fn((req: { query: string; variables: any }) => {
      if (!req.query.includes('updateBattle')) return Promise.reject(new Error('unexpected query'));
      const how = srv.plan.shift() ?? 'ok';
      srv.writes.push({ ...req.variables.input, how });
      // not a throttling/network error: the mutation layer does not retry it, the flow does
      if (how === 'fail') return Promise.reject({ errors: [{ errorType: 'Unknown', message: 'boom' }] });
      const { id: _id, ...patch } = req.variables.input;
      srv.row = { ...srv.row, ...patch, updatedAt: new Date().toISOString() };
      if (how === 'lost') return Promise.reject({ errors: [{ errorType: 'Unknown', message: 'answer lost' }] });
      return Promise.resolve({ data: { updateBattle: { ...srv.row } } });
    }),
  }),
}));
vi.mock('aws-amplify/auth', () => ({ fetchAuthSession: vi.fn(async () => ({ tokens: undefined })), signIn: vi.fn(), confirmSignIn: vi.fn(), signOut: vi.fn() }));

import { useBattle, type Battle } from '../app/composables/useBattle';
import { createHostFlow, STEP_RETRY_DELAYS_MS, type HostFlow, type HostFlowState } from '../app/utils/hostFlow';

const SECONDS = 5;
const AUTO = 3;

/** a projector screen: the real flow, the real updateBattle (mocked client), a question clock that reveals at 0 */
function makeHost() {
  let battle: Battle = { ...srv.row };
  let clock: ReturnType<typeof setTimeout> | null = null;
  let state: HostFlowState = { busy: false, pending: null, retrying: false, autoPaused: false };
  const api = useBattle();
  const flow: HostFlow = createHostFlow({
    current: () => ({ status: battle.status, index: battle.questionIndex, count: battle.questionCount }),
    write: async (patch) => {
      try {
        battle = await api.updateBattle(battle.id, patch);
        return true;
      } catch {
        return false;
      }
    },
    bossHp: () => 2,
    questionBegins: () => {},
    startClock: () => {
      if (clock) clearTimeout(clock);
      clock = setTimeout(() => void flow.reveal(), SECONDS * 1000);
    },
    stopClock: () => {
      if (clock) clearTimeout(clock);
      clock = null;
    },
    autoSeconds: () => AUTO,
    onAutoTick: () => {},
    onState: (s) => (state = s),
  });
  return {
    flow,
    get battle() {
      return battle;
    },
    /** the battle watcher brings the server's row */
    sync() {
      battle = { ...srv.row };
    },
    get state() {
      return state;
    },
    get clockRunning() {
      return clock !== null;
    },
  };
}

/** status:index of every write that landed */
const landed = () => srv.writes.filter((w) => w.how !== 'fail').map((w) => `${w.status}${w.questionIndex === undefined ? '' : `:${w.questionIndex}`}`);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-20T08:00:00Z'));
  srv.row = { id: 'b1', code: 'ABCDEF', wordSetId: 'w', title: 't', status: 'lobby', questionIndex: 0, questionCount: 3, seconds: SECONDS, questions: '[]', updatedAt: new Date().toISOString() };
  srv.plan = [];
  srv.writes = [];
});
afterEach(() => vi.useRealTimers());

describe('a write that fails once or twice', () => {
  it('the battle still reveals and moves on by itself, to the end', async () => {
    const host = makeHost();
    // start ok; reveal 0 fails once; next fails twice; reveal 1 fails twice; next fails once; the rest ok
    srv.plan = ['ok', 'fail', 'ok', 'fail', 'fail', 'ok', 'fail', 'fail', 'ok', 'fail', 'ok'];
    await host.flow.start();
    await vi.advanceTimersByTimeAsync(3 * (SECONDS + AUTO) * 1000 + 20_000);
    expect(landed()).toEqual(['question:0', 'reveal', 'question:1', 'reveal', 'question:2', 'reveal', 'ended']);
    expect(host.battle.status).toBe('ended');
    expect(host.state).toEqual({ busy: false, pending: null, retrying: false, autoPaused: false });
  });

  it('tries again 1 s, then 2 s later', async () => {
    const host = makeHost();
    await host.flow.start();
    srv.plan = ['fail', 'fail', 'ok'];
    const t = Date.now();
    await vi.advanceTimersByTimeAsync(SECONDS * 1000);
    expect(srv.writes.length).toBe(2); // start + the first reveal try
    expect(host.state.retrying).toBe(true);
    await vi.advanceTimersByTimeAsync(STEP_RETRY_DELAYS_MS[0]!);
    expect(srv.writes.length).toBe(3);
    await vi.advanceTimersByTimeAsync(STEP_RETRY_DELAYS_MS[1]!);
    expect(srv.writes.length).toBe(4);
    expect(host.battle.status).toBe('reveal');
    expect(Date.now() - t).toBe(SECONDS * 1000 + 3000);
    expect(host.flow.auto.running).toBe(true);
  });
});

describe('a write that keeps failing', () => {
  it('reveal: "Thử lại", no auto advance, nothing stuck; retry() reveals and the battle goes on by itself', async () => {
    const host = makeHost();
    await host.flow.start();
    srv.plan = ['fail', 'fail', 'fail', 'fail'];
    await vi.advanceTimersByTimeAsync(SECONDS * 1000 + 8_000);
    expect(host.state.pending).toBe('reveal');
    expect(host.state.retrying).toBe(false);
    expect(host.battle.status).toBe('question');
    expect(host.flow.auto.running).toBe(false);
    // nothing more is tried until the teacher (or the network) says so
    const n = srv.writes.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(srv.writes.length).toBe(n);

    host.flow.retry();
    await vi.advanceTimersByTimeAsync(0);
    expect(host.battle.status).toBe('reveal');
    expect(host.state.pending).toBeNull();
    await vi.advanceTimersByTimeAsync(AUTO * 1000);
    expect(host.battle.status).toBe('question');
    expect(host.battle.questionIndex).toBe(1);
  });

  it('reveal is not locked out: the "Hiện đáp án" button works again after the failure', async () => {
    const host = makeHost();
    await host.flow.start();
    srv.plan = ['fail', 'fail', 'fail', 'fail'];
    await vi.advanceTimersByTimeAsync(SECONDS * 1000 + 8_000);
    expect(host.state.pending).toBe('reveal');
    await host.flow.reveal();
    expect(host.battle.status).toBe('reveal');
    expect(host.state.pending).toBeNull();
    expect(host.flow.auto.running).toBe(true);
  });

  it('next: "Thử lại", busy back to false; retry() moves to the next question and its clock runs', async () => {
    const host = makeHost();
    await host.flow.start();
    await vi.advanceTimersByTimeAsync(SECONDS * 1000);
    expect(host.battle.status).toBe('reveal');
    srv.plan = ['fail', 'fail', 'fail', 'fail'];
    await vi.advanceTimersByTimeAsync(AUTO * 1000 + 8_000);
    expect(host.state).toMatchObject({ pending: 'next', busy: false });
    expect(host.battle.status).toBe('reveal');

    host.flow.retry();
    await vi.advanceTimersByTimeAsync(0);
    expect(host.battle).toMatchObject({ status: 'question', questionIndex: 1 });
    expect(host.clockRunning).toBe(true);
    await vi.advanceTimersByTimeAsync(SECONDS * 1000);
    expect(host.battle.status).toBe('reveal');
  });

  it('retry() during a wait tries at once instead of waiting', async () => {
    const host = makeHost();
    await host.flow.start();
    srv.plan = ['fail', 'ok'];
    await vi.advanceTimersByTimeAsync(SECONDS * 1000);
    expect(host.state.retrying).toBe(true);
    host.flow.retry(); // the network came back
    await vi.advanceTimersByTimeAsync(0);
    expect(host.battle.status).toBe('reveal');
  });

  it('the write had landed (only its answer was lost): retry() carries on from what the row shows', async () => {
    const host = makeHost();
    await host.flow.start();
    await vi.advanceTimersByTimeAsync(SECONDS * 1000);
    srv.plan = ['lost', 'fail', 'fail', 'fail'];
    await vi.advanceTimersByTimeAsync(AUTO * 1000 + 8_000);
    expect(host.state.pending).toBe('next');
    host.sync(); // the watcher shows question 1
    expect(host.battle.status).toBe('question');
    host.flow.retry();
    expect(host.clockRunning).toBe(true);
    await vi.advanceTimersByTimeAsync(SECONDS * 1000);
    expect(host.battle.status).toBe('reveal');
  });

  it('cancel() (a new battle) drops the pending step and the waits: no more writes, nothing busy', async () => {
    const host = makeHost();
    await host.flow.start();
    await vi.advanceTimersByTimeAsync(SECONDS * 1000);
    srv.plan = ['fail', 'fail', 'fail', 'fail'];
    await vi.advanceTimersByTimeAsync(AUTO * 1000 + 500);
    expect(host.state.busy).toBe(true);
    host.flow.cancel();
    expect(host.state).toEqual({ busy: false, pending: null, retrying: false, autoPaused: false });
    const n = srv.writes.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(srv.writes.length).toBe(n);
    host.flow.retry();
    await vi.advanceTimersByTimeAsync(0);
    expect(srv.writes.length).toBe(n);
  });
});
