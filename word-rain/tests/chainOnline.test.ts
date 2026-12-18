import { beforeEach, describe, expect, it, vi } from 'vitest';

/** An in-memory ChainMatch table with AppSync's conditional-update behaviour. */
const db = vi.hoisted(() => ({ rows: new Map<string, any>(), calls: [] as string[] }));

vi.mock('aws-amplify/data', () => ({
  generateClient: () => ({
    graphql: vi.fn((req: { query: string; variables: any }) => {
      const q = req.query;
      db.calls.push(q.match(/(query|mutation|subscription) (\w+)/)?.[2] ?? '?');
      if (q.startsWith('subscription')) return { subscribe: () => ({ unsubscribe() {} }) };
      return (async () => {
        if (q.includes('getChainMatch')) return { data: { getChainMatch: db.rows.get(req.variables.id) ?? null } };
        if (q.includes('chainMatchesByCode')) {
          // the code index (audit C2): rows with that code, then the status filter
          const f = req.variables.filter;
          const items = [...db.rows.values()].filter((r) => r.code === req.variables.code && r.status === f.status.eq);
          return { data: { chainMatchesByCode: { items, nextToken: null } } };
        }
        if (q.includes('createChainMatch')) {
          const row = { ...req.variables.input, updatedAt: 't0' };
          db.rows.set(row.id, row);
          return { data: { createChainMatch: row } };
        }
        if (q.includes('updateChainMatch')) {
          const { input, condition } = req.variables;
          const row = db.rows.get(input.id);
          const ok = !condition || Object.entries(condition).every(([k, c]: [string, any]) => row?.[k] === c.eq);
          if (!ok) throw { errors: [{ errorType: 'DynamoDB:ConditionalCheckFailedException', message: 'The conditional request failed' }] };
          Object.assign(row, input);
          return { data: { updateChainMatch: { ...row } } };
        }
        throw new Error('unexpected ' + q);
      })();
    }),
  }),
}));
vi.mock('aws-amplify/auth', () => ({ fetchAuthSession: vi.fn(async () => ({ tokens: undefined })), signIn: vi.fn(), confirmSignIn: vi.fn(), signOut: vi.fn() }));

import { ROOM_TTL_SECONDS } from '../app/utils/rooms';
import { isConditionFailure, useChainMatch } from '../app/composables/useChainMatch';
import { HEARTS, makeDictionary, movePatch, newGame, playWord, reconcile, rowToState, statePatch, timeOut, wordPoints, type ChainState } from '../app/utils/wordChain';

const dict = makeDictionary(['apple', 'email', 'lick', 'kick', 'knife', 'egg', 'gate']);
const lesson = new Set(['email']);

beforeEach(() => {
  db.rows.clear();
  db.calls = [];
});

