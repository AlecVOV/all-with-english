import { beforeEach, describe, expect, it, vi } from 'vitest';

/** An in-memory WordSet/Word backend answering the plain GraphQL calls of useWordSets. */
const api = vi.hoisted(() => ({
  sets: new Map<string, Record<string, unknown>>(),
  words: new Map<string, { id: string; wordSetId: string; term: string; meaning: string; order: number }>(),
  calls: [] as Array<{ name: string; variables: any; authMode?: string }>,
  signedIn: true,
  groups: [] as string[],
  pageSize: 2,
}));

vi.mock('aws-amplify/data', () => ({
  generateClient: () => ({
    graphql: vi.fn(async (req: { query: string; variables: any; authMode?: string }) => {
      const name = req.query.match(/(query|mutation) (\w+)/)?.[2] ?? '?';
      api.calls.push({ name, variables: req.variables, authMode: req.authMode });
      const page = <T>(all: T[]) => {
        const start = req.variables.nextToken ? Number(req.variables.nextToken) : 0;
        return { items: all.slice(start, start + api.pageSize), nextToken: start + api.pageSize < all.length ? String(start + api.pageSize) : null };
      };
      const v = req.variables;
      switch (name) {
        case 'ListLessons':
          return { data: { listWordSets: page([...api.sets.values()]) } };
        case 'GetLesson':
          return { data: { getWordSet: api.sets.get(v.id) ?? null } };
        case 'WordsOfSet':
          return { data: { getWordSet: { id: v.id, words: page([...api.words.values()].filter((w) => w.wordSetId === v.id)) } } };
        case 'CreateLesson': {
          const row = { id: v.id, title: v.title, items: v.items, wordCount: JSON.parse(v.items).length, status: api.groups.length ? 'approved' : 'pending', version: 1 };
          api.sets.set(v.id, row);
          return { data: { createLesson: row } };
        }
        case 'SaveLesson': {
          const row = api.sets.get(v.id)!;
          if ((row.version ?? 0) !== v.expectedVersion) throw { errors: [{ message: 'Bài vừa được người khác sửa.', errorType: 'Conflict' }] };
          const next = { ...row, title: v.title, items: v.items, version: (Number(row.version) || 0) + 1 };
          api.sets.set(v.id, next);
          return { data: { saveLesson: next } };
        }
        case 'SetLessonFolder':
          return { data: { setLessonFolder: { id: v.id, folderId: v.folderId } } };
        case 'DeleteLesson': {
          const row = api.sets.get(v.id)!;
          if (row.status === 'deleted') return { data: null, errors: [{ message: 'Bài này đã bị xoá rồi.', errorType: 'Conflict' }] };
          const next = { ...row, status: 'deleted', version: (Number(row.version) || 0) + 1 };
          api.sets.set(v.id, next);
          return { data: { deleteLesson: next } };
        }
      }
      throw new Error('unexpected ' + name);
    }),
  }),
}));
vi.mock('aws-amplify/auth', () => ({
  fetchAuthSession: vi.fn(async () =>
    api.signedIn ? { tokens: { idToken: { payload: { sub: 'sub-1', email: 'a@x.vn', 'cognito:groups': api.groups } } } } : { tokens: undefined },
  ),
  signIn: vi.fn(),
  signUp: vi.fn(),
  confirmSignIn: vi.fn(),
  confirmSignUp: vi.fn(),
  autoSignIn: vi.fn(),
  resendSignUpCode: vi.fn(),
  signOut: vi.fn(),
}));

const word = (id: string, term: string) => ({ id, term, meaning: `nghĩa ${term}` });

async function fresh() {
  vi.resetModules(); // the session is module state
  return (await import('../app/composables/useWordSets')).useWordSets();
}

beforeEach(() => {
  api.sets.clear();
  api.words.clear();
  api.calls = [];
  api.signedIn = true;
  api.groups = [];
});

describe('reading lessons', () => {
  it('lists every page, newest first, approved only by default (no status = approved)', async () => {
    api.sets.set('a', { id: 'a', title: 'A', createdAt: '2026-01-01' });
    api.sets.set('b', { id: 'b', title: 'B', createdAt: '2026-03-01', status: 'pending' });
    api.sets.set('c', { id: 'c', title: 'C', createdAt: '2026-02-01', status: 'approved' });
    api.sets.set('d', { id: 'd', title: 'D', createdAt: '2026-04-01', status: 'rejected' });
    const w = await fresh();
    expect((await w.listWordSets()).map((l) => l.id)).toEqual(['c', 'a']);
    expect((await w.listWordSets({ status: 'pending' })).map((l) => l.id)).toEqual(['d', 'b']);
    expect((await w.listWordSets({ status: 'all' })).map((l) => l.id)).toEqual(['d', 'b', 'c', 'a']);
  });

  it('reads the words from the lesson’s JSON, keeping each word’s id', async () => {
    api.sets.set('L', { id: 'L', title: 'Unit 1', version: 2, items: JSON.stringify([word('w1', 'apple'), word('w2', 'family')]) });
    const { wordSet, words } = await (await fresh()).getWordSetWithWords('L');
    expect(wordSet).toMatchObject({ id: 'L', legacy: false, version: 2 });
    expect(words).toEqual([
      { id: 'w1', wordSetId: 'L', term: 'apple', meaning: 'nghĩa apple', pos: null, order: 0 },
      { id: 'w2', wordSetId: 'L', term: 'family', meaning: 'nghĩa family', pos: null, order: 1 },
    ]);
    expect(api.calls.map((c) => c.name)).toEqual(['GetLesson']);
  });

  it('a lesson from before round 8 still reads its Word rows (every page, in order)', async () => {
    api.sets.set('old', { id: 'old', title: 'Old' });
    ['c', 'a', 'b'].forEach((t, i) => api.words.set(`w${t}`, { id: `w${t}`, wordSetId: 'old', term: t, meaning: t, order: [2, 0, 1][i]! }));
    const { wordSet, words } = await (await fresh()).getWordSetWithWords('old');
    expect(wordSet.legacy).toBe(true);
    expect(words.map((w) => w.term)).toEqual(['a', 'b', 'c']);
  });
});

