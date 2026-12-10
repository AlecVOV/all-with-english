import { beforeEach, describe, expect, it, vi } from 'vitest';

type Result = { data?: unknown; errors?: { message: string; errorType?: string }[] };

const { client, store } = vi.hoisted(() => {
  // A tiny in-memory stand-in for the two DynamoDB tables behind Amplify Data.
  const store = {
    sets: new Map<string, { id: string; title: string; wordCount: number; createdAt: string }>(),
    words: new Map<string, { id: string; wordSetId: string; term: string; meaning: string; order: number }>(),
    log: [] as string[],
    inFlight: 0,
    maxInFlight: 0,
  };
  const track = async <T>(label: string, fn: () => T): Promise<T> => {
    store.inFlight++;
    store.maxInFlight = Math.max(store.maxInFlight, store.inFlight);
    await Promise.resolve();
    store.log.push(label);
    store.inFlight--;
    return fn();
  };
  const ok = (data: unknown) => ({ data, errors: undefined });
  const client = {
    graphql: vi.fn(async ({ variables }: { variables: { id: string } }) => ({
      data: {
        getWordSet: {
          id: variables.id,
          words: {
            items: [...store.words.values()].filter((w) => w.wordSetId === variables.id),
            nextToken: null,
          },
        },
      },
    })),
    models: {
      WordSet: {
        create: vi.fn(async (input: { id: string; title: string; wordCount: number }) =>
          track(`set.create ${input.id}`, () => {
            const row = { ...input, createdAt: new Date().toISOString() };
            store.sets.set(input.id, row);
            return ok(row);
          }),
        ),
        update: vi.fn(async (input: { id: string; title: string; wordCount: number }) =>
          track(`set.update ${input.id}`, () => {
            const row = { ...store.sets.get(input.id)!, ...input };
            store.sets.set(input.id, row);
            return ok(row);
          }),
        ),
        delete: vi.fn(async ({ id }: { id: string }) =>
          track(`set.delete ${id}`, () => {
            store.sets.delete(id);
            return ok({ id });
          }),
        ),
        list: vi.fn(),
      },
      Word: {
        create: vi.fn(async (input: { id: string; wordSetId: string; term: string; meaning: string; order: number }) =>
          track(`word.create ${input.term}`, () => {
            store.words.set(input.id, input);
            return ok(input);
          }),
        ),
        delete: vi.fn(async ({ id }: { id: string }) =>
          track(`word.delete ${store.words.get(id)?.term ?? id}`, () => {
            if (!store.words.has(id)) {
              return {
                data: null,
                errors: [{ message: 'The conditional request failed', errorType: 'DynamoDB:ConditionalCheckFailedException' }],
              };
            }
            store.words.delete(id);
            return ok({ id });
          }),
        ),
      },
    },
  };
  return { client, store };
});

vi.mock('aws-amplify/data', () => ({ generateClient: () => client }));
// No teacher signed in: every call goes out as a guest (identity pool).
vi.mock('aws-amplify/auth', () => ({
  fetchAuthSession: vi.fn(async () => ({ tokens: undefined })),
  signIn: vi.fn(),
  confirmSignIn: vi.fn(),
  signOut: vi.fn(),
}));

import { useWordSets } from '../app/composables/useWordSets';

const failure = (message: string): Result => ({ data: null, errors: [{ message }] });

function seedSet(id: string, terms: string[]) {
  store.sets.set(id, { id, title: 'Unit cũ', wordCount: terms.length, createdAt: '2026-01-01T00:00:00Z' });
  terms.forEach((term, order) =>
    store.words.set(`old-${term}`, { id: `old-${term}`, wordSetId: id, term, meaning: `nghĩa ${term}`, order }),
  );
}

const termsOf = (setId: string) =>
  [...store.words.values()]
    .filter((w) => w.wordSetId === setId)
    .sort((a, b) => a.order - b.order)
    .map((w) => w.term);

const many = (n: number) => Array.from({ length: n }, (_, i) => ({ term: `word${i}`, meaning: `nghĩa ${i}` }));

beforeEach(() => {
  store.sets.clear();
  store.words.clear();
  store.log.length = 0;
  store.inFlight = 0;
  store.maxInFlight = 0;
  vi.clearAllMocks();
});

describe('createWordSet', () => {
  it('saves the set and every word, at most 10 requests at a time', async () => {
    const { createWordSet } = useWordSets();
    const created = await createWordSet('Unit 1', many(64));

    expect(store.sets.get(created.id)?.wordCount).toBe(64);
    expect(termsOf(created.id)).toHaveLength(64);
    expect(store.maxInFlight).toBeLessThanOrEqual(10);
  });

  it('rolls back the words and the set when a word fails', async () => {
    client.models.Word.create.mockImplementationOnce(async () => failure('boom'));
    const { createWordSet } = useWordSets();

    await expect(createWordSet('Unit 2', many(15))).rejects.toThrow(/Không lưu được 1\/15 từ.*chưa được tạo/);
    expect(store.sets.size).toBe(0);
    expect(store.words.size).toBe(0);
  });

  it('tells the user when the rollback itself could not finish', async () => {
    client.models.Word.create.mockImplementationOnce(async () => failure('boom'));
    client.models.WordSet.delete.mockImplementationOnce(async () => failure('offline'));
    const { createWordSet } = useWordSets();

    await expect(createWordSet('Unit 3', many(3))).rejects.toThrow(/chưa dọn được/);
  });
});

