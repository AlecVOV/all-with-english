import { generateClient } from 'aws-amplify/data';
import type { Schema } from '../../amplify/data/resource';
import { newRecordId, runOne, type MutationResult } from '../utils/mutationBatch';
import { dataAuth, lessonAuth } from './useTeacher';
import { ref } from 'vue';
import { isDeleted, isInReview } from '../utils/lessonDiff';
import { browserStore } from '../utils/localStore';
import { isOffline, loadLesson, loadList, saveLesson, saveList } from '../utils/lessonCache';
import { isApproved, lessonSizeProblem, lessonStatus, parseItems, type LessonItem, type LessonStatus } from '../utils/lessonDiff';

/** The page shows lessons from this browser's offline copy (no connection). */
export const usingOfflineCopy = ref(false);

/** (audit D2) the lesson exists but was deleted: pages show it as not found */
export class LessonDeletedError extends Error {
  constructor() {
    super('Bài học này đã bị xoá.');
  }
}

/**
 * Lessons (WordSet). Since round 8 the words live in WordSet.items (JSON)
 * and every change goes through a server mutation that also writes a
 * revision (amplify/data/resource.ts, note L); there is no way for the app
 * to change a lesson without it. Lessons saved before round 8 still have
 * their words as Word rows: they are read from there until saved again.
 * Plain GraphQL, so a stale amplify_outputs.json does not matter.
 */
const client = generateClient<Schema>();

export interface Lesson {
  id: string;
  title: string;
  wordCount?: number | null;
  folderId?: string | null;
  createdAt?: string | null;
  /** (audit 1.7) an editor's change waiting for a teacher (the revision id); the words students see are unchanged */
  suggestionId?: string | null;
  suggestedByName?: string | null;
  suggestedAt?: string | null;
  updatedAt?: string | null;
  status?: string | null;
  version?: number | null;
  createdByName?: string | null;
  rejectReason?: string | null;
  reviewedByName?: string | null;
  reviewedAt?: string | null;
}

/** A word as the pages use it (order = position in the lesson). */
export interface LessonWord {
  id: string;
  wordSetId: string;
  term: string;
  meaning: string;
  /** part of speech (round 11), null when the lesson has none */
  pos?: string | null;
  order: number;
}

const FIELDS = 'id title wordCount folderId createdAt updatedAt status version createdByName rejectReason reviewedByName reviewedAt suggestionId suggestedByName suggestedAt';

const LIST = /* GraphQL */ `
  query ListLessons($limit: Int, $nextToken: String) {
    listWordSets(limit: $limit, nextToken: $nextToken) {
      items { ${FIELDS} }
      nextToken
    }
  }
`;
const GET = /* GraphQL */ `
  query GetLesson($id: ID!) {
    getWordSet(id: $id) { ${FIELDS} items }
  }
`;
// Lessons from before round 8: their Word rows, through the WordSet.words
// relationship (a Query on its GSI). Never Word.list({ filter }): a Scan of
// the whole table that returns partial pages.
const WORDS_OF_SET = /* GraphQL */ `
  query WordsOfSet($id: ID!, $limit: Int, $nextToken: String) {
    getWordSet(id: $id) {
      id
      words(limit: $limit, nextToken: $nextToken) {
        items { id wordSetId term meaning pos order }
        nextToken
      }
    }
  }
`;
const CREATE = /* GraphQL */ `
  mutation CreateLesson($id: ID!, $title: String!, $items: AWSJSON!, $folderId: ID, $creatorName: String) {
    createLesson(id: $id, title: $title, items: $items, folderId: $folderId, creatorName: $creatorName) { ${FIELDS} }
  }
`;
const SAVE = /* GraphQL */ `
  mutation SaveLesson($id: ID!, $title: String!, $items: AWSJSON!, $expectedVersion: Int!, $editorName: String) {
    saveLesson(id: $id, title: $title, items: $items, expectedVersion: $expectedVersion, editorName: $editorName) { ${FIELDS} }
  }
`;
const SET_FOLDER = /* GraphQL */ `
  mutation SetLessonFolder($id: ID!, $folderId: ID) {
    setLessonFolder(id: $id, folderId: $folderId) { id folderId }
  }
`;
/** (audit D2) a soft delete: status "deleted" + a revision, undone from the lesson's history */
const DELETE_LESSON = /* GraphQL */ `
  mutation DeleteLesson($id: ID!, $editorName: String) {
    deleteLesson(id: $id, editorName: $editorName) { id status version }
  }
`;

