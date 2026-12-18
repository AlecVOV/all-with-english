import { beforeEach, describe, expect, it, vi } from 'vitest';

/** An in-memory Folder/WordSet backend: pages of 2, like a small AppSync limit. */
const api = vi.hoisted(() => ({
  folders: [] as Array<{ id: string; title: string; order: number }>,
  sets: [] as Array<{ id: string; title: string; folderId: string | null; createdAt: string }>,
  calls: [] as string[],
  failFile: new Set<string>(),
  pageSize: 2,
}));

vi.mock('aws-amplify/data', () => ({
  generateClient: () => ({
    graphql: vi.fn(async (req: { query: string; variables: any }) => {
      const q = req.query;
      const name = q.match(/(query|mutation) (\w+)/)?.[2] ?? '?';
      api.calls.push(name);
      const page = <T>(all: T[]) => {
        const start = req.variables.nextToken ? Number(req.variables.nextToken) : 0;
        return { items: all.slice(start, start + api.pageSize), nextToken: start + api.pageSize < all.length ? String(start + api.pageSize) : null };
      };
      if (name === 'ListFolders') return { data: { listFolders: page(api.folders) } };
      if (name === 'FolderWithLessons') {
        const f = api.folders.find((x) => x.id === req.variables.id);
        return { data: { getFolder: f ? { ...f, wordSets: page(api.sets.filter((s) => s.folderId === f.id)) } : null } };
      }
      if (name === 'CreateFolder') {
        api.folders.push(req.variables.input);
        return { data: { createFolder: req.variables.input } };
      }
      if (name === 'UpdateFolder') {
        const f = api.folders.find((x) => x.id === req.variables.input.id)!;
        Object.assign(f, req.variables.input);
        return { data: { updateFolder: f } };
      }
      if (name === 'FileLesson') {
        const { id, folderId } = req.variables;
        if (api.failFile.has(id)) return { data: null, errors: [{ message: 'Unauthorized', errorType: 'Unauthorized' }] };
        api.sets.find((s) => s.id === id)!.folderId = folderId;
        return { data: { updateWordSet: { id, folderId } } };
      }
      if (name === 'DeleteFolder') {
        api.folders = api.folders.filter((f) => f.id !== req.variables.input.id);
        return { data: { deleteFolder: { id: req.variables.input.id } } };
      }
      throw new Error('unexpected ' + name);
    }),
  }),
}));
vi.mock('aws-amplify/auth', () => ({ fetchAuthSession: vi.fn(async () => ({ tokens: undefined })), signIn: vi.fn(), confirmSignIn: vi.fn(), signOut: vi.fn() }));

import { useFolders } from '../app/composables/useFolders';
import { groupByFolder, lessonOptionGroups, moveFolder, nextFolderOrder, sortFolders, UNFILED_LABEL } from '../app/utils/folders';

const lesson = (id: string, folderId: string | null = null, createdAt = '2026-12-01') => ({ id, title: `Bài ${id}`, folderId, createdAt });

beforeEach(() => {
  api.folders = [];
  api.sets = [];
  api.calls = [];
  api.failFile = new Set();
});

describe('grouping lessons by folder', () => {
  const folders = [
    { id: 'b', title: 'IELTS', order: 1 },
    { id: 'a', title: 'Từ vựng lớp 9', order: 0 },
  ];

  it('orders folders by `order`, keeps each folder’s lessons in their own order', () => {
    const g = groupByFolder([lesson('1', 'a'), lesson('2'), lesson('3', 'b'), lesson('4', 'a')], folders);
    expect(g.folders.map((f) => f.folder.id)).toEqual(['a', 'b']);
    expect(g.folders[0]!.lessons.map((l) => l.id)).toEqual(['1', '4']);
    expect(g.unfiled.map((l) => l.id)).toEqual(['2']);
  });

  it('old lessons (no folderId) and lessons of a deleted folder are unfiled', () => {
    const g = groupByFolder([lesson('1'), lesson('2', 'gone')], folders);
    expect(g.unfiled.map((l) => l.id)).toEqual(['1', '2']);
    expect(g.folders.every((f) => f.lessons.length === 0)).toBe(true);
  });

  it('lesson pickers: one group per non-empty folder, unfiled last; no label without folders', () => {
    const groups = lessonOptionGroups([lesson('1', 'b'), lesson('2')], folders);
    expect(groups.map((g) => g.label)).toEqual(['IELTS', UNFILED_LABEL]);
    expect(lessonOptionGroups([lesson('1'), lesson('2')], []).map((g) => g.label)).toEqual([null]);
  });

  it('sorts equal orders by title', () => {
    expect(sortFolders([{ id: 'x', title: 'Lớp 7', order: 0 }, { id: 'y', title: 'Lớp 6', order: 0 }]).map((f) => f.id)).toEqual(['y', 'x']);
  });
});

