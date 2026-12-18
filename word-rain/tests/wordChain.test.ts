import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  afterLookup,
  chainSeconds,
  checkWord,
  computerMove,
  costsHeart,
  DEFAULT_SECONDS,
  HEARTS,
  loadChainSeconds,
  saveChainSeconds,
  SECONDS_CHOICES,
  skippedText,
  THINK_MARGIN_MS,
  type ComputerWords,
  type Difficulty,
  lessonWordSet,
  longestWord,
  makeDictionary,
  needLetter,
  newGame,
  playWord,
  rareFinish,
  rejectText,
  timeOut,
  wordPoints,
  type ChainState,
  type Invalid,
} from '../app/utils/wordChain';

function seeded(seed = 1) {
  let s = seed * 7919;
  const next = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  next(); // the first value of a small seed is tiny: skip it
  return next;
}

const LIST = ['apple', 'email', 'lick', 'kick', 'knife', 'egg', 'gate', 'eagle', 'elk', 'kite', 'tax', 'tree', 'xenon', 'nap', 'pen', 'net', 'ten'];
const dict = makeDictionary(LIST);

/** play a sequence of words, all expected valid */
function play(words: string[], start: ChainState = newGame()) {
  return words.reduce((s, w) => {
    const r = playWord(s, w, dict);
    if (!r.ok) throw new Error(`${w}: ${r.reason}`);
    return r.state;
  }, start);
}

describe('word chain rules', () => {
  it('chains words by their last letter', () => {
    const s = play(['apple', 'email', 'lick', 'kick', 'knife', 'egg']);
    expect(s.chain.map((e) => e.by)).toEqual(['A', 'B', 'A', 'B', 'A', 'B']);
    expect(needLetter(s)).toBe('g');
    expect(s.turn).toBe('A');
    expect(s.turnNo).toBe(6);
  });

  it('says why a word is refused', () => {
    const s = play(['apple']);
    expect(checkWord(s, 'Email ', dict)).toBeNull();
    expect(checkWord(s, 'e-mail', dict)).toBe('unverified'); // not in the word list: needs a lookup
    expect(checkWord(s, 'éclair', dict)).toBe('letters');
    expect(checkWord(s, 'e2e', dict)).toBe('letters');
    expect(checkWord(s, 'eat and drink and sleep', dict)).toBe('long');
    expect(checkWord(s, 'eg', dict)).toBe('short');
    expect(checkWord(s, 'knife', dict)).toBe('start');
    // round 10: a word outside the list is looked up online first; a word no dictionary has is 'unknown' (no heart since fix/chain-heart-rule)
    expect(checkWord(s, 'eqwzz', dict)).toBe('unverified');
    expect(checkWord(s, 'eqwzz', dict, new Set(), new Set(['eqwzz']))).toBe('unknown');
    const t = play(['egg', 'gate', 'eagle'], newGame());
    expect(checkWord(t, 'egg', dict)).toBe('used');
  });

  it('an invalid word costs a heart and keeps the turn', () => {
    const s = play(['apple']);
    const r = playWord(s, 'knife', dict);
    expect(r.ok).toBe(false);
    expect(r.state.hearts).toEqual({ A: HEARTS, B: HEARTS - 1 });
    expect(r.state.turn).toBe('B');
    expect(r.state.chain).toHaveLength(1);
  });

  it('running out of time costs a heart and passes the turn', () => {
    const s = timeOut(play(['apple']));
    expect(s.hearts.B).toBe(HEARTS - 1);
    expect(s.turn).toBe('A');
    expect(needLetter(s)).toBe('e'); // A now has to answer the same letter
  });

  it('the last heart ends the game', () => {
    let s = play(['tax']);
    for (let i = 0; i < HEARTS; i++) s = timeOut({ ...s, turn: 'B' });
    expect(s.winner).toBe('A');
    expect(rareFinish(s)).toBe(true); // A won with "tax"
    expect(timeOut(s)).toBe(s);
    expect(playWord(s, 'xenon', dict).ok).toBe(false);
  });

  it('scores 10 + 2 per letter, doubled for lesson words', () => {
    expect(wordPoints('apple', false)).toBe(20);
    expect(wordPoints('apple', true)).toBe(40);
    const r = playWord(newGame(), 'apple', dict, new Set(['apple']));
    expect(r.ok && r.entry).toMatchObject({ lesson: true, points: 40 });
    expect(r.state.scores.A).toBe(40);
  });

  it('takes the lesson’s words and phrases; only single words go into the word list', () => {
    const lesson = lessonWordSet(['Chore', 'look after', "don’t", 'go', 'take care of somebody', 'a b c d e']);
    expect([...lesson]).toEqual(['chore', 'look after', "don't", 'take care of somebody']);
    const d = makeDictionary(LIST, lesson);
    expect(d.has('chore')).toBe(true);
    expect(d.has('look after')).toBe(false);
  });

  it('measures the longest word', () => {
    const s = play(['apple', 'email', 'lick', 'knife']);
    expect(longestWord(s)).toBe(5);
    expect(longestWord(s, 'B')).toBe(5);
  });
});

