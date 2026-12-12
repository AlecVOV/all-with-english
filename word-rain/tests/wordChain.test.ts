import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  checkWord,
  computerMove,
  HEARTS,
  lessonWordSet,
  longestWord,
  makeDictionary,
  needLetter,
  newGame,
  playWord,
  rareFinish,
  timeOut,
  wordPoints,
  type ChainState,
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
    expect(checkWord(s, 'eqwzz', dict)).toBe('unknown');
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
  it('plays a valid, unused word starting with the right letter', () => {
    const s = play(['apple']);
    for (const level of ['easy', 'medium', 'hard'] as const) {
      for (let seed = 1; seed < 30; seed++) {
        const m = computerMove(s, dict, level, 15, seeded(seed));
        if (m.word === null) continue;
        expect(checkWord(s, m.word, dict)).toBeNull();
        expect(m.thinkMs).toBeLessThan(15_000);
      }
    }
  });

  it('easy prefers short words', () => {
    const s = play(['apple']);
    const words = new Set(Array.from({ length: 40 }, (_, i) => computerMove(s, dict, 'easy', 15, seeded(i + 1)).word).filter(Boolean));
    for (const w of words) expect(w!.length).toBeLessThanOrEqual(5);
  });

  it('easy sometimes thinks too long, hard never does', () => {
    const s = play(['apple']);
    const easyFails = Array.from({ length: 200 }, (_, i) => computerMove(s, dict, 'easy', 15, seeded(i + 1))).filter((m) => m.word === null).length;
    expect(easyFails).toBeGreaterThan(0);
    expect(easyFails).toBeLessThan(60);
    for (let i = 1; i < 50; i++) expect(computerMove(s, dict, 'hard', 15, seeded(i)).word).not.toBeNull();
  });

  it('hard ends on the letter with the fewest answers left', () => {
    // needs "t": ten → n (nap, net used: nothing left) beats tax → x (xenon) and tree → e (many)
    const s = play(['nap', 'pen', 'net']);
    expect(computerMove(s, dict, 'hard', 15, seeded(3)).word).toBe('ten');
    // once xenon is used, tax leaves nothing to answer
    const w = play(['xenon', 'net']);
    expect(computerMove(w, dict, 'hard', 15, seeded(2)).word).toBe('tax');
  });

  it('gives up when nothing is left', () => {
    const s = play(['tax', 'xenon', 'nap', 'pen', 'net', 'ten']); // needs "n", none left
    expect(computerMove(s, dict, 'medium', 10).word).toBeNull();
  });
});

describe('the bundled word list', () => {
  const file = readFileSync(join(__dirname, '../public/words/en-common.txt'), 'utf8').trim().split(/\r?\n/);

  it('is a lowercase a–z list of 20–50 thousand words of 3+ letters', () => {
    expect(file.length).toBeGreaterThan(20_000);
    expect(file.length).toBeLessThan(50_000);
    expect(file.every((w) => /^[a-z]{3,}$/.test(w))).toBe(true);
    expect(new Set(file).size).toBe(file.length);
    for (const w of ['apple', 'email', 'knife', 'egg']) expect(file).toContain(w);
  });

  it('ships with its license notice', () => {
    const lic = readFileSync(join(__dirname, '../public/words/LICENSE-SCOWL.txt'), 'utf8');
    expect(lic).toContain('Copyright 2000-2026 by Kevin Atkinson');
    expect(lic).toContain('Permission to use, copy, modify, distribute, and sell');
  });
});