describe('reordering folders', () => {
  const folders = [
    { id: 'a', title: 'A', order: 0 },
    { id: 'b', title: 'B', order: 1 },
    { id: 'c', title: 'C', order: 2 },
  ];

  it('swaps a folder with its neighbour, writing only what changes', () => {
    expect(moveFolder(folders, 'c', -1)).toEqual([
      { id: 'c', order: 1 },
      { id: 'b', order: 2 },
    ]);
  });

  it('does nothing past either end', () => {
    expect(moveFolder(folders, 'a', -1)).toEqual([]);
    expect(moveFolder(folders, 'c', 1)).toEqual([]);
  });

  it('repairs duplicate orders while moving', () => {
    const dup = [
      { id: 'a', title: 'A', order: 0 },
      { id: 'b', title: 'B', order: 0 },
      { id: 'c', title: 'C', order: 0 },
    ];
    // by title: a, b, c; a moves down → b 0, a 1, c 2 (b keeps 0, so it is not written)
    expect(moveFolder(dup, 'a', 1)).toEqual([
      { id: 'a', order: 1 },
      { id: 'c', order: 2 },
    ]);
  });

  it('a new folder goes last', () => {
    expect(nextFolderOrder(folders)).toBe(3);
    expect(nextFolderOrder([])).toBe(0);
  });
});

describe('useFolders', () => {
  it('reads every page of folders and of a folder’s lessons', async () => {
    api.folders = [1, 2, 3, 4, 5].map((n) => ({ id: `f${n}`, title: `F${n}`, order: n }));
    api.sets = [lesson('1', 'f1', '2026-12-01'), lesson('2', 'f1', '2026-12-03'), lesson('3', 'f1', '2026-12-02'), lesson('4', 'f2')];
    const { listFolders, getFolderWithLessons } = useFolders();
    expect((await listFolders()).map((f) => f.id)).toEqual(['f1', 'f2', 'f3', 'f4', 'f5']);
    const got = await getFolderWithLessons('f1');
    expect(got?.lessons.map((l) => l.id)).toEqual(['2', '3', '1']); // newest first, across 2 pages
    expect(await getFolderWithLessons('nope')).toBeNull();
  });

  it('deleting a folder takes its lessons out first and never deletes a lesson', async () => {
    api.folders = [{ id: 'f1', title: 'Lớp 9', order: 0 }];
    api.sets = [lesson('1', 'f1'), lesson('2', 'f1'), lesson('3', 'f1'), lesson('4')];
    await useFolders().deleteFolder('f1');
    expect(api.folders).toEqual([]);
    expect(api.sets).toHaveLength(4);
    expect(api.sets.every((s) => s.folderId === null)).toBe(true);
  });

  it('keeps the folder when a lesson could not be taken out', async () => {
    api.folders = [{ id: 'f1', title: 'Lớp 9', order: 0 }];
    api.sets = [lesson('1', 'f1'), lesson('2', 'f1')];
    api.failFile.add('2');
    await expect(useFolders().deleteFolder('f1')).rejects.toThrow(/1\/2/);
    expect(api.folders).toHaveLength(1);
    expect(api.calls).not.toContain('DeleteFolder');
  });

  it('files several lessons at once, and refuses an empty folder name', async () => {
    api.sets = [lesson('1'), lesson('2')];
    const f = useFolders();
    await f.fileLessons(['1', '2'], 'f9');
    expect(api.sets.map((s) => s.folderId)).toEqual(['f9', 'f9']);
    await expect(f.createFolder({ title: '   ', order: 0 })).rejects.toThrow(/tên/);
    const made = await f.createFolder({ title: ' Lớp 9 ', order: 0 });
    expect(made.title).toBe('Lớp 9');
  });
});

describe('lesson search (battle lesson checkboxes)', async () => {
  const { filterOptionGroups, searchKey } = await import('../app/utils/folders');
  const groups = [
    { label: 'Lớp 9', options: [{ id: '1', title: 'Unit 9' }, { id: '2', title: 'Unit 11' }] },
    { label: 'Bài đọc', options: [{ id: '3', title: 'Môi trường' }] },
    { label: 'Chưa xếp thư mục', options: [{ id: '4', title: 'Đề ôn tập' }] },
  ];

  it('matches without marks or case', () => {
    expect(searchKey('  Đề ÔN   tập ')).toBe('de on tap');
    expect(filterOptionGroups(groups, 'de on').map((g) => g.options.map((o) => o.id))).toEqual([['4']]);
    expect(filterOptionGroups(groups, 'UNIT 1').map((g) => g.options.map((o) => o.id))).toEqual([['2']]);
  });

  it('a matching folder keeps all its lessons; an empty query keeps everything', () => {
    expect(filterOptionGroups(groups, 'bai doc')).toEqual([groups[1]]);
    expect(filterOptionGroups(groups, '  ')).toEqual(groups);
    expect(filterOptionGroups(groups, 'zzz')).toEqual([]);
  });
});
