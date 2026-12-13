import { describe, expect, it } from 'vitest';
import {
  canSeeFolder,
  folderAudienceLabel,
  folderClassIds,
  GUEST_VIEWER,
  homeSections,
  isLessonVisible,
  requestedClassIds,
  viewerOf,
  visibleFolders,
  visibleLessons,
} from '../app/utils/folderAccess';
import { lessonOptionGroups } from '../app/utils/folders';
import { emptyProfile, addClass, removeClass } from '../app/utils/profile';
import { loadList, saveList } from '../app/utils/lessonCache';

function memoryStore() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}

const folders = [
  { id: 'fc', title: 'Cộng đồng', order: 0 },
  { id: 'fe', title: 'Trống', order: 1, classIds: [] as string[] },
  { id: 'f9a1', title: 'Riêng 9A1', order: 2, classIds: ['9a1'] },
  { id: 'fshared', title: 'Chung 9A1 + 9A2', order: 3, classIds: ['9a1', '9a2'] },
  { id: 'f9b', title: 'Lớp 9B', order: 4, classIds: ['9b'] },
];
const lessons = [
  { id: 'L0', title: 'Không thư mục' },
  { id: 'Lc', title: 'Bài cộng đồng', folderId: 'fc' },
  { id: 'L1', title: 'Bài 9A1', folderId: 'f9a1' },
  { id: 'Ls', title: 'Bài chung', folderId: 'fshared' },
  { id: 'Lb', title: 'Bài 9B', folderId: 'f9b' },
  { id: 'Lgone', title: 'Thư mục đã xoá', folderId: 'deleted' },
];
const ids = (xs: Array<{ id: string }>) => xs.map((x) => x.id);

describe('who sees which folder', () => {
  it('no class: community folders and unfiled lessons only', () => {
    expect(ids(visibleFolders(folders, GUEST_VIEWER))).toEqual(['fc', 'fe']);
    expect(ids(visibleLessons(lessons, folders, GUEST_VIEWER))).toEqual(['L0', 'Lc', 'Lgone']);
  });

  it('one class: its own folders and the shared one, not another class’s', () => {
    const v = viewerOf({ profileClassIds: ['9a1'] });
    expect(ids(visibleFolders(folders, v))).toEqual(['fc', 'fe', 'f9a1', 'fshared']);
    expect(ids(visibleLessons(lessons, folders, v))).toEqual(['L0', 'Lc', 'L1', 'Ls', 'Lgone']);
  });

  it('a folder shared by several classes is seen from each of them', () => {
    expect(canSeeFolder(folders[3]!, viewerOf({ profileClassIds: ['9a2'] }))).toBe(true);
    expect(canSeeFolder(folders[2]!, viewerOf({ profileClassIds: ['9a2'] }))).toBe(false);
  });

  it('several classes: the union', () => {
    const v = viewerOf({ profileClassIds: ['9a2', '9b'] });
    expect(ids(visibleFolders(folders, v))).toEqual(['fc', 'fe', 'fshared', 'f9b']);
  });

  it('leaving a class hides its folders again (from the device profile)', () => {
    let p = addClass(emptyProfile(), { code: 'AAAAAA', classId: '9a1', className: '9A1', teacher: 't' });
    expect(isLessonVisible(lessons[2]!, folders, viewerOf({ profileClassIds: p.classes.map((c) => c.classId) }))).toBe(true);
    p = removeClass(p, '9a1');
    expect(isLessonVisible(lessons[2]!, folders, viewerOf({ profileClassIds: p.classes.map((c) => c.classId) }))).toBe(false);
  });

  it('a teacher: community + the folders of classes they own (and of classes joined as a student)', () => {
    const v = viewerOf({ ownClassIds: ['9b'], profileClassIds: [] });
    expect(ids(visibleFolders(folders, v))).toEqual(['fc', 'fe', 'f9b']);
    expect(ids(visibleFolders(folders, viewerOf({ ownClassIds: ['9a2'], profileClassIds: ['9a2'] })))).toEqual(['fc', 'fe', 'fshared']);
  });

  it('an admin sees everything', () => {
    const v = viewerOf({ admin: true });
    expect(ids(visibleFolders(folders, v))).toHaveLength(folders.length);
    expect(ids(visibleLessons(lessons, folders, v))).toHaveLength(lessons.length);
  });

  it('folders not readable: filed lessons are hidden (they might be in a class folder)', () => {
    expect(ids(visibleLessons(lessons, null, viewerOf({ profileClassIds: ['9a1'] })))).toEqual(['L0']);
    expect(visibleLessons(lessons, null, viewerOf({ admin: true }))).toHaveLength(lessons.length);
  });

  it('cleans class lists (null, empty, repeated)', () => {
    expect(folderClassIds({ id: 'x', title: 'x', classIds: ['a', null, '', 'a', 'b'] })).toEqual(['a', 'b']);
    expect(canSeeFolder({ id: 'x', title: 'x', classIds: [null, ''] }, GUEST_VIEWER)).toBe(true);
  });
});

