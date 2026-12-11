import { describe, expect, it } from 'vitest';
import {
  answerHash,
  answerPoints,
  answeredCount,
  BASE_POINTS,
  bossHpFor,
  makeQuestions,
  parseQuestions,
  rankOf,
  rankPlayers,
  SPEED_POINTS,
  totalHits,
} from '../app/utils/battle';

function seeded(seed = 1) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

const words = Array.from({ length: 12 }, (_, i) => ({ id: `w${i}`, term: `word${i}`, meaning: `nghĩa ${i}` }));

describe('battle questions', () => {
  it('never contain the English word, and the hash checks an answer', async () => {
    const { questions, answers } = await makeQuestions(words, 5, 'b1', seeded(3));
    expect(questions).toHaveLength(5);
    const json = JSON.stringify(questions);
    for (const a of answers) expect(json).not.toContain(a);
    expect(questions[0]!.hash).toBe(await answerHash('b1', answers[0]!));
    expect(await answerHash('b1', ` ${answers[0]!.toUpperCase()} `)).toBe(questions[0]!.hash);
    expect(await answerHash('b1', 'nope')).not.toBe(questions[0]!.hash);
    // the same word in another battle hashes differently
    expect(await answerHash('b2', answers[0]!)).not.toBe(questions[0]!.hash);
  });

  it('uses the whole lesson when it is shorter', async () => {
    expect((await makeQuestions(words.slice(0, 3), 10, 'b1')).questions).toHaveLength(3);
  });

  it('round-trips through the stored JSON', async () => {
    const { questions } = await makeQuestions(words, 3, 'b1', seeded(2));
    expect(parseQuestions(JSON.stringify(questions))).toEqual(questions);
    expect(parseQuestions('x')).toEqual([]);
    expect(parseQuestions([{ meaning: 'a' }])).toEqual([]);
  });
});

describe('battle scoring', () => {
  it('pays more for faster answers', () => {
    expect(answerPoints(20, 20)).toBe(BASE_POINTS + SPEED_POINTS);
    expect(answerPoints(10, 20)).toBe(BASE_POINTS + SPEED_POINTS / 2);
    expect(answerPoints(0, 20)).toBe(BASE_POINTS);
    expect(answerPoints(-3, 20)).toBe(BASE_POINTS);
  });

  it('sizes the boss to the class', () => {
    expect(bossHpFor(30, 10)).toBe(180);
    expect(bossHpFor(0, 10)).toBe(1);
  });

  it('ranks players and counts answers', () => {
    const players = [
      { id: 'a', name: 'An', score: 300, hits: 2, answeredIndex: 2 },
      { id: 'b', name: 'Bình', score: 300, hits: 3, answeredIndex: 1 },
      { id: 'c', name: 'Chi', score: 100, hits: 1, answeredIndex: -1 },
    ];
    expect(rankPlayers(players).map((p) => p.id)).toEqual(['b', 'a', 'c']);
    expect(rankOf(players, 'a')).toBe(2);
    expect(rankOf(players, 'zz')).toBe(0);
    expect(totalHits(players)).toBe(6);
    expect(answeredCount(players, 2)).toBe(1);
    expect(answeredCount(players, 0)).toBe(2);
  });
});