describe('online room', () => {
  it('a new room carries expiresAt, two days ahead in epoch seconds, for DynamoDB TTL (audit C3)', async () => {
    const before = Math.floor(Date.now() / 1000);
    const a = await useChainMatch().createMatch({ nameA: 'An', seconds: 15 });
    const row = db.rows.get(a.id);
    expect(row.expiresAt).toBeGreaterThanOrEqual(before + ROOM_TTL_SECONDS);
    expect(row.expiresAt).toBeLessThanOrEqual(Math.floor(Date.now() / 1000) + ROOM_TTL_SECONDS);
  });

  it('A creates, B joins with the code, a third player cannot', async () => {
    const api = useChainMatch();
    const a = await api.createMatch({ nameA: ' An ', seconds: 15, wordSetId: 'L1' });
    expect(a).toMatchObject({ nameA: 'An', status: 'waiting', turn: 'A', turnNo: 0, heartsA: HEARTS, heartsB: HEARTS });
    const open = await api.findOpenMatch(a.code.toLowerCase());
    expect(open?.id).toBe(a.id);
    const b = await api.joinMatch(a.id, 'Bình', 15);
    expect(b).toMatchObject({ nameB: 'Bình', status: 'playing' });
    expect(Date.parse(b!.deadline!)).toBeGreaterThan(Date.now());
    expect(await api.joinMatch(a.id, 'Chi', 15)).toBeNull();
    expect(await api.findOpenMatch(a.code)).toBeNull();
    expect(await api.findOpenMatch('??')).toBeNull();
  });

  it('a turn write only lands if the row is still at that turn', async () => {
    const api = useChainMatch();
    const m = await api.createMatch({ nameA: 'An', seconds: 15 });
    await api.joinMatch(m.id, 'Bình', 15);
    const s0 = rowToState(db.rows.get(m.id));
    const r = playWord(s0, 'apple', dict, lesson);
    expect(await api.writeTurn(m.id, 0, statePatch(r.state))).not.toBeNull();
    // a second write based on the same old turn loses
    expect(await api.writeTurn(m.id, 0, statePatch(timeOut(s0)))).toBeNull();
    expect(db.rows.get(m.id).turnNo).toBe(1);
  });

  it('a missed turn costs one heart even if both devices notice it', async () => {
    const api = useChainMatch();
    const m = await api.createMatch({ nameA: 'An', seconds: 15 });
    await api.joinMatch(m.id, 'Bình', 15);
    const s = rowToState(db.rows.get(m.id)); // A to move, out of time
    const both = await Promise.all([api.writeTurn(m.id, s.turnNo, statePatch(timeOut(s))), api.writeTurn(m.id, s.turnNo, statePatch(timeOut(s)))]);
    expect(both.filter(Boolean)).toHaveLength(1);
    expect(db.rows.get(m.id).heartsA).toBe(HEARTS - 1);
    expect(db.rows.get(m.id).turn).toBe('B');
  });

  it('fix/chain-heart-rule: a word no dictionary has is not sent; the receiver sees nothing and the game goes on', async () => {
    const api = useChainMatch();
    const m = await api.createMatch({ nameA: 'An', seconds: 30 });
    await api.joinMatch(m.id, 'Bình', 30);
    const s0 = rowToState(db.rows.get(m.id)); // A to move
    const before = { ...db.rows.get(m.id) };
    db.calls = [];

    // sender (A): every dictionary said "aqzzv" does not exist
    const missing = new Set(['aqzzv']);
    const r = playWord(s0, 'aqzzv', dict, lesson, new Set(), missing);
    expect(r).toMatchObject({ ok: false, reason: 'unknown' });
    expect(movePatch(s0, r)).toBeNull(); // ChainOnline returns before writeTurn
    expect(db.calls).toEqual([]);
    expect(db.rows.get(m.id)).toEqual(before);

    // receiver (B): nothing new to reconcile, its view stays the same
    const seen = rowToState(db.rows.get(m.id));
    expect(reconcile(s0, seen, dict, lesson)).toEqual({ state: s0, rejected: null });

    // A, same turn, same clock: a real word lands and B accepts it, hearts untouched
    const ok = playWord(s0, 'apple', dict, lesson, new Set(), missing);
    const fields = movePatch(s0, ok)!;
    expect(fields).toMatchObject({ turnNo: 1, heartsA: HEARTS, turn: 'B' });
    const written = await api.writeTurn(m.id, s0.turnNo, fields);
    expect(written).not.toBeNull();
    const after = reconcile(s0, rowToState(written!), dict, lesson);
    expect(after.rejected).toBeNull();
    expect(after.state.hearts).toEqual({ A: HEARTS, B: HEARTS });
  });

  it('fix/chain-heart-rule: a wrong first letter or a used word is still sent with a heart lost, and the receiver keeps it', async () => {
    const api = useChainMatch();
    const m = await api.createMatch({ nameA: 'An', seconds: 30 });
    await api.joinMatch(m.id, 'Bình', 30);
    const s0 = rowToState(db.rows.get(m.id));
    // apple (A) → egg (B) → gate (A): B to move, needs e
    const played = ['apple', 'egg', 'gate'].reduce((s, w) => (playWord(s, w, dict, lesson) as { state: ChainState }).state, s0);
    const s1 = rowToState((await api.writeTurn(m.id, 0, statePatch({ ...played, turnNo: 1 })))!);
    for (const [word, reason] of [['knife', 'start'], ['egg', 'used']] as const) {
      const cur = rowToState(db.rows.get(m.id));
      const r = playWord(cur, word, dict, lesson);
      expect(r).toMatchObject({ ok: false, reason });
      const fields = movePatch(cur, r);
      expect(fields).not.toBeNull();
      const written = await api.writeTurn(m.id, cur.turnNo, fields!);
      // the receiver passes the penalty through (no word added)
      const seen = reconcile(cur, rowToState(written!), dict, lesson);
      expect(seen.rejected).toBeNull();
      expect(seen.state.turn).toBe('B');
    }
    expect(db.rows.get(m.id).heartsB).toBe(HEARTS - 2);
    expect(s1.hearts.B).toBe(HEARTS);
  });

  it('recognises a lost conditional write', () => {
    expect(isConditionFailure({ errors: [{ errorType: 'DynamoDB:ConditionalCheckFailedException' }] })).toBe(true);
    expect(isConditionFailure({ errors: [{ message: 'Unauthorized' }] })).toBe(false);
    expect(isConditionFailure(new Error('x'))).toBe(false);
  });
});

