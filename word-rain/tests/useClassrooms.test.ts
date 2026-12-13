import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  classes: [] as Array<{ id: string; name: string; code: string; owner: string | null; createdAt: string }>,
  calls: [] as Array<{ query: string; variables: any; authMode?: string }>,
  pageSize: 2,
}));

vi.mock('aws-amplify/data', () => ({
  generateClient: () => ({
    graphql: vi.fn(async (req: { query: string; variables: any; authMode?: string }) => {
      api.calls.push(req);
      if (req.query.includes('classroomsByCode')) {
        // the code index: only the rows with that code, paged
        const rows = api.classes.filter((c) => c.code === req.variables.code);
        const start = req.variables.nextToken ? Number(req.variables.nextToken) : 0;
        const next = start + api.pageSize < rows.length ? String(start + api.pageSize) : null;
        return { data: { classroomsByCode: { items: rows.slice(start, start + api.pageSize), nextToken: next } } };
      }
      if (req.query.includes('listClassrooms')) {
        const start = req.variables.nextToken ? Number(req.variables.nextToken) : 0;
        const page = api.classes.slice(start, start + api.pageSize);
        const code = req.variables.filter?.code?.eq;
        const items = code ? page.filter((c) => c.code === code) : page;
        const next = start + api.pageSize < api.classes.length ? String(start + api.pageSize) : null;
        return { data: { listClassrooms: { items, nextToken: next } } };
      }
      if (req.query.includes('createClassroom')) {
        api.classes.push({ ...req.variables.input, owner: 'sub-1', createdAt: '2026-12-10T00:00:00Z' });
        return { data: { createClassroom: req.variables.input } };
      }
      if (req.query.includes('deleteClassroom')) {
        api.classes = api.classes.filter((c) => c.id !== req.variables.input.id);
        return { data: { deleteClassroom: { id: req.variables.input.id } } };
      }
      throw new Error('unexpected query');
    }),
  }),
}));
vi.mock('aws-amplify/auth', () => ({
  fetchAuthSession: vi.fn(async () => ({ tokens: { idToken: { payload: { sub: 'sub-1', 'cognito:groups': ['teachers'] } } } })),
  signIn: vi.fn(),
  confirmSignIn: vi.fn(),
  signOut: vi.fn(),
}));

import { CODE_ALPHABET, CODE_LENGTH, generateClassCode, normalizeClassCode, useClassrooms } from '../app/composables/useClassrooms';

const cls = (id: string, code: string, createdAt = '2026-12-01T00:00:00Z') => ({ id, name: `Lớp ${id}`, code, owner: 'sub-1', createdAt });

beforeEach(() => {
  api.classes = [];
  api.calls = [];
  api.pageSize = 2;
});

describe('class codes', () => {
  it('are 6 unambiguous characters', () => {
    for (let i = 0; i < 50; i++) {
      const code = generateClassCode();
      expect(code).toHaveLength(CODE_LENGTH);
      for (const ch of code) expect(CODE_ALPHABET).toContain(ch);
    }
    expect(CODE_ALPHABET).not.toMatch(/[01OIL]/);
  });

  it('accept what students type: lower case, spaces, a dash', () => {
    expect(normalizeClassCode(' k7b 2qx ')).toBe('K7B2QX');
    expect(normalizeClassCode('k7b-2qx')).toBe('K7B2QX');
  });

  it('reject wrong lengths and look-alike characters', () => {
    expect(normalizeClassCode('K7B2Q')).toBeNull();
    expect(normalizeClassCode('K7B2QXX')).toBeNull();
    expect(normalizeClassCode('K0B2QX')).toBeNull(); // zero is never used
    expect(normalizeClassCode('')).toBeNull();
  });
});

describe('useClassrooms', () => {
  it('finds a code through the code index, never a scan of every class (audit C2)', async () => {
    api.classes = [cls('a', 'AAAAAA'), cls('b', 'BBBBBB'), cls('c', 'CCCCCC'), cls('d', 'DDDDDD')];
    const found = await useClassrooms().findClassByCode('dddddd');
    expect(found?.id).toBe('d');
    expect(api.calls.map((c) => /classroomsByCode|listClassrooms/.exec(c.query)?.[0])).toEqual(['classroomsByCode']);
    expect(api.calls[0]!.variables.code).toBe('DDDDDD');
  });

  it('returns null for an unknown or malformed code without a lookup for the malformed one', async () => {
    api.classes = [cls('a', 'AAAAAA')];
    expect(await useClassrooms().findClassByCode('ZZZZZZ')).toBeNull();
    const before = api.calls.length;
    expect(await useClassrooms().findClassByCode('nope')).toBeNull();
    expect(api.calls.length).toBe(before);
  });

  it('lists every page, newest first, as the signed-in teacher', async () => {
    api.classes = [cls('old', 'AAAAAA', '2026-01-01'), cls('new', 'BBBBBB', '2026-12-01'), cls('mid', 'CCCCCC', '2026-06-01')];
    const list = await useClassrooms().listClassrooms();
    expect(list.map((c) => c.id)).toEqual(['new', 'mid', 'old']);
    expect(api.calls.every((c) => c.authMode === 'userPool')).toBe(true);
  });

  it('creates a class with a client-made id and a fresh code', async () => {
    const made = await useClassrooms().createClassroom('  7A  ');
    expect(made.name).toBe('7A');
    expect(normalizeClassCode(made.code)).toBe(made.code);
    expect(made.owner).toBe('sub-1');
    expect(api.classes).toHaveLength(1);
    expect(api.classes[0]!.id).toBe(made.id);
  });

  it('deletes a class', async () => {
    api.classes = [cls('a', 'AAAAAA')];
    await useClassrooms().deleteClassroom('a');
    expect(api.classes).toEqual([]);
  });
});
