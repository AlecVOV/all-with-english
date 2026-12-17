/**
 * Meanings for the end-of-game word list (ChainReview.vue). A lesson word
 * keeps the lesson's (Vietnamese) meaning; any other word gets the first
 * English definition from the dictionaries (utils/dictionary.ts). Every word
 * has its own time limit, so one request that never answers cannot leave the
 * "Đang tra nghĩa 22/23…" counter stuck: a word that fails or times out shows
 * "—" and the counter always reaches the end.
 */
import { withTimeout, type DictionarySource, type WordInfo } from './dictionary';

/** longest wait for one word's meaning */
export const MEANING_TIMEOUT_MS = 8000;
/** words looked up at once (the free APIs ask to be gentle) */
export const MEANING_PARALLEL = 3;

export interface MeaningRow {
  word: string;
  /** part of speech, null when unknown */
  pos: string | null;
  /** the full meaning (lesson meaning, or the English definition); null when none was found */
  meaning: string | null;
  /** where an English definition came from */
  source: DictionarySource | null;
  /** still being looked up */
  loading: boolean;
}

/**
 * Fill `pos`, `meaning` and `source` of every row, `parallel` at a time,
 * each within `timeoutMs`. Rows are changed in place (they may be reactive);
 * `onRow` runs after each one. Resolves once every row has `loading: false`.
 */
export async function fillMeanings<R extends MeaningRow>(
  rows: R[],
  lookup: (word: string) => Promise<WordInfo | null>,
  opts: { timeoutMs?: number; parallel?: number; onRow?: (row: R) => void } = {},
): Promise<void> {
  const timeoutMs = opts.timeoutMs ?? MEANING_TIMEOUT_MS;
  let next = 0;
  const worker = async () => {
    while (next < rows.length) {
      const row = rows[next]!;
      next = next + 1;
      const info = await withTimeout(
        lookup(row.word).catch(() => null),
        timeoutMs,
        null,
      );
      row.pos = row.pos ?? info?.partOfSpeech ?? null;
      if (!row.meaning) {
        row.meaning = info?.gloss ?? info?.definition ?? null;
        row.source = row.meaning ? (info?.source ?? 'dictionaryapi') : null;
      }
      row.loading = false;
      opts.onRow?.(row);
    }
  };
  await Promise.all(Array.from({ length: Math.min(opts.parallel ?? MEANING_PARALLEL, rows.length) }, worker));
}
