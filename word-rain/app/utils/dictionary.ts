/**
 * Pronunciation (IPA + recorded audio), part of speech, a definition and an
 * example sentence for an English word or phrase, from free dictionaries
 * that need no key and no AWS, asked in this order until one has the word:
 *
 *   1. dictionaryapi.dev (IPA, audio, examples)
 *   2. Wiktionary REST (definitions only)
 *   3. Datamuse (definitions only; its vocabulary also has many phrases)
 *
 * All three send `Access-Control-Allow-Origin: *` (checked 2026-12-16).
 * Only the English word is sent. Answers, including "no source has it", are
 * cached in localStorage so each word is asked for once per browser; a
 * network error or a timeout is not cached (the word is tried again later).
 *
 * The word chain also asks `verifyWord` whether a word exists at all: a
 * smaller verdict cache (wordrain:dict-check, a few thousand entries) so a
 * long game does not keep asking.
 */
import { readJson, writeJson, type Store } from './localStore';

export const DICTIONARY_URL = 'https://api.dictionaryapi.dev/api/v2/entries/en/';
export const WIKTIONARY_URL = 'https://en.wiktionary.org/api/rest_v1/page/definition/';
export const DATAMUSE_URL = 'https://api.datamuse.com/words';
/** v2: since round 10, "not found" means no source had it (v1 only asked dictionaryapi.dev) */
const CACHE_KEY = 'wordrain:dict:v2';
const OLD_CACHE_KEY = 'wordrain:dict';
const CACHE_MAX = 400;
/** found / not found per word, for the word chain */
const CHECK_KEY = 'wordrain:dict-check';
export const CHECK_MAX = 3000;
/** one request to one source never takes longer than this */
export const SOURCE_TIMEOUT_MS = 5000;

export type DictionarySource = 'dictionaryapi' | 'wiktionary' | 'datamuse';
export const SOURCE_LABELS: Record<DictionarySource, string> = {
  dictionaryapi: 'dictionaryapi.dev',
  wiktionary: 'Wiktionary',
  datamuse: 'Datamuse',
};

