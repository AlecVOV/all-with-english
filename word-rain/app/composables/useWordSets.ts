import { generateClient } from 'aws-amplify/data';
import type { Schema } from '../../amplify/data/resource';
import { newRecordId, runInBatches, runOne, summarizeFailures } from '../utils/mutationBatch';
import { dataAuth } from './useTeacher';
import { ref } from 'vue';
import { browserStore } from '../utils/localStore';
import { isOffline, loadLesson, loadList, saveLesson, saveList } from '../utils/lessonCache';

/** The page shows lessons from this browser's offline copy (no connection). */
export const usingOfflineCopy = ref(false);

const client = generateClient<Schema>();

type WordRecord = Schema['Word']['type'];

// Goes through the WordSet.words relationship resolver, which is a DynamoDB Query
// on the GSI the hasMany already created (gsi-WordSet.words) — it reads only this
// set's words. Avoid Word.list({ filter }) and the SDK lazy loader wordSet.words():
// both compile to a Scan of the whole Word table, costing reads for every word of
// every set and returning partial pages.
const WORDS_OF_SET_QUERY = /* GraphQL */ `
  query WordsOfSet($id: ID!, $limit: Int, $nextToken: String) {
    getWordSet(id: $id) {
      id
      words(limit: $limit, nextToken: $nextToken) {
        items {
          id
          wordSetId
          term
          meaning
          order
          createdAt
          updatedAt
        }
        nextToken
      }
    }
  }
`;

interface WordsOfSetResult {
  getWordSet: {
    words: { items: WordRecord[]; nextToken: string | null } | null;
  } | null;
}

function graphqlErrorMessage(e: any): string {
  return e?.errors?.map((err: { message: string }) => err.message).join(', ') ?? e?.message ?? String(e);
}

/** List every Word of a set, following nextToken (a page is capped by `limit`). */
async function listWordsOfSet(wordSetId: string): Promise<WordRecord[]> {
  const all: WordRecord[] = [];
  const auth = await dataAuth();
  let nextToken: string | null = null;
  do {
    let result: { data: WordsOfSetResult };
    try {
      result = (await client.graphql({
        query: WORDS_OF_SET_QUERY,
        variables: { id: wordSetId, limit: 1000, nextToken },
        ...auth,
      })) as { data: WordsOfSetResult };
    } catch (e) {
      throw new Error(graphqlErrorMessage(e));
    }
    const page = result.data.getWordSet?.words;
    all.push(...(page?.items ?? []));
    nextToken = page?.nextToken ?? null;
  } while (nextToken);
  return all;
}

export interface WordInput {
  term: string;
  meaning: string;
}

/**
 * Creates every word with a client-generated id. Returns all the ids it tried,
 * including failed ones: a "failed" create may still have landed if only its
 * response was lost, so a rollback must try to delete those too.
 */
async function createWords(wordSetId: string, words: WordInput[]) {
  const planned = words.map((w, index) => ({
    id: newRecordId(),
    wordSetId,
    term: w.term,
    meaning: w.meaning,
    order: index,
  }));
  const auth = await dataAuth();
  const { failed } = await runInBatches(planned, (w) => client.models.Word.create(w, auth));
  return { ids: planned.map((w) => w.id), failed };
}

/** Deletes words by id; returns the ones that could not be deleted. */
async function deleteWords(ids: string[]) {
  const auth = await dataAuth();
  const { failed } = await runInBatches(ids, (id) => client.models.Word.delete({ id }, auth));
  return failed;
}

/**
 * CRUD helpers around Amplify Data for WordSet/Word.
 * Every call goes straight to AppSync — no server route, no Lambda,
 * to keep the whole app inside Amplify Hosting + AppSync + DynamoDB free tier.
 */
