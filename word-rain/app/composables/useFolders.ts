import { generateClient } from 'aws-amplify/data';
import type { Schema } from '../../amplify/data/resource';
import { newRecordId, runInBatches, runOne, summarizeFailures, type MutationResult } from '../utils/mutationBatch';
import { browserStore, readJson, writeJson } from '../utils/localStore';
import { isOffline } from '../utils/lessonCache';
import { dataAuth, useTeacher } from './useTeacher';

/**
 * Lesson folders (Folder model, see amplify/data/resource.ts (◊)). Plain
 * GraphQL like the other newer models, so it does not depend on the model
 * introspection in amplify_outputs.json. Every list follows nextToken to the
 * end. Students read; teachers/admins create, rename, reorder and delete.
 * Filing a lesson goes through setLessonFolder (teachers/admins).
 */
const client = generateClient<Schema>();

export interface Folder {
  id: string;
  title: string;
  order?: number | null;
  description?: string | null;
  color?: string | null;
  createdAt?: string | null;
  /** round 9: the classes this folder is for; empty / missing = community (utils/folderAccess.ts) */
  classIds?: Array<string | null> | null;
  /** (audit 1.4) the teacher who owns it (sub); none = only admins change it */
  owner?: string | null;
  /** (audit 1.4) the owner's email: read by the owner and admins only */
  ownerEmail?: string | null;
}
export interface FolderLesson {
  id: string;
  title: string;
  wordCount?: number | null;
  folderId?: string | null;
  createdAt?: string | null;
  /** round 8: pending / approved / rejected; none = approved */
  status?: string | null;
}

const FIELDS = 'id title order description color createdAt classIds owner';
/** admins also read whose folder it is (ownerEmail: the owner and admins only, others get an error) */
const ADMIN_FIELDS = `${FIELDS} ownerEmail`;
const LESSON_FIELDS = 'id title wordCount folderId createdAt status';

const listQuery = (fields: string) => /* GraphQL */ `
  query ListFolders($limit: Int, $nextToken: String) {
    listFolders(limit: $limit, nextToken: $nextToken) {
      items { ${fields} }
      nextToken
    }
  }
`;
const LIST = listQuery(FIELDS);
const ADMIN_LIST = listQuery(ADMIN_FIELDS);
// Goes through the Folder.wordSets relationship: a Query on the GSI the
// hasMany creates on WordSet.folderId, so only this folder's lessons are read.
const FOLDER_WITH_LESSONS = /* GraphQL */ `
  query FolderWithLessons($id: ID!, $limit: Int, $nextToken: String) {
    getFolder(id: $id) {
      ${FIELDS}
      wordSets(limit: $limit, nextToken: $nextToken) {
        items { ${LESSON_FIELDS} }
        nextToken
      }
    }
  }
`;
const CREATE = /* GraphQL */ `
  mutation CreateFolder($input: CreateFolderInput!) {
    createFolder(input: $input) { ${FIELDS} }
  }
`;
const UPDATE = /* GraphQL */ `
  mutation UpdateFolder($input: UpdateFolderInput!) {
    updateFolder(input: $input) { ${FIELDS} }
  }
`;
const DELETE = /* GraphQL */ `
  mutation DeleteFolder($input: DeleteFolderInput!) {
    deleteFolder(input: $input) { id }
  }
`;
// round 8: lessons change only through server mutations (teachers/admins here)
const FILE_LESSON = /* GraphQL */ `
  mutation FileLesson($id: ID!, $folderId: ID) {
    setLessonFolder(id: $id, folderId: $folderId) { id folderId }
  }
`;
// round 9: the only way to change Folder.classIds (a teacher: own classes only)
const SET_CLASSES = /* GraphQL */ `
  mutation SetFolderClasses($folderId: ID!, $classIds: [ID]!) {
    setFolderClasses(folderId: $folderId, classIds: $classIds) { id classIds }
  }
`;

function messageOf(e: unknown): string {
  const errs = (e as { errors?: { message: string }[] })?.errors;
  if (Array.isArray(errs) && errs.length) return errs.map((x) => x.message).join(', ');
  return (e as Error)?.message ?? String(e);
}

async function gql<T>(query: string, variables: object): Promise<T> {
  const auth = await dataAuth();
  try {
    const res = (await client.graphql({ query, variables: variables as never, ...auth })) as { data: T };
    return res.data;
  } catch (e) {
    throw new Error(messageOf(e));
  }
}

/** A mutation as runOne/runInBatches expect it (errors in the result, retried on throttling). */
async function mutation(query: string, variables: object): Promise<MutationResult> {
  const auth = await dataAuth();
  try {
    return (await client.graphql({ query, variables: variables as never, ...auth })) as unknown as MutationResult;
  } catch (e) {
    const errors = (e as { errors?: { message: string; errorType?: string }[] })?.errors;
    if (errors) return { data: null, errors } as MutationResult;
    throw e;
  }
}