export interface WordInfo {
  ipa: string | null;
  audio: string | null;
  definition: string | null;
  example: string | null;
  /** first part of speech the source lists ("noun", "verb"…); missing in entries cached before round 6 */
  partOfSpeech?: string | null;
  /** first definition of that part of speech (English: no source has Vietnamese) */
  gloss?: string | null;
  /** where it came from (round 10; older entries are dictionaryapi.dev) */
  source?: DictionarySource;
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

/** Pick the useful bits out of dictionaryapi.dev's answer; null when it has none. */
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

/** Wiktionary's definitions are HTML: keep the text. */
export function stripHtml(html: string): string {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

interface WiktionaryUsage {
  partOfSpeech?: string;
  language?: string;
  definitions?: { definition?: string; examples?: string[] }[];
}

/** The first English definition in Wiktionary's REST answer; null when there is none. */
export function parseWiktionary(json: unknown): WordInfo | null {
  const en = (json as { en?: WiktionaryUsage[] } | null)?.en;
  if (!Array.isArray(en)) return null;
  for (const usage of en) {
    if (usage.language && usage.language !== 'English') continue;
    for (const d of usage.definitions ?? []) {
      const text = stripHtml(d.definition ?? '');
      if (!text) continue;
      const example = d.examples?.map(stripHtml).find(Boolean) ?? null;
      const pos = usage.partOfSpeech?.trim().toLowerCase() || null;
      return { ipa: null, audio: null, definition: text, example, partOfSpeech: pos, gloss: text, source: 'wiktionary' };
    }
  }
  return null;
}

const DATAMUSE_POS: Record<string, string> = { n: 'noun', v: 'verb', adj: 'adjective', adv: 'adverb', u: '' };

/**
 * Datamuse answers with words spelled like the query (it corrects typos:
 * "sightseeings" gives "sightseeing"), so only an exact match counts.
 * Returns null when the word is not in its vocabulary.
 */
export function parseDatamuse(json: unknown, term: string): WordInfo | null {
  if (!Array.isArray(json)) return null;
  const hit = (json as { word?: string; defs?: string[] }[]).find((w) => typeof w?.word === 'string' && norm(w.word) === norm(term));
  if (!hit) return null;
  const [tag, ...rest] = (hit.defs?.[0] ?? '').split('\t');
  const text = rest.join(' ').replace(/\s+/g, ' ').trim() || null;
  const pos = (tag && DATAMUSE_POS[tag]) || null;
  return { ipa: null, audio: null, definition: text, example: null, partOfSpeech: pos, gloss: text, source: 'datamuse' };
}

/**
 * The first sentence of a definition, at most about `max` characters (cut
 * at a word, with "…"), for a one-line meaning. The full text stays
 * available elsewhere ("Xem thêm", the .txt file).
 */
export function shortMeaning(text: string | null | undefined, max = 120): string {
  const t = (text ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  const end = t.search(/[.;!?](\s|$)/);
  const sentence = end >= 0 ? t.slice(0, end + 1) : t;
  if (sentence.length <= max) return sentence;
  const cut = sentence.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:]+$/, '')}…`;
}

type Cache = Record<string, WordInfo | null>;

const norm = (term: string) => term.trim().toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, ' ');

export function cachedInfo(store: Store | null, term: string): WordInfo | null | undefined {
  const cache = readJson<Cache>(store, CACHE_KEY, {});
  return Object.prototype.hasOwnProperty.call(cache, norm(term)) ? cache[norm(term)] : undefined;
}

function remember(store: Store | null, term: string, info: WordInfo | null) {
  const cache = readJson<Cache>(store, CACHE_KEY, {});
  delete cache[norm(term)]; // re-added last: the newest stay when trimming
  cache[norm(term)] = info;
  const keys = Object.keys(cache);
  for (const k of keys.slice(0, Math.max(0, keys.length - CACHE_MAX))) delete cache[k];
  writeJson(store, CACHE_KEY, cache);
  // the v1 cache's "not found" only meant "not on dictionaryapi.dev": drop it
  try {
    (store as Partial<Storage> | null)?.removeItem?.(OLD_CACHE_KEY);
  } catch {
    // nothing to tidy
  }
}

/** One source's answer: it has the word, it does not, or it could not be asked. */
export type SourceAnswer = { status: 'found'; info: WordInfo } | { status: 'missing' } | { status: 'error' };

/** Resolve to `fallback` if `p` has not settled within `ms` (and abort the request if possible). */
export function withTimeout<T>(p: Promise<T>, ms: number, fallback: T, onTimeout?: () => void): Promise<T> {
  return new Promise<T>((resolve) => {
    const timer = setTimeout(() => {
      onTimeout?.();
      resolve(fallback);
    }, ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      },
    );
  });
}

async function ask(fetcher: typeof fetch, url: string, ms: number, read: (json: unknown) => WordInfo | null): Promise<SourceAnswer> {
  const abort = typeof AbortController === 'undefined' ? null : new AbortController();
  const run = async (): Promise<SourceAnswer> => {
    const res = await fetcher(url, abort ? { signal: abort.signal } : undefined);
    if (res.status === 404) return { status: 'missing' };
    if (!res.ok) return { status: 'error' };
    const info = read(await res.json());
    return info ? { status: 'found', info } : { status: 'missing' };
  };
  return withTimeout(run(), ms, { status: 'error' }, () => abort?.abort());
}

const SOURCES: Record<DictionarySource, (t: string, fetcher: typeof fetch, ms: number) => Promise<SourceAnswer>> = {
  dictionaryapi: (t, f, ms) =>
    ask(f, DICTIONARY_URL + encodeURIComponent(t), ms, (json) => {
      const info = parseEntries(json);
      return info ? { ...info, source: 'dictionaryapi' } : null;
    }),
  wiktionary: (t, f, ms) => ask(f, WIKTIONARY_URL + encodeURIComponent(t.replace(/ /g, '_')), ms, parseWiktionary),
  datamuse: (t, f, ms) => ask(f, `${DATAMUSE_URL}?sp=${encodeURIComponent(t)}&max=1&md=d`, ms, (json) => parseDatamuse(json, t)),
};
export const SOURCE_ORDER: readonly DictionarySource[] = ['dictionaryapi', 'wiktionary', 'datamuse'];

export interface LookupOptions {
  /** per source request (default SOURCE_TIMEOUT_MS) */
  timeoutMs?: number;
}

/**
 * Ask the sources in order until one has the word. 'missing' only when
 * every source answered that it does not (cached); 'error' when none had it
 * and at least one could not be asked (offline, timeout, 5xx: not cached).
 */
export async function lookupDetailed(store: Store | null, term: string, fetcher: typeof fetch = fetch, opts: LookupOptions = {}): Promise<SourceAnswer> {
  const t = norm(term);
  if (!t) return { status: 'missing' };
  const hit = cachedInfo(store, t);
  // entries cached before round 6 lack the part of speech: ask once more
  if (hit === null) return { status: 'missing' };
  if (hit && 'partOfSpeech' in hit) return { status: 'found', info: hit };
  let failed = false;
  for (const source of SOURCE_ORDER) {
    const answer = await SOURCES[source](t, fetcher, opts.timeoutMs ?? SOURCE_TIMEOUT_MS);
    if (answer.status === 'found') {
      remember(store, t, answer.info);
      return answer;
    }
    if (answer.status === 'error') failed = true;
  }
  if (failed) return { status: 'error' };
  remember(store, t, null);
  return { status: 'missing' };
}

/** Info for a term, or null (not found, or could not be asked). */
export async function lookupWord(store: Store | null, term: string, fetcher: typeof fetch = fetch, opts: LookupOptions = {}): Promise<WordInfo | null> {
  const answer = await lookupDetailed(store, term, fetcher, opts).catch((): SourceAnswer => ({ status: 'error' }));
  return answer.status === 'found' ? answer.info : null;
}

// ---------- does the word exist? (word chain) ----------

export type Verdict = 'found' | 'missing' | 'error';
type Checks = Record<string, 0 | 1>;

export function cachedVerdict(store: Store | null, term: string): Verdict | undefined {
  const checks = readJson<Checks>(store, CHECK_KEY, {});
  const v = Object.prototype.hasOwnProperty.call(checks, norm(term)) ? checks[norm(term)] : undefined;
  return v === 1 ? 'found' : v === 0 ? 'missing' : undefined;
}

function rememberVerdict(store: Store | null, term: string, found: boolean) {
  const checks = readJson<Checks>(store, CHECK_KEY, {});
  delete checks[norm(term)];
  checks[norm(term)] = found ? 1 : 0;
  const keys = Object.keys(checks);
  // oldest first: insertion order (words are never integer-like keys)
  for (const k of keys.slice(0, Math.max(0, keys.length - CHECK_MAX))) delete checks[k];
  writeJson(store, CHECK_KEY, checks);
}

/**
 * Is this word (or phrase) in any of the dictionaries? 'error' when no
 * source had it and one of them could not be asked: the game then treats
 * the word as "not checked" (no heart lost), never as wrong.
 */
export async function verifyWord(store: Store | null, term: string, fetcher: typeof fetch = fetch, opts: LookupOptions = {}): Promise<Verdict> {
  const t = norm(term);
  if (!t) return 'missing';
  const known = cachedVerdict(store, t);
  if (known) return known;
  const answer = await lookupDetailed(store, t, fetcher, opts).catch((): SourceAnswer => ({ status: 'error' }));
  if (answer.status !== 'error') rememberVerdict(store, t, answer.status === 'found');
  return answer.status;
}

/**
 * Run `fn` over `items` with at most `limit` at a time (the chain review
 * looks words up 3 at a time, to be gentle with the free APIs).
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