describe('writing lessons', () => {
  it('needs an email sign-in', async () => {
    api.signedIn = false;
    const w = await fresh();
    await expect(w.createWordSet('T', [word('w1', 'apple')])).rejects.toThrow(/đăng nhập/);
    await expect(w.updateWordSet('L', 'T', [word('w1', 'apple')], { expectedVersion: 0 })).rejects.toThrow(/đăng nhập/);
    expect(api.calls).toEqual([]);
  });

  it('creates through createLesson as a user pool caller, sending the words as JSON', async () => {
    const lesson = await (await fresh()).createWordSet('Unit 1', [word('w1', 'apple')], { creatorName: 'Lan' });
    expect(lesson.status).toBe('pending');
    const call = api.calls.find((c) => c.name === 'CreateLesson')!;
    expect(call.authMode).toBe('userPool');
    expect(JSON.parse(call.variables.items)).toEqual([word('w1', 'apple')]);
    expect(call.variables.creatorName).toBe('Lan');
  });

  it('refuses a list too big for DynamoDB before sending anything (audit D1)', async () => {
    // 1000 words of the longest allowed size: well over the 400 KB an item (and its revision) can hold
    const big = Array.from({ length: 1000 }, (_, i) => ({ id: `id-${i}`, term: `từ số ${i} `.padEnd(120, 'ạ'), meaning: 'nghĩa '.padEnd(300, 'ệ') }));
    const w = await fresh();
    await expect(w.createWordSet('Big', big)).rejects.toThrow(/quá dài để lưu/);
    await expect(w.updateWordSet('L', 'Big', big, { expectedVersion: 0 })).rejects.toThrow(/quá dài để lưu/);
    expect(api.calls).toEqual([]);
  });

  it('saves with the version the editor opened, and reports a clash', async () => {
    api.sets.set('L', { id: 'L', title: 'T', version: 2, items: '[]' });
    const w = await fresh();
    expect((await w.updateWordSet('L', 'T2', [word('w1', 'apple')], { expectedVersion: 2 })).version).toBe(3);
    await expect(w.updateWordSet('L', 'T3', [word('w1', 'apple')], { expectedVersion: 2 })).rejects.toThrow(/người khác sửa/);
  });

  it('an editor (no group) reads as the identity pool, a teacher as the user pool', async () => {
    api.sets.set('L', { id: 'L', title: 'T', items: '[]' });
    await (await fresh()).getWordSetWithWords('L');
    expect(api.calls.at(-1)!.authMode).toBeUndefined();
    api.groups = ['teachers'];
    await (await fresh()).getWordSetWithWords('L');
    expect(api.calls.at(-1)!.authMode).toBe('userPool');
  });

  it('deleting a lesson only marks it deleted, through deleteLesson; nothing is erased (audit D2)', async () => {
    api.groups = ['teachers'];
    api.sets.set('old', { id: 'old', title: 'Old' });
    api.words.set('w1', { id: 'w1', wordSetId: 'old', term: 'a', meaning: 'a', order: 0 });
    await (await fresh()).deleteWordSet('old', 'Cô Hoa');
    expect(api.sets.get('old')).toMatchObject({ status: 'deleted' });
    expect(api.words.size).toBe(1);
    expect(api.calls.map((c) => c.name)).toEqual(['DeleteLesson']);
    expect(api.calls[0]).toMatchObject({ variables: { id: 'old', editorName: 'Cô Hoa' }, authMode: 'userPool' });
  });

  it('deleting twice (a retry after a lost answer) is not an error', async () => {
    api.groups = ['teachers'];
    api.sets.set('L', { id: 'L', title: 'T', status: 'deleted' });
    await expect((await fresh()).deleteWordSet('L')).resolves.toBeUndefined();
  });

  it('a deleted lesson is hidden from every list and "not found" by id, except for its history (audit D2)', async () => {
    api.sets.set('a', { id: 'a', title: 'A', items: '[]', createdAt: '2026-12-03' });
    api.sets.set('p', { id: 'p', title: 'P', items: '[]', status: 'pending', createdAt: '2026-12-02' });
    api.sets.set('d', { id: 'd', title: 'D', items: '[]', status: 'deleted', createdAt: '2026-12-01' });
    const w = await fresh();
    expect((await w.listWordSets()).map((l) => l.id)).toEqual(['a']);
    expect((await w.listWordSets({ status: 'pending' })).map((l) => l.id)).toEqual(['p']);
    // (audit 1.7) an approved lesson with a suggestion waiting is in the review queue too, and still on the main list
    api.sets.set('s', { id: 's', title: 'S', items: '[]', suggestionId: 'rev-1', createdAt: '2026-12-04' });
    expect((await w.listWordSets({ status: 'pending' })).map((l) => l.id)).toEqual(['p', 's'].sort((x, y) => (x === 's' ? -1 : 1)));
    expect((await w.listWordSets()).map((l) => l.id)).toContain('s');
    expect((await w.listWordSets({ status: 'deleted' })).map((l) => l.id)).toEqual(['d']);
    await expect(w.getWordSetWithWords('d')).rejects.toThrow(/đã bị xoá/);
    expect((await w.getWordSetWithWords('d', { withDeleted: true })).wordSet.id).toBe('d');
  });
});