describe('phrases (round 6)', () => {
  const lesson = lessonWordSet(['ice cream', 'give up']);

  it('a lesson phrase is valid and chains on its last letter', () => {
    const s = play(['tree']);
    expect(needLetter(s)).toBe('e');
    const r = playWord(s, 'Ice  Cream', dict, lesson);
    expect(r.ok).toBe(false); // starts with i, not e
    const t = play(['apple', 'egg']);
    const ok = playWord(t, 'give up', dict, lesson);
    expect(ok.ok && ok.entry).toMatchObject({ word: 'give up', lesson: true });
    expect(needLetter(ok.state)).toBe('p');
  });

  it('the start/end letter skips punctuation', () => {
    const s = play(['egg', 'gate']);
    const r = playWord(s, "e-mail", dict, new Set(), new Set(['e-mail']));
    expect(r.ok).toBe(true);
    expect(needLetter(r.state)).toBe('l');
  });

  it('a phrase outside the lesson needs a lookup first, and costs no heart meanwhile', () => {
    const s = play(['apple']);
    const r = playWord(s, 'eat out', dict, lesson);
    expect(r).toMatchObject({ ok: false, reason: 'unverified' });
    expect(r.state).toBe(s);
    const found = playWord(s, 'eat out', dict, lesson, new Set(['eat out']));
    expect(found.ok && found.entry).toMatchObject({ word: 'eat out', checked: true, lesson: false });
  });

  it('scores letters only, not spaces', () => {
    expect(wordPoints('ice cream', false)).toBe(10 + 2 * 8);
    expect(wordPoints("don't", false)).toBe(10 + 2 * 4);
  });

  it('does not allow the same phrase twice, whatever the spacing or case', () => {
    const s = playWord(play(['apple', 'egg']), 'give up', dict, lesson).state;
    // B answers "pig" (ends in g), so "give up" would fit again
    const t: ChainState = { ...s, chain: [...s.chain, { word: 'pig', by: 'B', points: 16, lesson: false }], turn: 'A' };
    expect(checkWord(t, 'GIVE   UP', dict, lesson)).toBe('used');
  });

  it('measures phrases by their letters', () => {
    const s = play(['apple', 'egg']);
    const r = playWord(s, 'give up', dict, lesson);
    expect(longestWord(r.state, 'A')).toBe(6);
  });
});

