import { describe, expect, it } from 'vitest';
import { chainFileName, chainToText } from '../app/utils/chainExport';
import { lookupWord, mapLimit, parseEntries } from '../app/utils/dictionary';

describe('chainToText', () => {
  it('writes one "word - part of speech - meaning" line per entry', () => {
    expect(
      chainToText([
        { word: 'apple', pos: 'noun', meaning: 'quả táo' },
        { word: 'email', pos: 'noun', meaning: 'a message sent electronically' },
        { word: 'give up', pos: 'phrasal verb', meaning: 'to stop trying' },
      ]),
    ).toBe('apple - noun - quả táo\nemail - noun - a message sent electronically\ngive up - phrasal verb - to stop trying\n');
  });

  it('puts "-" where the part of speech or meaning is missing', () => {
    expect(chainToText([{ word: 'zzz', pos: null, meaning: null }])).toBe('zzz - - - -\n');
    expect(chainToText([{ word: 'kick', pos: '', meaning: 'đá' }])).toBe('kick - - - đá\n');
  });

  it('keeps every entry on one line', () => {
    expect(chainToText([{ word: 'tree', pos: 'noun', meaning: 'a tall\nplant  with\ta trunk' }])).toBe('tree - noun - a tall plant with a trunk\n');
  });

  it('an empty chain is an empty file', () => {
    expect(chainToText([])).toBe('');
  });
});

describe('chainFileName', () => {
  it('is noi-tu-YYYY-MM-DD.txt in local time', () => {
    expect(chainFileName(new Date(2026, 11, 5, 23, 59))).toBe('noi-tu-2026-12-05.txt');
  });
});

describe('dictionary: part of speech for the review table', () => {
  const sample = [{ phonetic: '/ɡɪv ʌp/', meanings: [{ partOfSpeech: 'verb', definitions: [{ definition: 'To stop trying.' }] }] }];

  it('reads the first part of speech and its definition', () => {
    expect(parseEntries(sample)).toMatchObject({ partOfSpeech: 'verb', gloss: 'To stop trying.' });
  });

  it('looks again for a word cached before parts of speech were kept', async () => {
    const data: Record<string, string> = { 'wordrain:dict:v2': JSON.stringify({ 'give up': { ipa: null, audio: null, definition: 'x', example: null } }) };
    const store = { getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => void (data[k] = v), removeItem: (k: string) => void delete data[k] };
    let calls = 0;
    const fetcher = (async () => {
      calls++;
      return new Response(JSON.stringify(sample), { status: 200 });
    }) as unknown as typeof fetch;
    expect((await lookupWord(store, 'give up', fetcher))?.partOfSpeech).toBe('verb');
    await lookupWord(store, 'give up', fetcher);
    expect(calls).toBe(1);
  });

  it('mapLimit never runs more than `limit` at once and keeps the order', async () => {
    let running = 0;
    let peak = 0;
    const out = await mapLimit([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 5));
      running--;
      return n * 2;
    });
    expect(out).toEqual([2, 4, 6, 8, 10, 12, 14]);
    expect(peak).toBe(3);
  });
});
