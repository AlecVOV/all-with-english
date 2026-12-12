/**
 * Offline copies of the lesson list and of lessons already opened, so the app
 * (installed as a PWA) can still be played without a connection. Only the
 * read-only pages use them, and only when the browser says it is offline:
 * the edit page always loads fresh data, so a stale copy can never be saved
 * over a lesson.
 */
import { readJson, writeJson, type Store } from './localStore';

export interface CachedSet {
  id: string;
  title: string;
  wordCount?: number | null;
  createdAt?: string | null;
  /** its folder, so the offline home page groups lessons the same way */
  folderId?: string | null;
}
export interface CachedWord {
  id: string;
  term: string;
  meaning: string;
  order: number;
}
export interface CachedLesson {
  wordSet: CachedSet;
  words: CachedWord[];
}

const LIST_KEY = 'wordrain:offline:list';
const LESSON_PREFIX = 'wordrain:offline:lesson:';
const INDEX_KEY = 'wordrain:offline:lessons';
export const MAX_LESSONS = 40;

export function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

export function saveList(store: Store | null, sets: readonly CachedSet[]) {
  writeJson(
    store,
    LIST_KEY,
    sets.map(({ id, title, wordCount, createdAt, folderId }) => ({ id, title, wordCount, createdAt, folderId: folderId ?? null })),
  );
}

export function loadList(store: Store | null): CachedSet[] | null {
  const v = readJson<unknown>(store, LIST_KEY, null);
  return Array.isArray(v) ? (v as CachedSet[]) : null;
}

export function saveLesson(store: Store | null, lesson: CachedLesson) {
  const { id, title, wordCount, createdAt } = lesson.wordSet;
  writeJson(store, LESSON_PREFIX + id, {
    wordSet: { id, title, wordCount, createdAt },
    words: lesson.words.map(({ id: wid, term, meaning, order }) => ({ id: wid, term, meaning, order })),
  });
  // keep the most recent MAX_LESSONS; forget the oldest
  const ids = [id, ...readJson<string[]>(store, INDEX_KEY, []).filter((x) => x !== id)];
  for (const old of ids.slice(MAX_LESSONS)) {
    try {
      (store as Storage | null)?.removeItem?.(LESSON_PREFIX + old);
    } catch {
      // ignore
    }
  }
  writeJson(store, INDEX_KEY, ids.slice(0, MAX_LESSONS));
}

export function loadLesson(store: Store | null, id: string): CachedLesson | null {
  const v = readJson<CachedLesson | null>(store, LESSON_PREFIX + id, null);
  return v && v.wordSet && Array.isArray(v.words) ? v : null;
}
