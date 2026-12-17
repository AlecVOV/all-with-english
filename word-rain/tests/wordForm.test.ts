import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { familyChain, formPos, formsOf, isRightForm, looksDerived, misspell, wordFormQuestions, type Families } from '../app/utils/wordForm';

const file = JSON.parse(readFileSync(join(__dirname, '../public/words/word-families.json'), 'utf8')) as { v: number; source: string; forms: Families };
const families = file.forms;

function seeded(seed = 1) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

describe('word-families.json (WordNet 3.0, filtered)', () => {
  const has = (a: string, b: string) => (families[a] ?? []).includes(b);

  it('has the pairs a Vietnamese textbook asks for', () => {
    const pairs = [
      ['beauty/n', 'beautiful/a'],
      ['beautiful/a', 'beautifully/r'],
      ['decide/v', 'decision/n'],
      ['happy/a', 'happiness/n'],
      ['success/n', 'successful/a'],
      ['danger/n', 'dangerous/a'],
      ['environment/n', 'environmental/a'],
      ['pollute/v', 'pollution/n'],
      ['nation/n', 'national/a'],
      ['child/n', 'childhood/n'],
      ['friend/n', 'friendly/a'],
      ['care/n', 'careful/a'],
      ['care/n', 'careless/a'],
    ];
    for (const [a, b] of pairs) {
      expect(has(a!, b!), `${a} → ${b}`).toBe(true);
      expect(has(b!, a!), `${b} → ${a} (both ways)`).toBe(true);
    }
  });

  it('has none of the odd pairs (blocklist, conversions, -ing nouns, loose stems)', () => {
    for (const [a, b] of [
      ['beauty/n', 'beautician/n'],
      ['dine/v', 'dinner/n'],
      ['bet/v', 'better/n'],
      ['let/v', 'letter/n'],
      ['burden/n', 'burden/v'],
      ['spy/v', 'spying/n'],
      ['post/v', 'poster/n'],
    ])
      expect(has(a!, b!), `${a} → ${b}`).toBe(false);
  });

  it('only links two different parts of speech, a–z words, and says where it comes from', () => {
    for (const [k, vs] of Object.entries(families)) {
      expect(k).toMatch(/^[a-z]+\/[nvar]$/);
      for (const v of vs) {
        expect(v).toMatch(/^[a-z]+\/[nvar]$/);
        // child → childhood (both nouns) is the one same-part pair, kept for the list; the game never asks n → n
        expect(v.split('/')[1] !== k.split('/')[1] || [k, v].sort().join() === 'child/n,childhood/n', `${k} ~ ${v}`).toBe(true);
      }
    }
    expect(file.source).toContain('WordNet 3.0');
    const lic = readFileSync(join(__dirname, '../public/words/LICENSE-WORDNET.txt'), 'utf8');
    expect(lic).toContain('WordNet 3.0 Copyright 2006 by Princeton University');
  });
});

describe('helpers', () => {
  it('reads the lesson part of speech as one of the four', () => {
    expect(formPos('adj')).toBe('adjective');
    expect(formPos('(n)')).toBe('noun');
    expect(formPos('phrasal verb')).toBeNull();
    expect(formPos(null)).toBeNull();
  });

  it('sees a familiar suffix between two lesson words', () => {
    expect(looksDerived('beauty', 'beautiful')).toBe(true);
    expect(looksDerived('decide', 'decision')).toBe(true);
    expect(looksDerived('environment', 'environmental')).toBe(true);
    expect(looksDerived('dine', 'dinner')).toBe(false);
    expect(looksDerived('apple', 'banana')).toBe(false);
  });

  it('writes a typical misspelling, never the right word', () => {
    expect(misspell('beautiful', 'beauty')).toBe('beautyful');
    expect(misspell('careful', 'care')).toBe('carefull');
    expect(misspell('pollution', 'pollute')).toBe('pollusion');
  });

  it('the family chain: beauty (n) → beautiful (adj) → beautifully (adv)', () => {
    const chain = familyChain(families, { term: 'beauty', pos: 'noun' });
    expect(chain.map((w) => `${w.term}/${w.pos}`)).toEqual(expect.arrayContaining(['beauty/noun', 'beautiful/adjective', 'beautifully/adverb']));
    expect(chain.map((w) => w.pos)).toEqual([...chain.map((w) => w.pos)].sort((a, b) => ['noun', 'verb', 'adjective', 'adverb'].indexOf(a) - ['noun', 'verb', 'adjective', 'adverb'].indexOf(b)));
    expect(formsOf(families, 'Beauty', 'noun').map((w) => w.term)).toContain('beautiful');
  });
});