describe('the computer', () => {
  /** the old tests' list doubles as every computer list */
  const cpu: ComputerWords = { basic: dict, common: dict, full: dict };

  it('plays a valid, unused word starting with the right letter', () => {
    const s = play(['apple']);
    for (const level of ['easy', 'medium', 'hard'] as const) {
      for (let seed = 1; seed < 30; seed++) {
        const m = computerMove(s, cpu, level, 20, seeded(seed));
        expect(m.word).not.toBeNull();
        expect(checkWord(s, m.word!, dict)).toBeNull();
        expect(m.thinkMs).toBeLessThan(20_000 - THINK_MARGIN_MS);
      }
    }
  });

  it('easy prefers short words that are easy to answer', () => {
    const s = play(['apple']);
    const words = new Set(Array.from({ length: 40 }, (_, i) => computerMove(s, cpu, 'easy', 30, seeded(i + 1)).word));
    for (const w of words) expect(w!.length).toBeLessThanOrEqual(6);
  });

  it('easy likes the lesson’s words', () => {
    const s = play(['apple']); // needs "e"
    const words = Array.from({ length: 100 }, (_, i) => computerMove(s, { ...cpu, lesson: ['eagle', 'give up'] }, 'easy', 30, seeded(i + 1)).word);
    expect(words.filter((w) => w === 'eagle').length).toBeGreaterThan(40);
    expect(words).not.toContain('give up'); // the computer plays single words only
  });

  it('falls back to a bigger list when its own has nothing for the letter', () => {
    const basic = makeDictionary(['apple', 'egg']);
    const common = makeDictionary(['apple', 'egg', 'gate']);
    const s = play(['egg']); // needs "g"
    expect(computerMove(s, { basic, common, full: dict }, 'easy', 20, seeded(1)).word).toBe('gate');
    const t = play(['egg', 'gate', 'eagle']); // needs "e": only "email", "elk" left, in the full list
    const w = computerMove(t, { basic, common, full: dict }, 'medium', 20, seeded(1)).word;
    expect(['email', 'elk']).toContain(w);
  });

  it('hard ends on the letter with the fewest answers left', () => {
    // needs "t": ten → n (nap, net used: nothing left) beats tax → x (xenon) and tree → e (many)
    const s = play(['nap', 'pen', 'net']);
    expect(computerMove(s, cpu, 'hard', 30, seeded(3)).word).toBe('ten');
    // once xenon is used, tax leaves nothing to answer
    const w = play(['xenon', 'net']);
    expect(computerMove(w, cpu, 'hard', 30, seeded(2)).word).toBe('tax');
  });

  it('only gives up when no list has a word left', () => {
    const s = play(['tax', 'xenon', 'nap', 'pen', 'net', 'ten']); // needs "n", none left
    expect(computerMove(s, cpu, 'medium', 20).word).toBeNull();
  });

  describe('1 000 random turns per level with the real word lists', () => {
    const read = (f: string) => readFileSync(join(__dirname, `../public/words/${f}`), 'utf8').trim().split(/\r?\n/);
    const full = makeDictionary(read('en-full.txt'));
    const lists: ComputerWords = { basic: makeDictionary(read('en-basic.txt')), common: makeDictionary(read('en-common.txt')), full };
    const rand = seeded(42);
    const randomWord = () => {
      const l = 'abcdefghijklmnoprstuwy'[Math.floor(rand() * 22)]!;
      const words = full.startingWith(l);
      return words[Math.floor(rand() * words.length)]!;
    };

    for (const level of ['easy', 'medium', 'hard'] as Difficulty[]) {
      it(`${level}: never passes while a word is left, always answers 2 s before the clock`, () => {
        for (let i = 0; i < 1000; i++) {
          const seconds = SECONDS_CHOICES[i % SECONDS_CHOICES.length]!;
          // a random game: 1–12 random words played so far
          let s = newGame();
          const n = 1 + Math.floor(rand() * 12);
          for (let k = 0; k < n; k++) {
            const r = playWord({ ...s, chain: [] }, randomWord(), full);
            if (r.ok) s = { ...s, chain: [...s.chain, { ...r.entry, by: s.turn }], turn: s.turn === 'A' ? 'B' : 'A', turnNo: s.turnNo + 1 };
          }
          const m = computerMove(s, lists, level, seconds, rand);
          expect(m.word, `turn ${i}`).not.toBeNull();
          expect(checkWord(s, m.word!, full), `${m.word} after ${s.chain.at(-1)?.word}`).toBeNull();
          expect(m.thinkMs).toBeLessThan(seconds * 1000 - 2000);
          expect(m.thinkMs).toBeGreaterThanOrEqual(0);
        }
      }, 20_000); // ~3 s alone, slower when every test file runs at once
    }
  });
});

