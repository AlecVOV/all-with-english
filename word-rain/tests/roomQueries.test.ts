import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Audit C1–C2: rooms, players and classes are found through a secondary
 * index (a DynamoDB Query on that key), never a list call with a filter,
 * which AppSync runs as a scan of the whole table.
 */
const api = vi.hoisted(() => ({
  calls: [] as Array<{ op: string; variables: any }>,
  rows: {} as Record<string, any[]>,
  pageSize: 2,
}));

/** the operation name of a GraphQL document: "query PlayersByBattle(...)" → playersByBattle field */
const fieldOf = (q: string) => /\{\s*(\w+)\s*\(/.exec(q)?.[1] ?? '';

vi.mock('aws-amplify/data', () => ({
  generateClient: () => ({
    graphql: vi.fn(async (req: { query: string; variables: any }) => {
      const op = fieldOf(req.query);
      api.calls.push({ op, variables: req.variables });
      const all = api.rows[op];
      if (!all) throw new Error(`unexpected operation ${op}`);
      const start = req.variables.nextToken ? Number(req.variables.nextToken) : 0;
      const items = all.slice(start, start + api.pageSize);
      const next = start + api.pageSize < all.length ? String(start + api.pageSize) : null;
      return { data: { [op]: { items, nextToken: next } } };
    }),
  }),
}));
vi.mock('aws-amplify/auth', () => ({
  fetchAuthSession: vi.fn(async () => ({ tokens: undefined })),
  signIn: vi.fn(),
  confirmSignIn: vi.fn(),
  signOut: vi.fn(),
}));

import { useBattle } from '../app/composables/useBattle';
import { useChainMatch } from '../app/composables/useChainMatch';

const isScan = (op: string) => /^list[A-Z]/.test(op);

beforeEach(() => {
  api.calls = [];
  api.rows = {};
  api.pageSize = 2;
});

describe('battle players (C1)', () => {
  it('are read through the battleId index, every page', async () => {
    api.rows.playersByBattle = ['p1', 'p2', 'p3'].map((id) => ({ id, battleId: 'b1', name: id, score: 0, hits: 0, answeredIndex: -1 }));
    const players = await useBattle().listPlayers('b1');
    expect(players.map((p) => p.id)).toEqual(['p1', 'p2', 'p3']);
    expect(api.calls.map((c) => c.op)).toEqual(['playersByBattle', 'playersByBattle']);
    expect(api.calls.every((c) => c.variables.battleId === 'b1' && !c.variables.filter)).toBe(true);
    expect(api.calls.some((c) => isScan(c.op))).toBe(false);
  });
});

describe('finding a room by its code (C2)', () => {
  it('a battle: through the code index, skipping ended rooms', async () => {
    api.rows.battlesByCode = [{ id: 'b2', code: 'ABCDEF', status: 'lobby' }];
    const b = await useBattle().findBattleByCode('abc-def');
    expect(b?.id).toBe('b2');
    expect(api.calls).toEqual([{ op: 'battlesByCode', variables: { code: 'ABCDEF', filter: { status: { ne: 'ended' } }, limit: 100, nextToken: null } }]);
  });

  it('a battle: null when no open room has the code', async () => {
    api.rows.battlesByCode = [];
    expect(await useBattle().findBattleByCode('ABCDEF')).toBeNull();
    expect(api.calls.map((c) => c.op)).toEqual(['battlesByCode']);
  });

  it('a word-chain room: through the code index, waiting rooms only', async () => {
    api.rows.chainMatchesByCode = [{ id: 'm1', code: 'ABCDEF', status: 'waiting' }];
    const m = await useChainMatch().findOpenMatch('abcdef');
    expect(m?.id).toBe('m1');
    expect(api.calls).toEqual([{ op: 'chainMatchesByCode', variables: { code: 'ABCDEF', filter: { status: { eq: 'waiting' } }, limit: 100, nextToken: null } }]);
  });

  it('a malformed code is not looked up', async () => {
    expect(await useBattle().findBattleByCode('nope')).toBeNull();
    expect(await useChainMatch().findOpenMatch('nope')).toBeNull();
    expect(api.calls).toEqual([]);
  });
});
