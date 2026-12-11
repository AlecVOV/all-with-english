import { describe, expect, it } from 'vitest';
import { createMatchGame, dealMatch, dealSpell, gapWord, MATCH_PAIRS, spellCorrect } from '../app/utils/miniGames';

function seeded(seed = 1) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

const words = Array.from({ length: 9 }, (_, i) => ({ id: `w${i}`, term: `word${i}`, meaning: `nghĩa ${i}` }));

describe('dealMatch', () => {
  it('deals two cards per pair, at most MATCH_PAIRS pairs', () => {
    const cards = dealMatch(words, MATCH_PAIRS, seeded(2));
    expect(cards).toHaveLength(MATCH_PAIRS * 2);
    for (const c of cards) expect(cards.filter((x) => x.pairId === c.pairId)).toHaveLength(2);
  });

  it('skips words that would make two cards look the same', () => {
    const dup = [
      { id: 'a', term: 'big', meaning: 'to' },
      { id: 'b', term: 'large', meaning: 'To ' },
      { id: 'c', term: 'small', meaning: 'nhỏ' },
    ];
    const cards = dealMatch(dup, 6, seeded(3));
    expect(cards).toHaveLength(4);
  });
});

describe('createMatchGame', () => {
  const cards = [
    { key: 'a:t', pairId: 'a', side: 'term' as const, text: 'apple' },
    { key: 'b:t', pairId: 'b', side: 'term' as const, text: 'pear' },
    { key: 'a:m', pairId: 'a', side: 'meaning' as const, text: 'táo' },
    { key: 'b:m', pairId: 'b', side: 'meaning' as const, text: 'lê' },
  ];

  it('matches a pair and finishes when every pair is found', () => {
    const g = createMatchGame(cards);
    expect(g.flip(0)).toBe('open');
    expect(g.flip(2)).toBe('match');
    expect(g.isMatched(0)).toBe(true);
    expect(g.flip(1)).toBe('open');
    expect(g.flip(3)).toBe('match');
    expect(g.done).toBe(true);
    expect(g.moves).toBe(2);
  });

  it('a miss keeps both cards up until closed, and blocks a third card', () => {
    const g = createMatchGame(cards);
    g.flip(0);
    expect(g.flip(1)).toBe('miss');
    expect(g.flip(2)).toBeNull();
    expect(g.open).toEqual([0, 1]);
    g.closeMissed();
    expect(g.open).toEqual([]);
    expect(g.moves).toBe(1);
  });

  it('ignores the same card twice and cards already matched', () => {
    const g = createMatchGame(cards);
    g.flip(0);
    expect(g.flip(0)).toBeNull();
    g.flip(2);
    expect(g.flip(0)).toBeNull();
  });
});

describe('gapWord', () => {
  it('keeps the first letter and hides some others', () => {
    const p = gapWord('Elephant', seeded(5));
    expect(p[0]).toBe('e');
    expect(p).toHaveLength(8);
    expect(p).toContain('_');
    // every shown letter is where it was
    [...p].forEach((ch, i) => ch !== '_' && expect(ch).toBe('elephant'[i]));
  });

  it('never hides spaces or apostrophes', () => {
    for (let seed = 1; seed < 20; seed++) {
      const p = gapWord("don't give up", seeded(seed));
      expect(p[3]).toBe("'");
      expect(p[5]).toBe(' ');
      expect(p[10]).toBe(' ');
    }
  });

  it('hides at least one letter of a short word', () => {
    expect(gapWord('go', seeded(1))).toBe('g_');
    expect(gapWord('a', seeded(1))).toBe('a');
  });
});

describe('dealSpell / spellCorrect', () => {
  it('asks up to 10 different words', () => {
    const q = dealSpell([...words, ...words.map((w) => ({ ...w, id: `${w.id}x` }))], 10, seeded(7));
    expect(q).toHaveLength(10);
    expect(new Set(q.map((x) => x.id)).size).toBe(10);
    expect(dealSpell(words.slice(0, 3))).toHaveLength(3);
  });

  it('checks the answer like the main game', () => {
    expect(spellCorrect("don't", 'Don’t ')).toBe(true);
    expect(spellCorrect('apple', 'aple')).toBe(false);
    expect(spellCorrect('apple', '  ')).toBe(false);
  });
});