const CACHE_KEY = 'wordrain:folders';

export function useFolders() {
  /**
   * Every folder (unsorted: see sortFolders). Offline: the copy from the last
   * visit, or none. Throws when they cannot be read: callers then pass null
   * to utils/folderAccess, which hides filed lessons (they might be in a
   * class folder).
   */
  async function listFolders(): Promise<Folder[]> {
    try {
      const all: Folder[] = [];
      let nextToken: string | null = null;
      const query = useTeacher().isAdmin.value ? ADMIN_LIST : LIST;
      do {
        const data: { listFolders: { items: Folder[]; nextToken: string | null } } = await gql(query, { limit: 1000, nextToken });
        all.push(...data.listFolders.items);
        nextToken = data.listFolders.nextToken;
      } while (nextToken);
      writeJson(browserStore(), CACHE_KEY, all);
      return all;
    } catch (e) {
      if (isOffline()) return readJson<Folder[]>(browserStore(), CACHE_KEY, []);
      throw e;
    }
  }

  /** A folder and all its lessons (newest first). Null when the folder does not exist. */
  async function getFolderWithLessons(id: string): Promise<{ folder: Folder; lessons: FolderLesson[] } | null> {
    let folder: Folder | null = null;
    const lessons: FolderLesson[] = [];
    let nextToken: string | null = null;
    do {
      const data: { getFolder: (Folder & { wordSets: { items: FolderLesson[]; nextToken: string | null } | null }) | null } = await gql(
        FOLDER_WITH_LESSONS,
        { id, limit: 1000, nextToken },
      );
      if (!data.getFolder) return null;
      const { wordSets, ...rest } = data.getFolder;
      folder = rest;
      lessons.push(...(wordSets?.items ?? []));
      nextToken = wordSets?.nextToken ?? null;
    } while (nextToken);
    lessons.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
    return { folder: folder!, lessons };
  }

  /**
   * A new folder, owned by the signed-in teacher (audit 1.4). No client id:
   * a teacher may write only some fields, and the id is not one of them
   * (the server makes it). Not retried, so no duplicate.
   */
  async function createFolder(input: { title: string; order: number; description?: string | null; color?: string | null }): Promise<Folder> {
    const title = input.title.trim();
    if (!title) throw new Error('Thư mục cần có tên.');
    const s = useTeacher().session.value;
    const data = await gql<{ createFolder: Folder }>(CREATE, { input: { ...input, title, owner: s?.sub ?? null, ownerEmail: s?.email || null } });
    return data.createFolder;
  }

  /** Admins: give a folder to a teacher (or take it back: null). */
  async function assignFolder(id: string, owner: string | null, ownerEmail: string | null): Promise<Folder> {
    const data = await gql<{ updateFolder: Folder }>(UPDATE, { input: { id, owner, ownerEmail } });
    return data.updateFolder;
  }

  async function updateFolder(input: { id: string; title?: string; order?: number; description?: string | null; color?: string | null }): Promise<Folder> {
    if (input.title !== undefined && !input.title.trim()) throw new Error('Thư mục cần có tên.');
    const data = await gql<{ updateFolder: Folder }>(UPDATE, { input: input.title === undefined ? input : { ...input, title: input.title.trim() } });
    return data.updateFolder;
  }

  /** Put lessons in a folder (null: take them out). Throws with the lessons that failed. */
  async function fileLessons(lessonIds: readonly string[], folderId: string | null) {
    const { failed } = await runInBatches([...lessonIds], (id) => mutation(FILE_LESSON, { id, folderId }));
    if (failed.length) throw new Error(`Không chuyển được ${failed.length}/${lessonIds.length} bài (${summarizeFailures(failed)}). Thử lại nhé.`);
  }

  /**
   * Give a folder to classes (empty: community). A teacher's list is about
   * their own classes only; the server keeps other teachers' classes and
   * returns the folder's whole new list.
   */
  async function setFolderClasses(folderId: string, classIds: readonly string[]): Promise<string[]> {
    const data = await gql<{ setFolderClasses: { classIds?: Array<string | null> | null } | null }>(SET_CLASSES, { folderId, classIds: [...classIds] });
    return (data.setFolderClasses?.classIds ?? []).filter((id): id is string => !!id);
  }

  /**
   * Delete a folder without deleting any lesson: its lessons are taken out
   * first (folderId null), and the folder goes only if that worked. Lessons
   * are re-read from the folder itself, so none is missed.
   */
  async function deleteFolder(id: string) {
    const found = await getFolderWithLessons(id);
    if (found?.lessons.length) await fileLessons(found.lessons.map((l) => l.id), null);
    await runOne(() => mutation(DELETE, { input: { id } }));
  }

  return { listFolders, getFolderWithLessons, createFolder, updateFolder, assignFolder, fileLessons, setFolderClasses, deleteFolder };
}
