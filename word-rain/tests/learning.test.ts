import { describe, expect, it, vi } from 'vitest';
import { addDays, dayKey, readJson, type Store } from '../app/utils/localStore';
import { boxCounts, dueWords, grade, loadSrs, saveSrs, BOX_DAYS, MAX_BOX } from '../app/utils/srs';
import { BADGES, liveStreak, loadStats, loadStreak, loadUnlocked, recordActivity, type Activity } from '../app/utils/achievements';
import { cachedInfo, lookupWord, parseEntries } from '../app/utils/dictionary';
import { loadLesson, loadList, MAX_LESSONS, saveLesson, saveList } from '../app/utils/lessonCache';

function memStore(): Store & { data: Record<string, string> } {
  const data: Record<string, string> = {};
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => void (data[k] = v) };
}

describe('readJson (damaged entries, audit F2)', () => {
  it('falls back when the stored JSON has another shape than the fallback', () => {
    const s = memStore();
    s.data.k = 'null';
    expect(readJson(s, 'k', [])).toEqual([]);
    expect(readJson(s, 'k', {})).toEqual({});
    s.data.k = '5';
    expect(readJson(s, 'k', [] as string[])).toEqual([]);
    s.data.k = '[1]';
    expect(readJson(s, 'k', {})).toEqual({});
    s.data.k = '{"a":1}';
    expect(readJson(s, 'k', [])).toEqual([]);
    expect(readJson(s, 'k', {})).toEqual({ a: 1 });
    s.data.k = '"x"';
    expect(readJson(s, 'k', 0)).toBe(0);
  });

  it('keeps a value of the right shape, and anything when the fallback is null', () => {
    const s = memStore();
    s.data.k = '["a"]';
    expect(readJson(s, 'k', [])).toEqual(['a']);
    s.data.k = '"teacher"';
    expect(readJson(s, 'k', null)).toBe('teacher');
  });

  it('loaders do not throw on valid JSON of the wrong type', () => {
    const s = memStore();
    s.data['wordrain:streak'] = 'null';
    s.data['wordrain:stats'] = 'null';
    s.data['wordrain:dict'] = 'null';
    expect(() => loadStreak(s)).not.toThrow();
    expect(() => loadStats(s)).not.toThrow();
    expect(() => cachedInfo(s, 'cat')).not.toThrow();
    expect(cachedInfo(s, 'cat')).toBeUndefined();
  });
});