describe('seconds per turn (round 10: 20 / 30 / 40)', () => {
  it('offers 20, 30, 40 with 30 by default', () => {
    expect([...SECONDS_CHOICES]).toEqual([20, 30, 40]);
    expect(DEFAULT_SECONDS).toBe(30);
  });

  it('an old choice (10, 15) or junk becomes 30; 20 and 40 stay', () => {
    expect(chainSeconds('10')).toBe(30);
    expect(chainSeconds(15)).toBe(30);
    expect(chainSeconds('abc')).toBe(30);
    expect(chainSeconds(null)).toBe(30);
    expect(chainSeconds('20')).toBe(20);
    expect(chainSeconds(40)).toBe(40);
  });

  it('is remembered on this device', () => {
    const data: Record<string, string> = { 'wordrain:chain-seconds': '15' };
    const store = { getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => void (data[k] = v) };
    expect(loadChainSeconds(store)).toBe(30);
    saveChainSeconds(store, 40);
    expect(loadChainSeconds(store)).toBe(40);
    expect(loadChainSeconds(null)).toBe(30);
    const broken = { getItem: () => { throw new Error('denied'); } };
    expect(loadChainSeconds(broken)).toBe(30);
  });
});

describe('looking a word up (round 10)', () => {
  it('found: playable and marked checked; a single word nobody has is refused without a heart', () => {
    const s = play(['apple']);
    const verified = new Set<string>();
    const missing = new Set<string>();
    expect(afterLookup('Eclipse', 'found', verified, missing)).toBe('play');
    const r = playWord(s, 'eclipse', dict, new Set(), verified, missing);
    expect(r.ok && r.entry).toMatchObject({ word: 'eclipse', checked: true });

    expect(afterLookup('eqwzz', 'missing', verified, missing)).toBe('play');
    const bad = playWord(s, 'eqwzz', dict, new Set(), verified, missing);
    expect(bad).toMatchObject({ ok: false, reason: 'unknown' });
    expect(bad.state.hearts.B).toBe(HEARTS);
    expect(bad.state).toBe(s);
  });

  it('a lookup that failed, or a phrase nobody has, costs nothing', () => {
    const verified = new Set<string>();
    const missing = new Set<string>();
    expect(afterLookup('sightseeing', 'error', verified, missing)).toBe('skip');
    expect(afterLookup('eat lots', 'missing', verified, missing)).toBe('skip');
    expect(verified.size + missing.size).toBe(0);
    expect(skippedText('sightseeing', 'error')).toContain('Không mất tim');
    expect(skippedText('eat lots', 'missing')).toContain('không thấy trong từ điển');
  });

  it('a word from the list or the lesson is never marked checked', () => {
    const s = play(['apple']);
    const r = playWord(s, 'egg', dict);
    expect(r.ok && r.entry.checked).toBeUndefined();
  });
});

