/**
 * Who sees which folder (round 9, resource.ts note ◊◊). One set of rules for
 * every place lessons are listed or picked: home page, /folder/[id], the
 * battle / word chain / assignment pickers, the review queues and the
 * offline copy.
 *
 * - A folder with no class is a COMMUNITY folder: everyone sees it.
 * - A folder given to one or more classes is a CLASS folder: seen by
 *   students who joined one of those classes (the `classes` of their device
 *   profile) and by the teachers of those classes. Leaving the class hides
 *   it again.
 * - Admins see every folder.
 * - A lesson in no folder (or in a folder that no longer exists) is community.
 *
 * This is a filter in the app, NOT access control: Folder, WordSet and Word
 * stay readable by every guest through the API.
 */
import { groupByFolder, sortFolders, type FolderLike, type LessonLike } from './folders';

export interface ClassFolderLike extends FolderLike {
  /** the classes this folder is for; empty / missing = community */
  classIds?: ReadonlyArray<string | null> | null;
}

export interface Viewer {
  admin: boolean;
  /** classes joined on this device + (teachers) classes they own */
  classIds: readonly string[];
}

export const GUEST_VIEWER: Viewer = { admin: false, classIds: [] };

/** A viewer from what the app knows: the device profile's classes and, for a teacher, their own classes. */
export function viewerOf(input: { profileClassIds?: readonly string[]; ownClassIds?: readonly string[]; admin?: boolean }): Viewer {
  const ids = new Set<string>();
  for (const id of [...(input.profileClassIds ?? []), ...(input.ownClassIds ?? [])]) if (id) ids.add(id);
  return { admin: !!input.admin, classIds: [...ids] };
}

/** The folder's classes, cleaned (no empty or repeated ids). */
export function folderClassIds(folder: ClassFolderLike): string[] {
  const out: string[] = [];
  for (const id of folder.classIds ?? []) if (id && !out.includes(id)) out.push(id);
  return out;
}

export const isCommunityFolder = (folder: ClassFolderLike) => folderClassIds(folder).length === 0;

export function canSeeFolder(folder: ClassFolderLike, viewer: Viewer): boolean {
  if (viewer.admin) return true;
  const ids = folderClassIds(folder);
  return ids.length === 0 || ids.some((id) => viewer.classIds.includes(id));
}

export function visibleFolders<F extends ClassFolderLike>(folders: readonly F[], viewer: Viewer): F[] {
  return folders.filter((f) => canSeeFolder(f, viewer));
}

/**
 * May this viewer see this lesson in a list?
 * `folders` = every folder, or null when they could not be read: then a
 * filed lesson is hidden, since its folder might be a class folder.
 */
export function isLessonVisible<F extends ClassFolderLike>(lesson: LessonLike, folders: readonly F[] | null, viewer: Viewer): boolean {
  if (!lesson.folderId) return true;
  if (!folders) return viewer.admin;
  const folder = folders.find((f) => f.id === lesson.folderId);
  // the folder was deleted: the lesson counts as unfiled (community)
  if (!folder) return true;
  return canSeeFolder(folder, viewer);
}

export function visibleLessons<L extends LessonLike, F extends ClassFolderLike>(lessons: readonly L[], folders: readonly F[] | null, viewer: Viewer): L[] {
  return lessons.filter((l) => isLessonVisible(l, folders, viewer));
}

export interface FolderGroup<F, L> {
  folder: F;
  lessons: L[];
}

export interface HomeSections<F, L> {
  /** "Thư mục của lớp bạn": one group per class of the viewer that has folders (a shared folder shows under each) */
  classes: Array<{ classId: string; className: string; folders: Array<FolderGroup<F, L>> }>;
  /** admins: class folders of classes they are not in */
  otherClasses: Array<FolderGroup<F, L>>;
  /** "Cộng đồng": community folders, then lessons in no folder */
  community: { folders: Array<FolderGroup<F, L>>; unfiled: L[] };
}

/**
 * The home page's sections. `classes` = the viewer's classes in display
 * order with their names (profile order for a student, the teacher's own
 * classes after). `folders` null = could not be read (only unfiled lessons).
 */
export function homeSections<F extends ClassFolderLike, L extends LessonLike>(
  lessons: readonly L[],
  folders: readonly F[] | null,
  viewer: Viewer,
  classes: ReadonlyArray<{ classId: string; className: string }>,
): HomeSections<F, L> {
  const seen = visibleFolders(folders ?? [], viewer);
  const grouped = groupByFolder(visibleLessons(lessons, folders, viewer), seen);
  const groupOf = new Map(grouped.folders.map((g) => [g.folder.id, g]));
  const sections: HomeSections<F, L>['classes'] = [];
  const placed = new Set<string>();
  const done = new Set<string>();
  for (const c of classes) {
    if (done.has(c.classId)) continue;
    done.add(c.classId);
    const list = sortFolders(seen.filter((f) => folderClassIds(f).includes(c.classId))).map((f) => groupOf.get(f.id)!);
    if (!list.length) continue;
    for (const g of list) placed.add(g.folder.id);
    sections.push({ classId: c.classId, className: c.className, folders: list });
  }
  const community = grouped.folders.filter((g) => isCommunityFolder(g.folder));
  const otherClasses = grouped.folders.filter((g) => !isCommunityFolder(g.folder) && !placed.has(g.folder.id));
  return { classes: sections, otherClasses, community: { folders: community, unfiled: grouped.unfiled } };
}

/** "9A1, 9A2" for a folder's classes (unknown ids are left out). */
export function classNamesOf(folder: ClassFolderLike, names: ReadonlyMap<string, string>): string {
  return folderClassIds(folder)
    .map((id) => names.get(id))
    .filter((n): n is string => !!n)
    .join(', ');
}

/** The label on a folder in the teacher's manager: "Cộng đồng" or "Lớp: 9A1, 9A2". */
export function folderAudienceLabel(folder: ClassFolderLike, names: ReadonlyMap<string, string>): string {
  const ids = folderClassIds(folder);
  if (!ids.length) return 'Cộng đồng';
  const known = ids.map((id) => names.get(id)).filter((n): n is string => !!n);
  const unknown = ids.length - known.length;
  if (!known.length) return `Lớp: ${ids.length} lớp`;
  return unknown > 0 ? `Lớp: ${known.join(', ')} (+${unknown} lớp khác)` : `Lớp: ${known.join(', ')}`;
}

/**
 * The class list a teacher's checkboxes produce for setFolderClasses: their
 * choice among the classes they may change. (The server keeps the classes of
 * other teachers; an admin's list is the whole new list.)
 */
export function requestedClassIds(folder: ClassFolderLike, editable: readonly string[], picked: readonly string[], admin: boolean): string[] {
  const chosen = picked.filter((id) => editable.includes(id));
  if (!admin) return [...new Set(chosen)];
  // an admin sends every class: keep the ones they cannot see in the list (none, normally)
  const kept = folderClassIds(folder).filter((id) => !editable.includes(id));
  return [...new Set([...kept, ...chosen])];
}