describe('updateWordSet', () => {
  it('writes all new words before deleting any old one', async () => {
    seedSet('s1', ['cat', 'dog']);
    const { updateWordSet } = useWordSets();

    await updateWordSet('s1', 'Unit mới', [
      { term: 'bird', meaning: 'chim' },
      { term: 'fish', meaning: 'cá' },
      { term: 'cow', meaning: 'bò' },
    ]);

    expect(termsOf('s1')).toEqual(['bird', 'fish', 'cow']);
    expect(store.sets.get('s1')).toMatchObject({ title: 'Unit mới', wordCount: 3 });
    const lastCreate = Math.max(...['bird', 'fish', 'cow'].map((t) => store.log.indexOf(`word.create ${t}`)));
    const firstOldDelete = Math.min(...['cat', 'dog'].map((t) => store.log.indexOf(`word.delete ${t}`)));
    expect(lastCreate).toBeLessThan(firstOldDelete);
  });

  it('keeps the old lesson untouched when a new word fails to save', async () => {
    seedSet('s1', ['cat', 'dog']);
    client.models.Word.create.mockImplementationOnce(async () => failure('boom'));
    const { updateWordSet } = useWordSets();

    await expect(
      updateWordSet('s1', 'Unit mới', [
        { term: 'bird', meaning: 'chim' },
        { term: 'fish', meaning: 'cá' },
      ]),
    ).rejects.toThrow(/giữ nguyên như cũ/);

    expect(termsOf('s1')).toEqual(['cat', 'dog']);
    expect(store.sets.get('s1')).toMatchObject({ title: 'Unit cũ', wordCount: 2 });
    expect(client.models.WordSet.update).not.toHaveBeenCalled();
  });

  it('keeps the old lesson when the set update fails', async () => {
    seedSet('s1', ['cat']);
    client.models.WordSet.update.mockImplementationOnce(async () => failure('denied'));
    const { updateWordSet } = useWordSets();

    await expect(updateWordSet('s1', 'Unit mới', [{ term: 'bird', meaning: 'chim' }])).rejects.toThrow(
      /giữ nguyên như cũ/,
    );
    expect(termsOf('s1')).toEqual(['cat']);
  });

  it('reports leftover old words, and saving again cleans them up', async () => {
    seedSet('s1', ['cat', 'dog']);
    const realDelete = client.models.Word.delete.getMockImplementation()!;
    client.models.Word.delete.mockImplementation(async ({ id }: { id: string }) =>
      id === 'old-dog' ? failure('boom') : realDelete({ id }),
    );
    const { updateWordSet } = useWordSets();
    const newWords = [{ term: 'bird', meaning: 'chim' }];

    await expect(updateWordSet('s1', 'Unit mới', newWords)).rejects.toThrow(/còn 1 từ cũ chưa xoá được/);
    expect(termsOf('s1')).toContain('dog'); // never empty: new + leftover

    client.models.Word.delete.mockImplementation(realDelete);
    await updateWordSet('s1', 'Unit mới', newWords);
    expect(termsOf('s1')).toEqual(['bird']);
  });
});

describe('deleteWordSet', () => {
  it('deletes the words, then the set', async () => {
    seedSet('s1', ['cat', 'dog']);
    const { deleteWordSet } = useWordSets();
    await deleteWordSet('s1');
    expect(store.words.size).toBe(0);
    expect(store.sets.size).toBe(0);
  });

  it('keeps the set when a word cannot be deleted, so no word is orphaned', async () => {
    seedSet('s1', ['cat', 'dog']);
    client.models.Word.delete.mockImplementationOnce(async () => failure('boom'));
    const { deleteWordSet } = useWordSets();

    await expect(deleteWordSet('s1')).rejects.toThrow(/Không xoá được 1\/2 từ.*chưa bị xoá/);
    expect(store.sets.has('s1')).toBe(true);
    expect(client.models.WordSet.delete).not.toHaveBeenCalled();
  });

  it('treats a word that is already gone as deleted', async () => {
    seedSet('s1', ['cat']);
    client.graphql.mockResolvedValueOnce({
      data: { getWordSet: { id: 's1', words: { items: [...store.words.values(), { id: 'ghost' }], nextToken: null } } },
    });
    const { deleteWordSet } = useWordSets();
    await deleteWordSet('s1');
    expect(store.sets.size).toBe(0);
  });
});

describe('listWordSets', () => {
  it('follows nextToken across pages, newest first', async () => {
    client.models.WordSet.list
      .mockResolvedValueOnce({ data: [{ id: 'a', createdAt: '2026-01-01' }], nextToken: 't1' })
      .mockResolvedValueOnce({ data: [{ id: 'b', createdAt: '2026-03-01' }], nextToken: 't2' })
      .mockResolvedValueOnce({ data: [{ id: 'c', createdAt: '2026-02-01' }], nextToken: null });
    const { listWordSets } = useWordSets();

    const sets = await listWordSets();
    expect(sets.map((s) => s.id)).toEqual(['b', 'c', 'a']);
    expect(client.models.WordSet.list).toHaveBeenCalledTimes(3);
    expect(client.models.WordSet.list.mock.calls[2]![0]).toMatchObject({ nextToken: 't2' });
  });
});