export function graphqlErrorMessage(e: unknown): string {
  const errs = (e as { errors?: { message: string }[] })?.errors;
  if (Array.isArray(errs) && errs.length) return errs.map((x) => x.message).join(', ');
  return (e as Error)?.message ?? String(e);
}

async function query<T>(q: string, variables: object, auth: object): Promise<T> {
  try {
    const res = (await client.graphql({ query: q, variables: variables as never, ...auth })) as { data: T };
    return res.data;
  } catch (e) {
    throw new Error(graphqlErrorMessage(e));
  }
}

/** A mutation as runOne/runInBatches expect it (errors in the result, retried on throttling). */
async function mutation(q: string, variables: object, auth: object): Promise<MutationResult> {
  try {
    return (await client.graphql({ query: q, variables: variables as never, ...auth })) as unknown as MutationResult;
  } catch (e) {
    const errors = (e as { errors?: { message: string; errorType?: string }[] })?.errors;
    if (errors) return { data: null, errors } as MutationResult;
    throw e;
  }
}

async function needSignIn() {
  const auth = await lessonAuth();
  if (!auth) throw new Error('Cần đăng nhập bằng email để tạo hoặc sửa bài.');
  return auth;
}

/** Every Word row of a lesson from before round 8 (all pages). */
async function legacyWords(wordSetId: string): Promise<LessonWord[]> {
  const all: LessonWord[] = [];
  const auth = await dataAuth();
  let nextToken: string | null = null;
  do {
    const data: { getWordSet: { words: { items: LessonWord[]; nextToken: string | null } | null } | null } = await query(
      WORDS_OF_SET,
      { id: wordSetId, limit: 1000, nextToken },
      auth,
    );
    const page = data.getWordSet?.words;
    all.push(...(page?.items ?? []));
    nextToken = page?.nextToken ?? null;
  } while (nextToken);
  return all.sort((a, b) => a.order - b.order);
}

/** pending: the review queue (pending and rejected); deleted: the lessons deleteLesson hid; all: everything */
export type LessonFilter = 'approved' | 'pending' | 'deleted' | 'all';

