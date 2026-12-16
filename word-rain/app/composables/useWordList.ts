/**
 * Word lists for the word chain, from SCOWL (see public/words/LICENSE-SCOWL.txt):
 * - full: size 60, US + GB spelling, with plurals and -ed/-ing forms: what
 *   the player's words are checked against (about 82 000 words, ~220 KB gzip)
 * - common: size 35, US: the computer's list for medium and hard
 * - basic: sizes 10–20, US + GB: the computer's list for easy
 * The computer's lists are subsets of `full` (tests/wordChain.test.ts).
 * Fetched the first time a chain game needs them, never part of the main
 * bundle; the service worker caches them for offline play. No outside API
 * is called per move unless a word is missing from `full`.
 */
export type WordListName = 'full' | 'common' | 'basic';

export const WORD_LIST_FILES: Record<WordListName, string> = {
  full: '/words/en-full.txt',
  common: '/words/en-common.txt',
  basic: '/words/en-basic.txt',
};

const loading: Partial<Record<WordListName, Promise<string[]>>> = {};

export function loadWordList(name: WordListName = 'full'): Promise<string[]> {
  if (!loading[name]) {
    loading[name] = fetch(WORD_LIST_FILES[name])
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.text();
      })
      .then((t) => t.split(/\r?\n/).filter(Boolean))
      .catch((e) => {
        delete loading[name]; // try again next time
        throw e;
      });
  }
  return loading[name]!;
}
