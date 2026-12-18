/**
 * Lesson folders (one level: folder → lessons). Pure helpers shared by the
 * home page, the folder page, the teacher's folder manager and every lesson
 * picker (battle, assignments, word chain).
 */
export interface FolderLike {
  id: string;
  title: string;
  order?: number | null;
}
export interface LessonLike {
  id: string;
  title: string;
  folderId?: string | null;
}

export const UNFILED_LABEL = 'Chưa xếp thư mục';

/** Folders in display order: `order`, then title (Vietnamese collation), then id. */
export function sortFolders<F extends FolderLike>(folders: readonly F[]): F[] {
  return [...folders].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.title.localeCompare(b.title, 'vi') || a.id.localeCompare(b.id));
}

export interface Grouped<F, L> {
  folders: Array<{ folder: F; lessons: L[] }>;
  /** lessons with no folder, or whose folder no longer exists */
  unfiled: L[];
}

/** Lessons grouped by folder; each group keeps the lessons' own order (newest first on the home page). */
export function groupByFolder<F extends FolderLike, L extends LessonLike>(lessons: readonly L[], folders: readonly F[]): Grouped<F, L> {
  const byId = new Map<string, L[]>();
  for (const f of folders) byId.set(f.id, []);
  const unfiled: L[] = [];
  for (const l of lessons) {
    const list = l.folderId ? byId.get(l.folderId) : undefined;
    if (list) list.push(l);
    else unfiled.push(l);
  }
  return { folders: sortFolders(folders).map((folder) => ({ folder, lessons: byId.get(folder.id)! })), unfiled };
}

export interface OptionGroup {
  /** null: no heading (there are no folders at all) */
  label: string | null;
  options: Array<{ id: string; title: string }>;
}

/**
 * The groups of a lesson <select>: one <optgroup> per folder that has
 * lessons, then the unfiled ones. With no folders, one group without label.
 */
export function lessonOptionGroups(lessons: readonly LessonLike[], folders: readonly FolderLike[]): OptionGroup[] {
  const g = groupByFolder(lessons, folders);
  const opt = (l: LessonLike) => ({ id: l.id, title: l.title });
  const groups: OptionGroup[] = g.folders.filter((f) => f.lessons.length).map((f) => ({ label: f.folder.title, options: f.lessons.map(opt) }));
  if (g.unfiled.length) groups.push({ label: groups.length ? UNFILED_LABEL : null, options: g.unfiled.map(opt) });
  return groups;
}

/**
 * Move a folder one place up (-1) or down (+1). Returns the `order` writes
 * needed (only folders whose order changes); orders become 0..n-1, which
 * also repairs duplicates left by older writes.
 */
export function moveFolder(folders: readonly FolderLike[], id: string, dir: -1 | 1): Array<{ id: string; order: number }> {
  const list = sortFolders(folders);
  const i = list.findIndex((f) => f.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return [];
  [list[i], list[j]] = [list[j]!, list[i]!];
  return list.map((f, order) => ({ id: f.id, order, before: f.order ?? 0 })).filter((x) => x.order !== x.before).map(({ id, order }) => ({ id, order }));
}

/** `order` for a new folder: after every existing one. */
export function nextFolderOrder(folders: readonly FolderLike[]): number {
  return folders.reduce((m, f) => Math.max(m, (f.order ?? 0) + 1), 0);
}

/** a title as a search key: lower case, no Vietnamese marks (đ → d), spaces squeezed */
export function searchKey(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Option groups keeping only the lessons whose title contains `query`
 * (searchKey on both sides, so "bai doc" finds "Bài đọc"); a folder whose
 * name matches keeps all its lessons. Empty groups are dropped.
 */
export function filterOptionGroups(groups: readonly OptionGroup[], query: string): OptionGroup[] {
  const q = searchKey(query);
  if (!q) return [...groups];
  return groups
    .map((g) => (g.label && searchKey(g.label).includes(q) ? g : { ...g, options: g.options.filter((o) => searchKey(o.title).includes(q)) }))
    .filter((g) => g.options.length);
}