describe('localStore days', () => {
  it('formats local days and adds across months and years', () => {
    expect(dayKey(new Date(2026, 0, 5))).toBe('2026-01-05');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});

describe('srs', () => {
  const today = '2026-12-11';
  const words = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

  it('new words are due; a remembered word waits longer each time', () => {
    let s = grade(undefined, true, today);
    expect(s).toEqual({ box: 1, due: addDays(today, BOX_DAYS[0]) });
    s = grade(s, true, today);
    expect(s).toEqual({ box: 2, due: addDays(today, BOX_DAYS[1]) });
    for (let i = 0; i < 10; i++) s = grade(s, true, today);
    expect(s.box).toBe(MAX_BOX);
    expect(s.due).toBe(addDays(today, BOX_DAYS[MAX_BOX - 1]));
  });

  it('a forgotten word goes back to box 1, due today', () => {
    expect(grade({ box: 4, due: today }, false, today)).toEqual({ box: 1, due: today });
  });

  it('lists only the words due today', () => {
    const state = { a: { box: 2, due: addDays(today, 1) }, b: { box: 1, due: today } };
    expect(dueWords(words, state, today).map((w) => w.id)).toEqual(['b', 'c']);
    expect(boxCounts(words, state)).toEqual([1, 1, 1, 0, 0, 0]);
  });

  it('saves per lesson and ignores broken data', () => {
    const store = memStore();
    saveSrs(store, 'L1', { a: { box: 3, due: today } });
    expect(loadSrs(store, 'L1')).toEqual({ a: { box: 3, due: today } });
    expect(loadSrs(store, 'L2')).toEqual({});
    store.setItem('wordrain:srs:L3', '{"a":{"box":"x"},"b":{"box":9,"due":"2026-01-01"}}');
    expect(loadSrs(store, 'L3')).toEqual({ b: { box: MAX_BOX, due: '2026-01-01' } });
    store.setItem('wordrain:srs:L4', 'not json');
    expect(loadSrs(store, 'L4')).toEqual({});
  });
});

describe('achievements', () => {
  const round = (over: Partial<Extract<Activity, { kind: 'round' }>> = {}): Activity => ({
    kind: 'round',
    cleared: 10,
    maxCombo: 4,
    completed: true,
    misses: 2,
    rule: 'practice',
    style: 'type',
    bossWon: false,
    ...over,
  });

  it('counts a streak of consecutive days and keeps the best', () => {
    const store = memStore();
    expect(recordActivity(store, round(), '2026-12-01').streak).toEqual({ last: '2026-12-01', count: 1, best: 1 });
    expect(recordActivity(store, round(), '2026-12-01').streakUp).toBe(false); // same day
    recordActivity(store, round(), '2026-12-02');
    expect(recordActivity(store, round(), '2026-12-03').streak.count).toBe(3);
    const broken = recordActivity(store, round(), '2026-12-05');
    expect(broken.streak).toEqual({ last: '2026-12-05', count: 1, best: 3 });
    expect(loadStats(store).daysPlayed).toBe(4);
  });

  it('a streak is still alive the next day, gone after a missed day', () => {
    const s = { last: '2026-12-10', count: 4, best: 4 };
    expect(liveStreak(s, '2026-12-10')).toBe(4);
    expect(liveStreak(s, '2026-12-11')).toBe(4);
    expect(liveStreak(s, '2026-12-12')).toBe(0);
    expect(liveStreak(loadStreak(null), '2026-12-12')).toBe(0);
  });

  it('adds up stats from every kind of activity', () => {
    const store = memStore();
    recordActivity(store, round({ maxCombo: 12, bossWon: true, misses: 0, rule: 'lives', style: 'listen' }), '2026-12-01');
    recordActivity(store, round({ completed: false, cleared: 3 }), '2026-12-01');
    recordActivity(store, { kind: 'match' }, '2026-12-01');
    recordActivity(store, { kind: 'spell', score: 10, total: 10 }, '2026-12-01');
    recordActivity(store, { kind: 'spell', score: 9, total: 10 }, '2026-12-01');
    recordActivity(store, { kind: 'review', cards: 7 }, '2026-12-01');
    expect(loadStats(store)).toMatchObject({
      wordsCleared: 13,
      roundsCleared: 1,
      bestCombo: 12,
      bossesDefeated: 1,
      flawlessRounds: 1,
      livesCleared: 1,
      listenCleared: 1,
      matchesDone: 1,
      perfectSpells: 1,
      cardsReviewed: 7,
      daysPlayed: 1,
    });
  });

  it('unlocks each badge once', () => {
    const store = memStore();
    const first = recordActivity(store, round({ bossWon: true }), '2026-12-01');
    expect(first.newBadges.map((b) => b.id)).toEqual(expect.arrayContaining(['first-clear', 'boss-1']));
    expect(recordActivity(store, round({ bossWon: true }), '2026-12-01').newBadges.map((b) => b.id)).not.toContain('boss-1');
    expect(loadUnlocked(store)).toEqual(expect.arrayContaining(['first-clear', 'boss-1']));
  });

  it('badge ids are unique', () => {
    expect(new Set(BADGES.map((b) => b.id)).size).toBe(BADGES.length);
  });
});

describe('dictionary', () => {
  const sample = [
    {
      phonetic: '/ˈæp.əl/',
      phonetics: [{ text: '/ˈæp.əl/', audio: 'https://api.dictionaryapi.dev/media/pronunciations/en/apple-uk.mp3' }, { audio: 'https://api.dictionaryapi.dev/media/pronunciations/en/apple-us.mp3' }],
      meanings: [{ definitions: [{ definition: 'A fruit.' }, { definition: 'Something.', example: 'She ate an apple.' }] }],
    },
  ];

  it('picks IPA, US audio and a definition with an example', () => {
    expect(parseEntries(sample)).toEqual({
      ipa: '/ˈæp.əl/',
      audio: 'https://api.dictionaryapi.dev/media/pronunciations/en/apple-us.mp3',
      definition: 'Something.',
      example: 'She ate an apple.',
      partOfSpeech: null,
      gloss: 'A fruit.',
    });
    expect(parseEntries({ title: 'No Definitions Found' })).toBeNull();
    expect(parseEntries([{}])).toBeNull();
  });

  it('asks once per word, caches "not found", retries after a network error', async () => {
    const store = memStore();
    const ok = vi.fn(async () => new Response(JSON.stringify(sample), { status: 200 }));
    expect((await lookupWord(store, ' Apple ', ok))?.ipa).toBe('/ˈæp.əl/');
    await lookupWord(store, 'apple', ok);
    expect(ok).toHaveBeenCalledTimes(1);
    expect(ok.mock.calls[0]![0]).toBe('https://api.dictionaryapi.dev/api/v2/entries/en/apple');

    const missing = vi.fn(async () => new Response('{}', { status: 404 }));
    expect(await lookupWord(store, 'zzqx', missing)).toBeNull();
    expect(cachedInfo(store, 'zzqx')).toBeNull();

    const down = vi.fn(async () => {
      throw new TypeError('offline');
    });
    expect(await lookupWord(store, 'pear', down)).toBeNull();
    expect(cachedInfo(store, 'pear')).toBeUndefined();
  });
});

describe('lessonCache', () => {
  it('keeps the lesson list and lessons, dropping extra fields', () => {
    const store = memStore();
    saveList(store, [{ id: 's1', title: 'Unit 1', wordCount: 2, createdAt: '2026-01-01', folderId: 'f1', owner: 'x' } as never]);
    expect(loadList(store)).toEqual([{ id: 's1', title: 'Unit 1', wordCount: 2, createdAt: '2026-01-01', folderId: 'f1' }]);
    saveLesson(store, { wordSet: { id: 's1', title: 'Unit 1' }, words: [{ id: 'w', term: 'a', meaning: 'b', order: 0, extra: 1 } as never] });
    expect(loadLesson(store, 's1')?.words).toEqual([{ id: 'w', term: 'a', meaning: 'b', order: 0 }]);
    expect(loadLesson(store, 'nope')).toBeNull();
  });

  it('remembers only the most recent lessons', () => {
    const data: Record<string, string> = {};
    const store = { getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => void (data[k] = v), removeItem: (k: string) => void delete data[k] };
    for (let i = 0; i < MAX_LESSONS + 3; i++) saveLesson(store, { wordSet: { id: `s${i}`, title: 't' }, words: [] });
    expect(loadLesson(store, 's0')).toBeNull();
    expect(loadLesson(store, `s${MAX_LESSONS + 2}`)).not.toBeNull();
  });
});