describe('which mistakes cost a heart (fix/chain-heart-rule)', () => {
  it('a word no dictionary has: no heart, the turn stays, nothing changes (the clock keeps running)', () => {
    const s = play(['apple']);
    const r = playWord(s, 'eqwzz', dict, new Set(), new Set(), new Set(['eqwzz']));
    expect(r).toMatchObject({ ok: false, reason: 'unknown' });
    // the very same state: same turn, same turnNo (an online client has nothing to write), same hearts
    expect(r.state).toBe(s);
    expect(r.state.turn).toBe('B');
    expect(r.state.hearts).toEqual({ A: HEARTS, B: HEARTS });
    // the turn goes on: a real word is still accepted, and running out of time still costs a heart
    expect(playWord(r.state, 'egg', dict).ok).toBe(true);
    expect(timeOut(r.state).hearts.B).toBe(HEARTS - 1);
  });

  it('many unknown words in a row never end the game', () => {
    const missing = new Set(['eqwzz', 'ezzzq', 'exqqz', 'ezqzq']);
    let s = play(['apple']);
    for (const w of missing) s = playWord(s, w, dict, new Set(), new Set(), missing).state;
    expect(s.winner).toBeNull();
    expect(s.hearts.B).toBe(HEARTS);
  });

  it('a wrong first letter, a word used before and a badly formed entry still cost a heart and keep the turn', () => {
    const s = play(['apple', 'egg', 'gate']); // B to move, needs e
    const cases: [string, Invalid][] = [
      ['knife', 'start'],
      ['egg', 'used'],
      ['e2e', 'letters'],
      ['eat and drink and sleep', 'long'],
      ['eg', 'short'],
    ];
    for (const [word, reason] of cases) {
      const r = playWord(s, word, dict);
      expect(r, word).toMatchObject({ ok: false, reason });
      expect(r.state.hearts.B, word).toBe(HEARTS - 1);
      expect(r.state.turn, word).toBe('B');
      expect(r.state.turnNo, word).toBe(s.turnNo + 1);
    }
  });

  it('costsHeart', () => {
    expect(costsHeart('unknown')).toBe(false);
    expect(costsHeart('unverified')).toBe(false);
    for (const r of ['start', 'used', 'letters', 'short', 'long'] as const) expect(costsHeart(r)).toBe(true);
  });

  it('says so in the message', () => {
    expect(rejectText(' Eqwzz', 'unknown')).toBe('“eqwzz” chưa có trong từ điển, thử từ khác nhé (không mất tim).');
    expect(rejectText('knife', 'start')).toBe('“knife”: sai chữ đầu. Mất 1 tim.');
    expect(rejectText('egg', 'used')).toBe('“egg”: từ này đã dùng rồi. Mất 1 tim.');
    expect(rejectText('eg', 'short')).toContain('Mất 1 tim');
  });
});

describe('the bundled word lists', () => {
  const read = (f: string) => readFileSync(join(__dirname, `../public/words/${f}`), 'utf8').trim().split(/\r?\n/);
  const full = read('en-full.txt');
  const common = read('en-common.txt');
  const basic = read('en-basic.txt');

  it('are lowercase a–z lists of 3+ letter words without repeats', () => {
    for (const [name, list, min, max] of [
      ['full', full, 70_000, 100_000],
      ['common', common, 30_000, 50_000],
      ['basic', basic, 8_000, 15_000],
    ] as const) {
      expect(list.length, name).toBeGreaterThan(min);
      expect(list.length, name).toBeLessThan(max);
      expect(list.every((w) => /^[a-z]{3,}$/.test(w)), name).toBe(true);
      expect(new Set(list).size, name).toBe(list.length);
    }
    for (const w of ['apple', 'email', 'knife', 'egg']) expect(common).toContain(w);
  });

  it('the full list has US and GB spellings and inflected forms ("sightseeing" was missing before)', () => {
    const set = new Set(full);
    for (const w of ['sightseeing', 'colour', 'color', 'favourite', 'favorite', 'organise', 'organize', 'apples', 'played', 'playing', 'cocktail']) expect(set.has(w), w).toBe(true);
  });

  it("the computer's lists are inside the player's, so its words are always valid", () => {
    const set = new Set(full);
    expect(common.filter((w) => !set.has(w))).toEqual([]);
    expect(basic.filter((w) => !set.has(w))).toEqual([]);
  });

  it('ships with its license notice', () => {
    const lic = readFileSync(join(__dirname, '../public/words/LICENSE-SCOWL.txt'), 'utf8');
    expect(lic).toContain('Copyright 2000-2026 by Kevin Atkinson');
    expect(lic).toContain('Permission to use, copy, modify, distribute, and sell');
  });
});