describe('the same filter in every lesson picker', () => {
  it('battle / chain / assignment options leave out other classes’ lessons', () => {
    const v = viewerOf({ profileClassIds: ['9b'] });
    const groups = lessonOptionGroups(visibleLessons(lessons, folders, v), visibleFolders(folders, v));
    const all = groups.flatMap((g) => g.options.map((o) => o.id));
    expect(all.sort()).toEqual(['L0', 'Lb', 'Lc', 'Lgone']);
    expect(groups.map((g) => g.label)).not.toContain('Riêng 9A1');
  });

  it('the offline copy is filtered the same way once read back', () => {
    const store = memoryStore();
    saveList(store, lessons);
    const back = loadList(store)!;
    expect(ids(visibleLessons(back, folders, GUEST_VIEWER))).toEqual(['L0', 'Lc', 'Lgone']);
  });
});

describe('home page sections', () => {
  it('class folders above community, grouped by class, class lessons kept out of community', () => {
    const v = viewerOf({ profileClassIds: ['9a1', '9a2'] });
    const s = homeSections(lessons, folders, v, [
      { classId: '9a1', className: '9A1' },
      { classId: '9a2', className: '9A2' },
    ]);
    expect(s.classes.map((c) => [c.className, ids(c.folders.map((g) => g.folder))])).toEqual([
      ['9A1', ['f9a1', 'fshared']],
      ['9A2', ['fshared']],
    ]);
    expect(ids(s.community.folders.map((g) => g.folder))).toEqual(['fc', 'fe']);
    expect(ids(s.community.unfiled)).toEqual(['L0', 'Lgone']);
    expect(s.classes[0]!.folders[0]!.lessons.map((l) => l.id)).toEqual(['L1']);
    expect(s.otherClasses).toEqual([]);
  });

  it('a class with no folder of its own gets no heading; an admin sees other classes apart', () => {
    const s = homeSections(lessons, folders, viewerOf({ admin: true, ownClassIds: ['9b'] }), [{ classId: '9b', className: '9B' }, { classId: 'x', className: 'X' }]);
    expect(s.classes.map((c) => c.classId)).toEqual(['9b']);
    expect(ids(s.otherClasses.map((g) => g.folder))).toEqual(['f9a1', 'fshared']);
  });

  it('no folders could be read: only lessons in no folder', () => {
    const s = homeSections(lessons, null, GUEST_VIEWER, []);
    expect(s.classes).toEqual([]);
    expect(ids(s.community.unfiled)).toEqual(['L0']);
  });
});

describe('teacher tools', () => {
  const names = new Map([
    ['9a1', '9A1'],
    ['9a2', '9A2'],
  ]);
  it('labels a folder', () => {
    expect(folderAudienceLabel(folders[0]!, names)).toBe('Cộng đồng');
    expect(folderAudienceLabel(folders[3]!, names)).toBe('Lớp: 9A1, 9A2');
    expect(folderAudienceLabel(folders[4]!, names)).toBe('Lớp: 1 lớp');
    expect(folderAudienceLabel({ id: 'm', title: 'm', classIds: ['9a1', '9b'] }, names)).toBe('Lớp: 9A1 (+1 lớp khác)');
  });

  it('a teacher sends only their own classes; an admin the whole list', () => {
    const f = { id: 'f', title: 'f', classIds: ['9b', '9a1'] };
    expect(requestedClassIds(f, ['9a1', '9a2'], ['9a2', '9b'], false)).toEqual(['9a2']);
    expect(requestedClassIds(f, ['9a1', '9a2', '9b'], ['9a2'], true)).toEqual(['9a2']);
    // an admin whose list somehow lacks a class keeps it
    expect(requestedClassIds(f, ['9a1'], [], true)).toEqual(['9b']);
  });
});
