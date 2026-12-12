/**
 * The common-English word list for the word chain (public/words/en-common.txt,
 * from SCOWL, see LICENSE-SCOWL.txt next to it). Fetched the first time a
 * chain game needs it, never part of the main bundle; the service worker
 * caches it for offline play. No outside API is called per move.
 */
let loading: Promise<string[]> | null = null;

export function loadWordList(): Promise<string[]> {
  if (!loading) {
    loading = fetch('/words/en-common.txt')
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.text();
      })
      .then((t) => t.split(/\r?\n/).filter(Boolean))
      .catch((e) => {
        loading = null; // try again next time
        throw e;
      });
  }
  return loading;
}