export function useWordSets() {
  /**
   * Lessons, newest first. Default: approved only (the main list, battles,
   * assignments, folders); 'pending' for the review queue (pending and
   * rejected). `offlineCopy` (read-only pages): keep a copy in this browser
   * and fall back to it when offline.
   */
  async function listWordSets(opts: { offlineCopy?: boolean; status?: LessonFilter } = {}): Promise<Lesson[]> {
    let all: Lesson[];
    try {
      all = await fetchLessons();
      if (opts.offlineCopy) saveList(browserStore(), all.filter(isApproved));
      usingOfflineCopy.value = false;
    } catch (e) {
      const cached = opts.offlineCopy && isOffline() ? loadList(browserStore()) : null;
      if (!cached) throw e;
      usingOfflineCopy.value = true;
      all = cached as Lesson[];
    }
    const status = opts.status ?? 'approved';
    if (status === 'all') return all;
    // the review queue also holds approved lessons with a suggestion waiting (audit 1.7)
    const inQueue = (l: Lesson) => isInReview(l) || (isApproved(l) && !!l.suggestionId);
    const keep = status === 'approved' ? isApproved : status === 'deleted' ? isDeleted : inQueue;
    return all.filter(keep);
  }

  /** A list call returns one page, so follow nextToken to the end. */
  async function fetchLessons(): Promise<Lesson[]> {
    const all: Lesson[] = [];
    const auth = await dataAuth();
    let nextToken: string | null = null;
    do {
      const data: { listWordSets: { items: Lesson[]; nextToken: string | null } } = await query(LIST, { limit: 1000, nextToken }, auth);
      all.push(...data.listWordSets.items);
      nextToken = data.listWordSets.nextToken;
    } while (nextToken);
    return all.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  }

  /**
   * A lesson and its words; `offlineCopy` as in listWordSets (never for the
   * edit page). A deleted lesson is "not found", except with `withDeleted`
   * (its history page, old results on the progress page).
   */
  async function getWordSetWithWords(wordSetId: string, opts: { offlineCopy?: boolean; withDeleted?: boolean } = {}) {
    try {
      const lesson = await fetchLesson(wordSetId);
      if (isDeleted(lesson.wordSet) && !opts.withDeleted) throw new LessonDeletedError();
      if (opts.offlineCopy) saveLesson(browserStore(), lesson);
      usingOfflineCopy.value = false;
      return lesson;
    } catch (e) {
      const cached = opts.offlineCopy && isOffline() ? loadLesson(browserStore(), wordSetId) : null;
      if (!cached) throw e;
      usingOfflineCopy.value = true;
      return cached as unknown as Awaited<ReturnType<typeof fetchLesson>>;
    }
  }

  async function fetchLesson(wordSetId: string): Promise<{ wordSet: Lesson & { legacy: boolean }; words: LessonWord[] }> {
    const data: { getWordSet: (Lesson & { items?: unknown }) | null } = await query(GET, { id: wordSetId }, await dataAuth());
    const ws = data.getWordSet;
    if (!ws) throw new Error('Không tìm thấy bài học');
    const { items: raw, ...wordSet } = ws;
    const items = parseItems(raw);
    if (items) {
      const words = items.map((w, order) => ({ id: w.id, wordSetId, term: w.term, meaning: w.meaning, pos: w.pos ?? null, order }));
      return { wordSet: { ...wordSet, legacy: false }, words };
    }
    return { wordSet: { ...wordSet, legacy: true }, words: await legacyWords(wordSetId) };
  }

  /**
   * A new lesson (signed-in users): pending until a teacher approves it,
   * approved at once for a teacher/admin. The id is made here, so a retry
   * after a lost response cannot create it twice.
   */
  async function createWordSet(title: string, items: LessonItem[], opts: { folderId?: string | null; creatorName?: string } = {}): Promise<Lesson> {
    const tooBig = lessonSizeProblem(items);
    if (tooBig) throw new Error(tooBig);
    const auth = await needSignIn();
    const id = newRecordId();
    const variables = { id, title, items: JSON.stringify(items), folderId: opts.folderId || null, creatorName: opts.creatorName || null };
    try {
      const data = await query<{ createLesson: Lesson }>(CREATE, variables, auth);
      return data.createLesson;
    } catch (e) {
      throw new Error(`Không tạo được bài học (${(e as Error).message}), bấm lưu để thử lại.`);
    }
  }

  /**
   * New title and words (signed-in users). expectedVersion: the version the
   * editor opened; if someone saved since, the server refuses (no overwrite).
   */
  async function updateWordSet(wordSetId: string, title: string, items: LessonItem[], opts: { expectedVersion: number; editorName?: string }): Promise<Lesson> {
    const tooBig = lessonSizeProblem(items);
    if (tooBig) throw new Error(tooBig);
    const auth = await needSignIn();
    const variables = { id: wordSetId, title, items: JSON.stringify(items), expectedVersion: opts.expectedVersion, editorName: opts.editorName || null };
    const data = await query<{ saveLesson: Lesson }>(SAVE, variables, auth);
    return data.saveLesson;
  }

  /** Teachers/admins: put a lesson in a folder (null: take it out). */
  async function setLessonFolder(wordSetId: string, folderId: string | null) {
    await runOne(async () => mutation(SET_FOLDER, { id: wordSetId, folderId }, await dataAuth()));
  }

  /**
   * Teachers/admins: delete a lesson (audit D2). Nothing is erased: the
   * lesson is marked "deleted" with a revision, hidden from every list, and
   * comes back from its history page (/lich-su/<id>). Its Word rows stay.
   */
  async function deleteWordSet(wordSetId: string, editorName?: string) {
    const auth = await dataAuth();
    try {
      await runOne(() => mutation(DELETE_LESSON, { id: wordSetId, editorName: editorName || null }, auth));
    } catch (e) {
      // a retry after a lost response finds it already deleted: that is the outcome wanted
      if (/đã bị xoá rồi/.test((e as Error).message)) return;
      throw e;
    }
  }

  return { listWordSets, getWordSetWithWords, createWordSet, updateWordSet, setLessonFolder, deleteWordSet };
}

export type { LessonItem, LessonStatus };
/** What the lesson form hands over: a word and its meaning. */
export interface WordInput {
  term: string;
  meaning: string;
  /** part of speech, null when none (utils/wordLine.ts) */
  pos?: string | null;
}
