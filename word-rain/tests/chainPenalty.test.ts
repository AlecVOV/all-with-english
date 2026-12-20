import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * 2026-12-20: in an online word chain, a penalty write (the heart a missed
 * turn costs) that failed on the network was never tried again: with the
 * other phone asleep the match sat at 0 seconds for good.
 */
const db = vi.hoisted(() => ({ row: null as any, failNext: 0, failKind: 'network' as 'network' | 'race', writes: 0 }));

vi.mock('aws-amplify/data', () => ({
  generateClient: () => ({
    graphql: vi.fn((req: { query: string; variables: any }) => {
      const q = req.query;
      if (q.trimStart().startsWith('subscription')) return { subscribe: () => ({ unsubscribe() {} }) };
      if (q.includes('getChainMatch')) return Promise.resolve({ data: { getChainMatch: { ...db.row } } });
      if (q.includes('updateChainMatch')) {
        db.writes += 1;
        if (db.failNext > 0) {
          db.failNext -= 1;
          if (db.failKind === 'network') return Promise.reject(new Error('Network error'));
          return Promise.reject({ errors: [{ errorType: 'DynamoDB:ConditionalCheckFailedException', message: 'The conditional request failed' }] });
        }
        const { input, condition } = req.variables;
        if (condition?.turnNo && db.row.turnNo !== condition.turnNo.eq) {
          return Promise.reject({ errors: [{ errorType: 'DynamoDB:ConditionalCheckFailedException', message: 'The conditional request failed' }] });
        }
        db.row = { ...db.row, ...input, updatedAt: new Date().toISOString() };
        return Promise.resolve({ data: { updateChainMatch: { ...db.row } } });
      }
      return Promise.reject(new Error('unexpected ' + q));
    }),
  }),
}));
vi.mock('aws-amplify/auth', () => ({ fetchAuthSession: vi.fn(async () => ({ tokens: undefined })), signIn: vi.fn(), confirmSignIn: vi.fn(), signOut: vi.fn() }));

import { useChainMatch } from '../app/composables/useChainMatch';
import { createPenaltyGate, PENALTY_MAX_TRIES, PENALTY_RETRY_MS } from '../app/utils/chainPenalty';
import { resetServerClock, serverNow } from '../app/utils/serverClock';
import { rowToState, statePatch, timeOut, type ChainState, type MatchRow } from '../app/utils/wordChain';

/** ChainOnline's tick + penalise, as the component runs them */
const GRACE_MS = 1500;
function makeDevice() {
  const api = useChainMatch();
  const gate = createPenaltyGate();
  let row: MatchRow = { ...db.row };
  async function penalise(s: ChainState) {
    if (!gate.canTry(s.turnNo, Date.now())) return;
    gate.started(s.turnNo);
    try {
      const written = await api.writeTurn(row.id, s.turnNo, { ...statePatch(timeOut(s)), deadline: new Date(serverNow() + row.seconds * 1000).toISOString() });
      gate.done(s.turnNo);
      if (written) row = written;
    } catch {
      gate.failed(s.turnNo, Date.now());
    }
  }
  const timer = setInterval(() => {
    if (row.status !== 'playing' || !row.deadline) return;
    if (Date.parse(row.deadline) - serverNow() < -GRACE_MS) void penalise(rowToState(row));
  }, 250);
  return {
    get row() {
      return row;
    },
    stop: () => clearInterval(timer),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-20T08:00:00Z'));
  resetServerClock();
  db.failNext = 0;
  db.failKind = 'network';
  db.writes = 0;
  // B's turn, 30 s; B's phone is asleep, this device is A
  db.row = {
    id: 'm1', code: 'ABCDEF', nameA: 'An', nameB: 'Bình', status: 'playing', chain: '[]', turn: 'B', turnNo: 4,
    heartsA: 3, heartsB: 3, scoreA: 0, scoreB: 0, seconds: 30, deadline: new Date(Date.now() + 30_000).toISOString(),
    updatedAt: new Date().toISOString(),
  };
});
afterEach(() => vi.useRealTimers());

describe('the other phone asleep, the penalty write fails once', () => {
  it('the heart is still taken a few seconds later; the match does not sit at 0 seconds', async () => {
    db.failNext = 1;
    const a = makeDevice();
    await vi.advanceTimersByTimeAsync(30_000 + GRACE_MS + 250);
    expect(db.writes).toBe(1);
    expect(a.row.heartsB).toBe(3);
    await vi.advanceTimersByTimeAsync(PENALTY_RETRY_MS + 250);
    expect(db.writes).toBe(2);
    expect(a.row).toMatchObject({ heartsB: 2, turnNo: 5, turn: 'A' });
    // a fresh clock for the next turn
    expect(Date.parse(a.row.deadline!) - Date.now()).toBeGreaterThan(25_000);
    a.stop();
  });

  it('one try at a time, and no more than a few tries for the same turn', async () => {
    db.failNext = 99;
    const a = makeDevice();
    await vi.advanceTimersByTimeAsync(30_000 + GRACE_MS + 5 * 60_000);
    expect(db.writes).toBe(PENALTY_MAX_TRIES);
    a.stop();
  });

  it('lost the race (the other device wrote first): not tried again, the row is read instead', async () => {
    db.failNext = 1;
    db.failKind = 'race';
    const a = makeDevice();
    await vi.advanceTimersByTimeAsync(30_000 + GRACE_MS + 250);
    await vi.advanceTimersByTimeAsync(PENALTY_RETRY_MS * 3);
    expect(db.writes).toBe(1);
    a.stop();
  });
});

describe('createPenaltyGate', () => {
  it('a new turn starts with a clean slate; reset() forgets everything', () => {
    const g = createPenaltyGate();
    g.started(4);
    expect(g.canTry(4, 0)).toBe(false);
    g.done(4);
    expect(g.canTry(4, 10_000)).toBe(false);
    expect(g.canTry(5, 0)).toBe(true);
    g.reset();
    expect(g.canTry(4, 0)).toBe(true);
  });

  it('after a failure: again PENALTY_RETRY_MS later, not before', () => {
    const g = createPenaltyGate();
    g.started(2);
    g.failed(2, 1000);
    expect(g.canTry(2, 1000 + PENALTY_RETRY_MS - 1)).toBe(false);
    expect(g.canTry(2, 1000 + PENALTY_RETRY_MS)).toBe(true);
  });
});