export function useWordSets() {
  /**
   * All or nothing: if any word fails to save, the words already written and
   * the WordSet are deleted again, so no half-saved lesson (with a wrong
   * wordCount) is left behind to be saved a second time as a duplicate.
   */
  async function createWordSet(title: string, words: WordInput[], folderId?: string | null) {
    const wordSetId = newRecordId();
    const auth = await dataAuth();
    try {
      await runOne(() =>
        client.models.WordSet.create({ id: wordSetId, title, wordCount: words.length, ...(folderId ? { folderId } : {}) }, auth),
      );
    } catch (e) {
      throw new Error(`Không tạo được bài học (${(e as Error).message}), bấm lưu để thử lại.`);
    }

    const { ids, failed } = await createWords(wordSetId, words);
    if (failed.length === 0) return { id: wordSetId, title, wordCount: words.length };

    const reason = `Không lưu được ${failed.length}/${words.length} từ (${summarizeFailures(failed)})`;
    const leftover = await deleteWords(ids);
    let setRemoved = false;
    if (leftover.length === 0) {
      try {
        await runOne(() => client.models.WordSet.delete({ id: wordSetId }, auth));
        setRemoved = true;
      } catch {
        // reported below
      }
    }
    if (setRemoved) throw new Error(`${reason}. Bài học chưa được tạo, bấm lưu để thử lại.`);
    throw new Error(
      `${reason}, và chưa dọn được bản lưu dở. Bài học có thể đang thiếu từ: hãy vào Sửa để lưu lại hoặc Xoá bài đó.`,
    );
  }

  /**
   * Every lesson, newest first. `offlineCopy` (read-only pages): keep a copy
   * in this browser, and fall back to it when the device is offline.
   */
  async function listWordSets(opts: { offlineCopy?: boolean } = {}) {
    try {
      const sets = await fetchWordSets();
      if (opts.offlineCopy) saveList(browserStore(), sets);
      usingOfflineCopy.value = false;
      return sets;
    } catch (e) {
      const cached = opts.offlineCopy && isOffline() ? loadList(browserStore()) : null;
      if (!cached) throw e;
      usingOfflineCopy.value = true;
      return cached as unknown as Awaited<ReturnType<typeof fetchWordSets>>;
    }
  }

  /** A list call returns one page, so follow nextToken to the end. */
  async function fetchWordSets() {
    const all: Schema['WordSet']['type'][] = [];
    const auth = await dataAuth();
    let nextToken: string | null | undefined = null;
    do {
      const page: Awaited<ReturnType<typeof client.models.WordSet.list>> = await client.models.WordSet.list({
        limit: 1000,
        nextToken,
        ...auth,
      });
      if (page.errors?.length) {
        throw new Error(page.errors.map((e: { message: string }) => e.message).join(', '));
      }
      all.push(...page.data);
      nextToken = page.nextToken;
    } while (nextToken);
    return all.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  }

  /** A lesson and its words; `offlineCopy` as in listWordSets (never for the edit page). */
  async function getWordSetWithWords(wordSetId: string, opts: { offlineCopy?: boolean } = {}) {
    try {
      const lesson = await fetchWordSetWithWords(wordSetId);
      if (opts.offlineCopy) saveLesson(browserStore(), lesson);
      usingOfflineCopy.value = false;
      return lesson;
    } catch (e) {
      const cached = opts.offlineCopy && isOffline() ? loadLesson(browserStore(), wordSetId) : null;
      if (!cached) throw e;
      usingOfflineCopy.value = true;
      return cached as unknown as Awaited<ReturnType<typeof fetchWordSetWithWords>>;
    }
  }

  async function fetchWordSetWithWords(wordSetId: string) {
    const { data: wordSet, errors } = await client.models.WordSet.get({ id: wordSetId }, await dataAuth());
    if (errors || !wordSet) {
      throw new Error(errors?.map((e) => e.message).join(', ') ?? 'Không tìm thấy bài học');
    }

    const words = await listWordsOfSet(wordSetId);

    return {
      wordSet,
      words: words.sort((a, b) => a.order - b.order),
    };
  }

  /**
   * Replaces the whole word list (simplest way to handle add/remove/reorder;
   * editing is rare, not a hot path). New words are written first and the old
   * ones deleted only once every new word is saved, so a dropped connection
   * can never leave the lesson empty: at worst it holds old + new words, and
   * saving again cleans that up (the old leftovers are re-read and deleted).
   */
  /** `folderId`: undefined keeps the lesson's folder, null takes it out of any folder. */
  async function updateWordSet(wordSetId: string, title: string, words: WordInput[], folderId?: string | null) {
    const existingWords = await listWordsOfSet(wordSetId);

    const { ids: newIds, failed } = await createWords(wordSetId, words);
    if (failed.length > 0) {
      const leftover = await deleteWords(newIds);
      const reason = `Không lưu được ${failed.length}/${words.length} từ (${summarizeFailures(failed)})`;
      if (leftover.length === 0) throw new Error(`${reason}. Bài học vẫn giữ nguyên như cũ, bấm lưu để thử lại.`);
      throw new Error(`${reason}. Bài học có thể đang lẫn vài từ mới, bấm lưu lại để sửa.`);
    }

    try {
      const auth = await dataAuth();
      await runOne(() =>
        client.models.WordSet.update(
          { id: wordSetId, title, wordCount: words.length, ...(folderId !== undefined ? { folderId } : {}) },
          auth,
        ),
      );
    } catch (e) {
      const leftover = await deleteWords(newIds);
      const reason = `Không cập nhật được bài học (${(e as Error).message})`;
      if (leftover.length === 0) throw new Error(`${reason}. Bài học vẫn giữ nguyên như cũ, bấm lưu để thử lại.`);
      throw new Error(`${reason}. Bài học có thể đang lẫn vài từ mới, bấm lưu lại để sửa.`);
    }

    const notDeleted = await deleteWords(existingWords.map((w) => w.id));
    if (notDeleted.length > 0) {
      throw new Error(
        `Đã lưu danh sách mới, nhưng còn ${notDeleted.length} từ cũ chưa xoá được (${summarizeFailures(notDeleted)}). ` +
          'Bấm lưu lại một lần nữa để dọn.',
      );
    }
  }

  /** Deletes the words first; the WordSet goes only if every word is gone, so no Word is orphaned. */
  async function deleteWordSet(wordSetId: string) {
    const words = await listWordsOfSet(wordSetId);

    const notDeleted = await deleteWords(words.map((w) => w.id));
    if (notDeleted.length > 0) {
      throw new Error(
        `Không xoá được ${notDeleted.length}/${words.length} từ (${summarizeFailures(notDeleted)}). ` +
          'Bài học chưa bị xoá, thử lại sau.',
      );
    }

    const auth = await dataAuth();
    await runOne(() => client.models.WordSet.delete({ id: wordSetId }, auth));
  }

  return {
    createWordSet,
    listWordSets,
    getWordSetWithWords,
    updateWordSet,
    deleteWordSet,
  };
}
