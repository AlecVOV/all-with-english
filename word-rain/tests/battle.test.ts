import { describe, expect, it } from 'vitest';
import { afterEach, beforeEach, vi } from 'vitest';
import {
  AUTO_NEXT_SECONDS,
  BATTLE_FORMAT,
  battleNeedsUpdate,
  checkAnswer,
  createAutoAdvance,
  QUESTION_KINDS,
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
    // a malformed question keeps its place, so indexes still match the battle
    expect(parseQuestions([{ meaning: 'a' }])).toEqual([{ kind: 'type', v: 1, meaning: '(câu hỏi lỗi)', pattern: '', hash: '' }]);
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

describe('question kinds (round 5)', () => {
  it('spreads the mixed kinds over the battle, each question tagged with the format', async () => {
    const { questions, keys } = await makeQuestions(words, 12, 'b1', { rand: seeded(4) });
    expect(new Set(questions.map((q) => q.kind))).toEqual(new Set(QUESTION_KINDS));
    for (const q of questions) expect(q.v).toBe(BATTLE_FORMAT);
    expect(keys).toHaveLength(12);
  });

  it('uses only the kinds asked for', async () => {
    const { questions } = await makeQuestions(words, 6, 'b1', { kinds: ['truefalse', 'choice-word'], rand: seeded(2) });
    expect(new Set(questions.map((q) => q.kind))).toEqual(new Set(['truefalse', 'choice-word']));
  });

  it('never puts an English answer or a true/false verdict in plain text', async () => {
    const { questions, keys } = await makeQuestions(words, 12, 'b9', { rand: seeded(8) });
    for (const [i, q] of questions.entries()) {
      const json = JSON.stringify(q);
      if (q.kind === 'type' || q.kind === 'scramble' || q.kind === 'listen') expect(json).not.toContain(keys[i]!.term);
      expect(json).not.toMatch(/"(truth|answer|correct)"/);
    }
  });

  it('checks each kind against its hash', async () => {
    const { questions, keys } = await makeQuestions(words, 12, 'b3', { rand: seeded(11) });
    for (const [i, q] of questions.entries()) {
      const k = keys[i]!;
      if (q.kind === 'truefalse') {
        expect(await checkAnswer('b3', i, q, k.truth!)).toBe(true);
        expect(await checkAnswer('b3', i, q, !k.truth)).toBe(false);
      } else if (q.kind === 'choice-meaning') {
        expect(q.options).toContain(k.meaning);
        expect(await checkAnswer('b3', i, q, k.meaning)).toBe(true);
        expect(await checkAnswer('b3', i, q, q.options!.find((o) => o !== k.meaning)!)).toBe(false);
      } else {
        if (q.kind === 'choice-word') expect(q.options).toContain(k.term);
        expect(await checkAnswer('b3', i, q, ` ${k.term.toUpperCase()} `)).toBe(true);
        expect(await checkAnswer('b3', i, q, 'zzz')).toBe(false);
      }
      expect(await checkAnswer('b3', i, q, '  ')).toBe(false);
    }
  });

  it('choices are distinct and include the answer once', async () => {
    const { questions } = await makeQuestions(words, 8, 'b1', { kinds: ['choice-word', 'choice-meaning'], rand: seeded(5) });
    for (const q of questions) {
      expect(q.options).toHaveLength(4);
      expect(new Set(q.options).size).toBe(4);
    }
  });

  it('makes half the true/false pairs wrong on purpose', async () => {
    const { keys } = await makeQuestions(words, 10, 'b1', { kinds: ['truefalse'], rand: seeded(6) });
    expect(keys.filter((k) => k.truth === false)).toHaveLength(5);
  });

  it('falls back to typing when a one-word lesson cannot offer choices', async () => {
    const { questions } = await makeQuestions(words.slice(0, 1), 5, 'b1', { kinds: ['choice-word', 'truefalse'] });
    expect(questions.map((q) => q.kind)).toEqual(['type']);
  });

  it('reads round-4 questions (no kind) as typing questions', async () => {
    const old = [{ meaning: 'nghĩa', pattern: 'a__le', hash: await answerHash('b1', 'apple') }];
    const [q] = parseQuestions(JSON.stringify(old));
    expect(q).toMatchObject({ kind: 'type', v: 1 });
    expect(await checkAnswer('b1', 0, q!, 'apple')).toBe(true);
    expect(battleNeedsUpdate(JSON.stringify(old))).toBe(false);
  });

  it('asks to reload for a newer format or an unknown kind', () => {
    expect(battleNeedsUpdate([{ kind: 'type', v: BATTLE_FORMAT + 1, meaning: '', pattern: '', hash: '' }])).toBe(true);
    expect(battleNeedsUpdate([{ kind: 'draw', v: BATTLE_FORMAT, meaning: '', pattern: '', hash: '' }])).toBe(true);
    expect(battleNeedsUpdate([{ kind: 'listen', v: BATTLE_FORMAT, meaning: '', pattern: '', hash: '' }])).toBe(false);
  });
});

describe('auto-advance', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('counts down and fires once', () => {
    const ticks: number[] = [];
    const fire = vi.fn();
    const a = createAutoAdvance(AUTO_NEXT_SECONDS, (n) => ticks.push(n), fire);
    a.start();
    vi.advanceTimersByTime(AUTO_NEXT_SECONDS * 1000);
    expect(fire).toHaveBeenCalledTimes(1);
    expect(ticks).toEqual([5, 4, 3, 2, 1, 0]);
    vi.advanceTimersByTime(10_000);
    expect(fire).toHaveBeenCalledTimes(1);
    expect(a.running).toBe(false);
  });

  it('pause holds the count, resume carries on', () => {
    const fire = vi.fn();
    const a = createAutoAdvance(5, () => {}, fire);
    a.start();
    vi.advanceTimersByTime(2000);
    a.pause();
    vi.advanceTimersByTime(30_000);
    expect(fire).not.toHaveBeenCalled();
    expect(a.left).toBe(3);
    a.resume();
    vi.advanceTimersByTime(3000);
    expect(fire).toHaveBeenCalledTimes(1);
  });

  it('skip fires now; stop cancels; a skip after firing does nothing', () => {
    const fire = vi.fn();
    const a = createAutoAdvance(5, () => {}, fire);
    a.start();
    a.skip();
    a.skip();
    expect(fire).toHaveBeenCalledTimes(1);
    a.start();
    a.stop();
    vi.advanceTimersByTime(10_000);
    expect(fire).toHaveBeenCalledTimes(1);
  });
});
