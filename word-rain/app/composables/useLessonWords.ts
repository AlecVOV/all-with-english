import { ref } from 'vue';
import type { GameWord } from './useGameState';
import { useWordSets } from './useWordSets';

/** Load a lesson's title and words for a page (one fresh read, like the play page). */
export function useLessonWords(id: () => string) {
  const { getWordSetWithWords } = useWordSets();
  const title = ref('');
  const words = ref<GameWord[]>([]);
  const loading = ref(true);
  const error = ref('');

  async function load() {
    loading.value = true;
    error.value = '';
    try {
      const { wordSet, words: fetched } = await getWordSetWithWords(id(), { offlineCopy: true });
      title.value = wordSet.title;
      words.value = fetched.map((w) => ({ id: w.id, term: w.term, meaning: w.meaning, pos: w.pos ?? null }));
    } catch (e) {
      error.value = (e as Error)?.message ?? 'Không tải được bài học';
    } finally {
      loading.value = false;
    }
  }

  return { title, words, loading, error, load };
}