describe('checking the other device’s move', () => {
  const start = (): ChainState => playWord(rowToState({ id: 'm', code: 'X', nameA: 'A', status: 'playing', chain: '[]', turn: 'A', turnNo: 0, heartsA: 3, heartsB: 3, scoreA: 0, scoreB: 0, seconds: 15 }), 'apple', dict, lesson).state;

  it('accepts a valid move, lesson bonus included', () => {
    const prev = start(); // B must start with "e"
    const next = playWord(prev, 'email', dict, lesson).state;
    expect(next.chain.at(-1)!.points).toBe(wordPoints('email', true));
    expect(reconcile(prev, next, dict, lesson)).toEqual({ state: next, rejected: null });
  });

  it('drops a move that breaks the rules and takes a heart from its player', () => {
    const prev = start();
    const forged: ChainState = {
      ...prev,
      chain: [...prev.chain, { word: 'knife', by: 'B', points: 30, lesson: false }],
      turn: 'A',
      turnNo: prev.turnNo + 1,
    };
    const r = reconcile(prev, forged, dict, lesson);
    expect(r.rejected).toEqual({ word: 'knife', by: 'B', reason: 'start' });
    expect(r.state.chain).toEqual(prev.chain);
    expect(r.state.hearts.B).toBe(HEARTS - 1);
    expect(r.state.turn).toBe('B');
    expect(r.state.turnNo).toBe(forged.turnNo + 1); // written back on top of the forged turn
  });

  it('drops made-up points and moves out of turn', () => {
    const prev = start();
    const greedy = playWord(prev, 'egg', dict, lesson).state;
    greedy.chain[greedy.chain.length - 1] = { ...greedy.chain.at(-1)!, points: 999 };
    expect(reconcile(prev, greedy, dict, lesson).rejected?.reason).toBe('points');
    const outOfTurn: ChainState = { ...prev, chain: [...prev.chain, { word: 'egg', by: 'A', points: 16, lesson: false }], turnNo: prev.turnNo + 1 };
    expect(reconcile(prev, outOfTurn, dict, lesson).rejected?.reason).toBe('start');
  });

  it('passes penalties through and ignores stale rows', () => {
    const prev = start();
    const penalty = timeOut(prev);
    expect(reconcile(prev, penalty, dict, lesson).state).toEqual(penalty);
    expect(reconcile(penalty, prev, dict, lesson).state).toEqual(penalty);
  });

  it('never writes a null winner (AppSync refused it for guests on the sandbox)', () => {
    const s = playWord(start(), 'email', dict, lesson).state;
    expect('winner' in statePatch(s)).toBe(false);
    expect(statePatch({ ...s, winner: 'A' })).toMatchObject({ winner: 'A', status: 'ended' });
  });

  it('a phrase marked checked by the sender is accepted by the receiver without a lookup', () => {
    const prev = newGame('A');
    const sender = playWord(prev, 'eat out', dict, new Set(), new Set(['eat out']));
    expect(sender.ok).toBe(true);
    const r = reconcile(prev, sender.state, dict, new Set());
    expect(r.rejected).toBeNull();
  });

  it('an unchecked phrase outside the lesson is rejected the same on both devices', () => {
    const prev = newGame('A');
    const forged = { ...prev, chain: [{ word: 'eat out', by: 'A' as const, points: wordPoints('eat out', false), lesson: false }], turn: 'B' as const, turnNo: 1 };
    const r = reconcile(prev, forged, dict, new Set());
    expect(r.rejected).toMatchObject({ word: 'eat out', reason: 'unknown' });
  });

  it('round 10: a single word outside the receiver’s list, marked checked by the sender, is accepted', () => {
    const prev = newGame('A');
    const sender = playWord(prev, 'sightseeing', dict, new Set(), new Set(['sightseeing']));
    expect(sender.ok && sender.entry.checked).toBe(true);
    expect(reconcile(prev, sender.state, dict, new Set()).rejected).toBeNull();
    // without the mark the receiver refuses it, the same on both devices
    const unmarked = { ...sender.state, chain: sender.state.chain.map(({ checked: _, ...e }) => e) };
    expect(reconcile(prev, unmarked, dict, new Set()).rejected).toMatchObject({ word: 'sightseeing', reason: 'unknown' });
  });

  it('checked never vouches for a structural mistake', () => {
    const prev = newGame('A');
    const bad = { ...prev, chain: [{ word: 'a b', by: 'A' as const, points: wordPoints('a b', false), lesson: false, checked: true }], turn: 'B' as const, turnNo: 1 };
    expect(reconcile(prev, bad, dict, new Set()).rejected?.reason).toBe('short');
  });

  it('round-trips a state through the row fields', () => {
    const s = playWord(start(), 'email', dict, lesson).state;
    const row = { id: 'm', code: 'X', nameA: 'A', status: 'playing', turnNo: 0, seconds: 15, ...statePatch(s) } as never;
    expect(rowToState(row)).toEqual(s);
  });
});
