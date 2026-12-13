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