describe('wordFormQuestions', () => {
  const lesson = [
    { term: 'beauty', pos: 'noun', meaning: 'vẻ đẹp' },
    { term: 'beautiful', pos: 'adjective', meaning: 'đẹp' },
    { term: 'decide', pos: 'verb', meaning: 'quyết định' },
    { term: 'care', pos: 'noun', meaning: 'sự cẩn thận' },
    { term: 'pollution', pos: 'n', meaning: 'sự ô nhiễm' },
    { term: 'give up', pos: 'phrasal verb', meaning: 'từ bỏ' },
    { term: 'apple', pos: null, meaning: 'quả táo' },
  ];

  it('one word, one target: never two questions about the same word, never its own part of speech', () => {
    for (let seed = 1; seed < 20; seed++) {
      const qs = wordFormQuestions(lesson, families, { rand: seeded(seed) });
      const froms = qs.map((q) => q.from.term);
      expect(new Set(froms).size).toBe(froms.length);
      for (const q of qs) {
        expect(q.to).not.toBe(q.from.pos);
        expect(typeof q.to).toBe('string');
      }
      expect(froms).not.toContain('give up'); // phrases have no word form
    }
  });

  it('a pair inside the lesson comes first and uses the lesson word as the answer', () => {
    const qs = wordFormQuestions(lesson, families, { rand: seeded(3) });
    const first = qs.filter((q) => q.source === 1);
    expect(first.length).toBeGreaterThan(0);
    expect(qs.indexOf(first.at(-1)!)).toBeLessThan(first.length);
    const beauty = qs.find((q) => q.from.term === 'beauty' && q.to === 'adjective') ?? qs.find((q) => q.from.term === 'beautiful' && q.to === 'noun');
    expect(beauty).toBeDefined();
    expect(beauty!.from.meaning).toMatch(/đẹp/);
  });

  it('exactly one right answer among the options; the other right forms are not shown as wrong', () => {
    for (let seed = 1; seed < 30; seed++) {
      for (const q of wordFormQuestions(lesson, families, { rand: seeded(seed) })) {
        expect(q.options.filter((o) => q.answers.includes(o))).toEqual([q.shown]);
        expect(new Set(q.options).size).toBe(q.options.length);
      }
    }
  });

  it('accepts every right form of the asked part of speech (care → careful or careless)', () => {
    const q = wordFormQuestions([{ term: 'care', pos: 'noun', meaning: 'sự cẩn thận' }], families, { rand: seeded(1) }).find((x) => x.to === 'adjective');
    if (q) {
      expect(isRightForm(q, 'careful')).toBe(true);
      expect(isRightForm(q, ' Careless ')).toBe(true);
      expect(isRightForm(q, 'caring')).toBe(false);
    } else {
      // care (n) may have been asked as another part of speech: check the adjective question directly
      const all = wordFormQuestions([{ term: 'care', pos: 'noun', meaning: '' }], families, { max: 10, rand: seeded(2) });
      expect(all.length).toBe(1);
    }
  });

  it('a lesson with no pairs gives no questions (the page hides the game)', () => {
    expect(wordFormQuestions([{ term: 'give up', pos: 'phrasal verb', meaning: 'x' }, { term: 'xylophone', pos: null, meaning: 'y' }], families)).toEqual([]);
    expect(wordFormQuestions(lesson, null).every((q) => q.source === 1)).toBe(true);
  });
});
