import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cachedVerdict,
  CHECK_MAX,
  lookupDetailed,
  lookupWord,
  parseDatamuse,
  parseWiktionary,
  shortMeaning,
  stripHtml,
  verifyWord,
} from '../app/utils/dictionary';

function memStore(seed: Record<string, string> = {}) {
  const data: Record<string, string> = { ...seed };
  return { data, getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => void (data[k] = v), removeItem: (k: string) => void delete data[k] };
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const DICT_SIGHTSEEING = [{ word: 'sightseeing', meanings: [{ partOfSpeech: 'noun', definitions: [{ definition: 'The activity of visiting places.' }] }] }];
const WIKI_COLOUR = {
  en: [
    { partOfSpeech: 'Proper noun', language: 'Translingual', definitions: [{ definition: 'not this one' }] },
    { partOfSpeech: 'Noun', language: 'English', definitions: [{ definition: '' }, { definition: 'The <a href="/wiki/x">spectral</a> composition of light.' }] },
  ],
};

/** a fake network: url prefix → answer (a Response, 'throw', or 'hang' for a request that never settles) */
function net(routes: Record<string, Response | 'throw' | 'hang' | (() => Response)>) {
  return vi.fn(async (url: string | URL | Request) => {
    const u = String(url);
    const key = Object.keys(routes).find((k) => u.startsWith(k));
    const r = key ? routes[key]! : json({}, 404);
    if (r === 'throw') throw new TypeError('offline');
    if (r === 'hang') return new Promise<Response>(() => {});
    return typeof r === 'function' ? r() : r.clone();
  }) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
}
const DICT = 'https://api.dictionaryapi.dev/';
const WIKI = 'https://en.wiktionary.org/';
const MUSE = 'https://api.datamuse.com/';

afterEach(() => vi.useRealTimers());

describe('parsers', () => {
  it('Wiktionary: first non-empty English definition, HTML stripped, part of speech lowercased', () => {
    expect(parseWiktionary(WIKI_COLOUR)).toMatchObject({ partOfSpeech: 'noun', gloss: 'The spectral composition of light.', source: 'wiktionary' });
    expect(parseWiktionary({ fr: [] })).toBeNull();
    expect(parseWiktionary(null)).toBeNull();
  });

  it('Datamuse: only an exact match counts (it corrects typos)', () => {
    const body = [{ word: 'sightseeing', defs: ['n\tThe activity of going out looking at things; tourism. '] }];
    expect(parseDatamuse(body, 'sightseeing')).toMatchObject({ partOfSpeech: 'noun', gloss: 'The activity of going out looking at things; tourism.' });
    expect(parseDatamuse(body, 'sightseeings')).toBeNull();
    expect(parseDatamuse([], 'xqzw')).toBeNull();
    expect(parseDatamuse([{ word: 'ice cream' }], 'ice cream')).toMatchObject({ gloss: null, source: 'datamuse' });
  });

  it('stripHtml keeps the text', () => {
    expect(stripHtml('<span>a&nbsp;<b>b</b> &amp; c</span>')).toBe('a b & c');
  });

  it('shortMeaning: first sentence, at most ~120 characters, cut at a word', () => {
    expect(shortMeaning('A bell. It rings when struck.')).toBe('A bell.');
    expect(shortMeaning('quả táo')).toBe('quả táo');
    const long = 'A hollow metal object shaped like a deep inverted cup widening at the lip that sounds a clear musical note when struck by a clapper or hammer';
    const s = shortMeaning(long);
    expect(s.length).toBeLessThanOrEqual(120);
    expect(s.endsWith('…')).toBe(true);
    expect(long.startsWith(s.slice(0, -1))).toBe(true);
    expect(shortMeaning(null)).toBe('');
  });
});

describe('lookupDetailed: dictionaryapi.dev → Wiktionary → Datamuse', () => {
  it('stops at the first source that has the word', async () => {
    const f = net({ [DICT]: json(DICT_SIGHTSEEING) });
    const a = await lookupDetailed(memStore(), 'sightseeing', f);
    expect(a.status).toBe('found');
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('falls back to Wiktionary, then Datamuse', async () => {
    const f1 = net({ [DICT]: json({}, 404), [WIKI]: json(WIKI_COLOUR) });
    expect(await lookupWord(memStore(), 'colour', f1)).toMatchObject({ source: 'wiktionary' });
    const f2 = net({ [MUSE]: json([{ word: 'ice cream', defs: ['n\tA frozen dessert.'] }]) });
    expect(await lookupWord(memStore(), 'ice cream', f2)).toMatchObject({ source: 'datamuse', gloss: 'A frozen dessert.' });
    expect(String(f2.mock.calls[1]![0])).toBe('https://en.wiktionary.org/api/rest_v1/page/definition/ice_cream');
    expect(String(f2.mock.calls[2]![0])).toBe('https://api.datamuse.com/words?sp=ice%20cream&max=1&md=d');
  });

  it('"missing" only when every source says so (cached); an error anywhere gives "error" (not cached)', async () => {
    const store = memStore();
    const none = net({});
    expect((await lookupDetailed(store, 'xqzw', none)).status).toBe('missing');
    await lookupDetailed(store, 'xqzw', none);
    expect(none).toHaveBeenCalledTimes(3);

    const flaky = net({ [WIKI]: 'throw' });
    expect((await lookupDetailed(store, 'qqqq', flaky)).status).toBe('error');
    await lookupDetailed(store, 'qqqq', flaky);
    expect(flaky).toHaveBeenCalledTimes(6);
  });

  it('a request that never answers times out as an error', async () => {
    vi.useFakeTimers();
    const p = lookupDetailed(memStore(), 'bell', net({ [DICT]: 'hang', [WIKI]: 'hang', [MUSE]: 'hang' }), { timeoutMs: 1000 });
    await vi.advanceTimersByTimeAsync(3100);
    expect((await p).status).toBe('error');
  });

  it('drops the v1 cache, whose "not found" only meant dictionaryapi.dev', async () => {
    const store = memStore({ 'wordrain:dict': JSON.stringify({ colour: null }) });
    const f = net({ [WIKI]: json(WIKI_COLOUR) });
    expect((await lookupDetailed(store, 'colour', f)).status).toBe('found');
    expect(store.data['wordrain:dict']).toBeUndefined();
  });
});

describe('verifyWord (word chain)', () => {
  it('sightseeing, colour, favourite, ice cream are found; a made-up word is missing', async () => {
    const f = net({
      [`${DICT}api/v2/entries/en/sightseeing`]: json(DICT_SIGHTSEEING),
      [`${WIKI}api/rest_v1/page/definition/colour`]: json(WIKI_COLOUR),
      [`${WIKI}api/rest_v1/page/definition/favourite`]: json({ en: [{ language: 'English', partOfSpeech: 'Adjective', definitions: [{ definition: 'Preferred.' }] }] }),
      [`${MUSE}words?sp=ice%20cream`]: json([{ word: 'ice cream', defs: ['n\tA frozen dessert.'] }]),
      [`${MUSE}words?sp=xqzw`]: json([]),
    });
    const store = memStore();
    for (const w of ['sightseeing', 'colour', 'favourite', 'ice cream']) expect(await verifyWord(store, w, f), w).toBe('found');
    expect(await verifyWord(store, 'xqzw', f)).toBe('missing');
  });

  it('offline or every source failing is "error", never "missing"', async () => {
    expect(await verifyWord(memStore(), 'sightseeing', net({ [DICT]: 'throw', [WIKI]: 'throw', [MUSE]: 'throw' }))).toBe('error');
    expect(await verifyWord(memStore(), 'sightseeing', net({ [DICT]: json({}, 500), [WIKI]: json({}, 503), [MUSE]: 'throw' }))).toBe('error');
  });

  it('caches found and missing (not errors), and reads a damaged cache as empty', async () => {
    const store = memStore({ 'wordrain:dict-check': '"broken"' });
    const f = net({ [DICT]: json(DICT_SIGHTSEEING) });
    expect(await verifyWord(store, 'sightseeing', f)).toBe('found');
    expect(cachedVerdict(store, 'sightseeing')).toBe('found');
    store.data['wordrain:dict:v2'] = '{}'; // even without the info cache, the verdict stays
    expect(await verifyWord(store, 'Sightseeing ', f)).toBe('found');
    expect(f).toHaveBeenCalledTimes(1);

    await verifyWord(store, 'xqzw', net({}));
    expect(cachedVerdict(store, 'xqzw')).toBe('missing');
    await verifyWord(store, 'pear', net({ [DICT]: 'throw' }));
    expect(cachedVerdict(store, 'pear')).toBeUndefined();
  });

  it(`keeps at most ${CHECK_MAX} verdicts, dropping the oldest`, async () => {
    const checks: Record<string, number> = {};
    for (let i = 0; i < CHECK_MAX; i++) checks[`w${String.fromCharCode(97 + (i % 26))}${i}x`] = 1;
    const store = memStore({ 'wordrain:dict-check': JSON.stringify(checks) });
    const first = Object.keys(checks)[0]!;
    await verifyWord(store, 'sightseeing', net({ [DICT]: json(DICT_SIGHTSEEING) }));
    const saved = JSON.parse(store.data['wordrain:dict-check']!) as Record<string, number>;
    expect(Object.keys(saved)).toHaveLength(CHECK_MAX);
    expect(saved[first]).toBeUndefined();
    expect(saved.sightseeing).toBe(1);
  });
});
