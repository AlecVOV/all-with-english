import type { GameWord } from './useGameState';

/**
 * The lesson the play page last loaded, kept in memory so that "Ôn các từ
 * vừa trượt" can open the flashcards without reading DynamoDB again. Only
 * that hand-off reads it (review page with ?only=…); every other page load
 * still fetches fresh data, so an edit is never hidden by a stale copy.
 * Lost on reload, which just means one normal fetch.
 */
interface Lesson {
  id: string;
  title: string;
  words: GameWord[];
}

let lastPlayed: Lesson | null = null;

export function useLessonHandoff() {
  return {
    remember(lesson: Lesson) {
      lastPlayed = lesson;
    },
    recall(id: string): Lesson | null {
      return lastPlayed?.id === id ? lastPlayed : null;
    },
  };
}

/** `?only=a,b,c` → ['a','b','c']; anything else → null (show every card). */
export function parseOnlyIds(value: unknown): string[] | null {
  const raw = Array.isArray(value) ? value.join(',') : typeof value === 'string' ? value : '';
  const ids = raw.split(',').map((s) => s.trim()).filter(Boolean);
  return ids.length ? [...new Set(ids)] : null;
}
