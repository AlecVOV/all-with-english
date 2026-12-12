/**
 * Pronunciation (IPA + recorded audio) and an example sentence for a word,
 * from the free Dictionary API (https://dictionaryapi.dev, no key, no AWS).
 * Only the English word is sent. Answers, including "not found", are cached
 * in localStorage so each word is asked for once per browser.
 */
import { readJson, writeJson, type Store } from './localStore';

export const DICTIONARY_URL = 'https://api.dictionaryapi.dev/api/v2/entries/en/';
const CACHE_KEY = 'wordrain:dict';
const CACHE_MAX = 400;

export interface WordInfo {
  ipa: string | null;
  audio: string | null;
  definition: string | null;
  example: string | null;
  /** first part of speech the API lists ("noun", "verb"…); missing in entries cached before round 6 */
  partOfSpeech?: string | null;
  /** first definition of that part of speech (English: the API has no Vietnamese) */
  gloss?: string | null;
}

interface ApiPhonetic {
  text?: string;
  audio?: string;
}
interface ApiEntry {
  phonetic?: string;
  phonetics?: ApiPhonetic[];
  meanings?: { partOfSpeech?: string; definitions?: { definition?: string; example?: string }[] }[];
}

/** Pick the useful bits out of the API's answer; null when it has none. */
export function parseEntries(json: unknown): WordInfo | null {
  if (!Array.isArray(json)) return null;
  const entries = json as ApiEntry[];
  const phonetics = entries.flatMap((e) => e.phonetics ?? []);
  const ipa = entries.find((e) => e.phonetic)?.phonetic ?? phonetics.find((p) => p.text)?.text ?? null;
  // prefer US audio, then any https audio
  const audios = phonetics.map((p) => p.audio).filter((a): a is string => !!a && a.startsWith('https://'));
  const audio = audios.find((a) => /-us\.mp3$/.test(a)) ?? audios[0] ?? null;
  const defs = entries.flatMap((e) => (e.meanings ?? []).flatMap((m) => m.definitions ?? []));
  const withExample = defs.find((d) => d.example);
  const definition = (withExample ?? defs[0])?.definition ?? null;
  const example = withExample?.example ?? null;
  const first = entries.flatMap((e) => e.meanings ?? []).find((m) => m.partOfSpeech || m.definitions?.length);
  const partOfSpeech = first?.partOfSpeech?.trim() || null;
  const gloss = first?.definitions?.find((d) => d.definition)?.definition ?? null;
  if (!ipa && !audio && !definition) return null;
  return { ipa, audio, definition, example, partOfSpeech, gloss };
}

type Cache = Record<string, WordInfo | null>;

const norm = (term: string) => term.trim().toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, ' ');

export function cachedInfo(store: Store | null, term: string): WordInfo | null | undefined {
  const cache = readJson<Cache>(store, CACHE_KEY, {});
  return Object.prototype.hasOwnProperty.call(cache, norm(term)) ? cache[norm(term)] : undefined;
}

function remember(store: Store | null, term: string, info: WordInfo | null) {
  const cache = readJson<Cache>(store, CACHE_KEY, {});
  cache[norm(term)] = info;
  const keys = Object.keys(cache);
  for (const k of keys.slice(0, Math.max(0, keys.length - CACHE_MAX))) delete cache[k];
  writeJson(store, CACHE_KEY, cache);
}

/**
 * Info for a term, from the cache or the API. Network errors give null
 * without caching, so the word is tried again next time.
 */
export async function lookupWord(store: Store | null, term: string, fetcher: typeof fetch = fetch): Promise<WordInfo | null> {
  const t = norm(term);
  if (!t) return null;
  const hit = cachedInfo(store, t);
  // entries cached before round 6 lack the part of speech: ask once more
  if (hit !== undefined && (hit === null || 'partOfSpeech' in hit)) return hit;
  let res: Response;
  try {
    res = await fetcher(DICTIONARY_URL + encodeURIComponent(t));
  } catch {
    return null;
  }
  if (res.status === 404) {
    remember(store, t, null);
    return null;
  }
  if (!res.ok) return null;
  const info = parseEntries(await res.json().catch(() => null));
  remember(store, t, info);
  return info;
}

/**
 * Run `fn` over `items` with at most `limit` at a time (the chain review
 * looks words up 3 at a time, to be gentle with the free API).
 */
export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!, i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
