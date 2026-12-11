import { describe, expect, it } from 'vitest';
import { BOSS_KINDS, BOSS_POINTS_PER_WORD, BOSS_SECONDS, bossKindFor, pickBossWords, scramble, useBoss, type BossWord } from '../app/composables/useBoss';

/** Deterministic pseudo-random numbers in [0, 1). */
function seeded(seed = 1) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

const sorted = (s: string) => [...s].sort().join('');

const words = Array.from({ length: 8 }, (_, i) => ({ id: `w${i}`, term: `word${i}x`, meaning: `nghĩa ${i}` }));

describe('scramble', () => {
  it('keeps the same letters but changes the order', () => {
    const out = scramble('Elephant', seeded(3));
    expect(sorted(out)).toBe(sorted('elephant'));
    expect(out).not.toBe('elephant');
  });

  it('shuffles each part of a phrase on its own and keeps the spaces', () => {
    const out = scramble('look after', seeded(7));
    const [a, b] = out.split(' ');
    expect(sorted(a!)).toBe(sorted('look'));
    expect(sorted(b!)).toBe(sorted('after'));
  });

  it('gives back words that cannot change', () => {
    expect(scramble('a')).toBe('a');
    expect(scramble('ee')).toBe('ee');
  });
});

describe('pickBossWords', () => {
  it('picks 3 to 5 words', () => {
    for (let seed = 1; seed < 40; seed++) {
      const n = pickBossWords(words, [], seeded(seed)).length;
      expect(n).toBeGreaterThanOrEqual(3);
      expect(n).toBeLessThanOrEqual(5);
    }
  });

  it('uses the whole lesson when it has fewer words', () => {
    expect(pickBossWords(words.slice(0, 2), [], seeded(2))).toHaveLength(2);
    expect(pickBossWords([], [])).toEqual([]);
  });

  it('puts missed words first', () => {
    const picked = pickBossWords(words, ['w5', 'w6'], seeded(4));
    expect(picked.slice(0, 2).map((w) => w.id).sort()).toEqual(['w5', 'w6']);
  });

  it('never repeats a word', () => {
    const ids = pickBossWords(words, [], seeded(9)).map((w) => w.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('useBoss', () => {
  const fight: BossWord[] = [
    { id: '1', term: 'apple', meaning: 'quả táo', scrambled: 'pplea' },
    { id: '2', term: "don't", meaning: 'đừng', scrambled: "t'ndo" },
    { id: '3', term: 'look after', meaning: 'chăm sóc', scrambled: 'oolk tefar' },
  ];

  it('wins after every word is typed, with a bonus per word', () => {
    const boss = useBoss();
    boss.start(fight);
    expect(boss.submit('Apple ')).toBe('hit');
    expect(boss.submit('don’t')).toBe('hit');
    expect(boss.submit('look  after')).toBe('won');
    expect(boss.outcome()).toEqual({ words: 3, defeated: 3, won: true, bonus: 3 * BOSS_POINTS_PER_WORD });
    expect(boss.health.value).toBe(0);
  });

  it('a wrong answer keeps the same word and the clock running', () => {
    const boss = useBoss();
    boss.start(fight);
    boss.tick(0.1);
    expect(boss.submit('pear')).toBe('wrong');
    expect(boss.current.value?.id).toBe('1');
    expect(boss.timeLeft.value).toBeCloseTo(BOSS_SECONDS - 0.1);
    expect(boss.submit('   ')).toBeNull();
  });

  it('each new word gets the full time again', () => {
    const boss = useBoss();
    boss.start(fight);
    for (let i = 0; i < 50; i++) boss.tick(0.1);
    boss.submit('apple');
    expect(boss.timeLeft.value).toBe(BOSS_SECONDS);
  });

  it('running out of time loses the fight with no bonus', () => {
    const boss = useBoss();
    boss.start(fight);
    boss.submit('apple');
    let lost = false;
    for (let i = 0; i < BOSS_SECONDS * 10 + 5 && !lost; i++) lost = boss.tick(0.1);
    expect(lost).toBe(true);
    expect(boss.status.value).toBe('lost');
    expect(boss.outcome()).toEqual({ words: 3, defeated: 1, won: false, bonus: 0 });
    expect(boss.submit("don't")).toBeNull();
  });

  it('caps a long frame so a hidden tab does not lose the fight at once', () => {
    const boss = useBoss();
    boss.start(fight);
    expect(boss.tick(60)).toBe(false);
    expect(boss.timeLeft.value).toBeCloseTo(BOSS_SECONDS - 0.1);
  });

  it('does not count down or take answers while paused', () => {
    const boss = useBoss();
    boss.start(fight);
    boss.pause();
    boss.tick(0.1);
    expect(boss.timeLeft.value).toBe(BOSS_SECONDS);
    expect(boss.submit('apple')).toBeNull();
    boss.resume();
    expect(boss.submit('apple')).toBe('hit');
  });

  it('giving up counts as lost; no outcome before the fight ends', () => {
    const boss = useBoss();
    expect(boss.outcome()).toBeNull();
    boss.start(fight);
    expect(boss.outcome()).toBeNull();
    boss.giveUp();
    expect(boss.outcome()?.won).toBe(false);
  });
});

describe('bossKindFor', () => {
  it('gives the same boss for the same lesson', () => {
    expect(bossKindFor(words)).toBe(bossKindFor([...words]));
    expect(BOSS_KINDS).toContain(bossKindFor(words));
  });

  it('spreads lessons over the different bosses', () => {
    const kinds = new Set(Array.from({ length: 40 }, (_, i) => bossKindFor([{ id: `set-${i}-w0`, term: 'a', meaning: 'b' }])));
    expect(kinds.size).toBeGreaterThan(2);
  });
});
