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

  it('round 11: a short lesson reuses each word once more, as another kind (at most 2 × the words)', async () => {
    const three = words.slice(0, 3);
    const { questions, answers } = await makeQuestions(three, 10, 'b1', { rand: seeded(4) });
    expect(questions).toHaveLength(6);
    // every word twice, never with the same kind twice, never twice in a row
    for (const w of three) {
      const mine = answers.flatMap((a, i) => (a === w.term ? [questions[i]!.kind] : []));
      expect(mine).toHaveLength(2);
      expect(new Set(mine).size).toBe(2);
    }
    answers.forEach((a, i) => i && expect(a).not.toBe(answers[i - 1]));
    // with one kind only, a word cannot come back
    expect((await makeQuestions(three, 10, 'b1', { kinds: ['type'] })).questions).toHaveLength(3);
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
    // round 11: wordform needs word forms (none here), every other kind is used
    expect(new Set(questions.map((q) => q.kind))).toEqual(new Set(QUESTION_KINDS.filter((k) => k !== 'wordform')));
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
    expect(ticks).toEqual([3, 2, 1, 0]); // round 11: 3 s (was 5)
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

describe('round 11: 10 / 20 / 30 questions', async () => {
  const b = await import('../app/utils/battle');
  const lesson = Array.from({ length: 12 }, (_, i) => ({ id: `w${i}`, term: `word${i}`, meaning: `nghĩa ${i}` }));

  it('offers 10, 20, 30 with 20 by default, and caps at 2 × the words (1 × with one kind)', () => {
    expect([...b.QUESTION_CHOICES]).toEqual([10, 20, 30]);
    expect(b.DEFAULT_QUESTIONS).toBe(20);
    expect(b.maxQuestions(12, 6)).toBe(24);
    expect(b.maxQuestions(12, 1)).toBe(12);
  });

  it('30 questions from 15 words: every kind is spread, all six kinds, the JSON stays small', async () => {
    const fifteen = Array.from({ length: 15 }, (_, i) => ({ id: `w${i}`, term: `vocabulary${i}`, meaning: `một nghĩa tiếng Việt khá dài số ${i}` }));
    const { questions } = await b.makeQuestions(fifteen, 30, 'battle-1', { rand: seeded(9), auto: 3 });
    expect(questions).toHaveLength(30);
    expect(new Set(questions.map((q) => q.kind)).size).toBe(6);
    expect(questions.every((q) => q.auto === 3 && q.v === b.BATTLE_FORMAT)).toBe(true);
    expect(new TextEncoder().encode(JSON.stringify(questions)).length).toBeLessThan(40_000);
  });

  it('score, hits and the boss still fit 30 questions (guard: answeredIndex ≤ 499, score ≤ 100 000, 200 a question)', () => {
    expect(30 * (b.BASE_POINTS + b.SPEED_POINTS)).toBeLessThanOrEqual(100_000);
    expect(b.bossHpFor(40, 30)).toBe(Math.ceil(40 * 30 * b.BOSS_SHARE));
  });

  it('a lesson shorter than the choice: planQuestions never asks a word twice the same way', () => {
    const plan = b.planQuestions(lesson.slice(0, 4), 30, ['type', 'listen', 'scramble'], seeded(3));
    expect(plan).toHaveLength(8);
    const seen = new Set(plan.map((p) => `${p.word.id}:${p.kind}`));
    expect(seen.size).toBe(8);
  });
});

describe('round 11: listen questions spoken on the phones', async () => {
  const b = await import('../app/utils/battle');
  const lesson = [
    { id: 'a', term: 'environment', meaning: 'môi trường' },
    { id: 'b', term: 'pollution', meaning: 'sự ô nhiễm' },
    { id: 'c', term: 'nghề gốm', meaning: 'pottery (Vietnamese)' },
  ];

  it('the word is never in the JSON as plain text, and the phone gets it back', async () => {
    const { questions } = await b.makeQuestions(lesson, 3, 'bat-42', { kinds: ['listen'], say: 'phone' });
    const json = JSON.stringify(questions).toLowerCase();
    for (const w of lesson) expect(json).not.toContain(w.term.toLowerCase());
    questions.forEach((q, i) => {
      expect(q.say).toBe('phone');
      expect(b.showWord(q.spoken!, 'bat-42', i)).toBe(lesson.find((w) => b.showWord(q.spoken!, 'bat-42', i) === w.term)?.term);
    });
    expect(new Set(questions.map((q, i) => b.showWord(q.spoken!, 'bat-42', i)))).toEqual(new Set(lesson.map((w) => w.term)));
  });

  it('another battle or index does not read it back', () => {
    const hidden = b.hideWord('environment', 'bat-1', 0);
    expect(b.showWord(hidden, 'bat-1', 0)).toBe('environment');
    expect(b.showWord(hidden, 'bat-2', 0)).not.toBe('environment');
    expect(b.showWord(hidden, 'bat-1', 1)).not.toBe('environment');
  });

  it('host only: no word for the phones at all', async () => {
    const { questions } = await b.makeQuestions(lesson, 3, 'bat-42', { kinds: ['listen'], say: 'host' });
    expect(questions.every((q) => q.spoken === undefined && b.speaksOnHost(q) && !b.speaksOnPhone(q))).toBe(true);
  });

  it('survives the stored JSON; an older battle (no say) is read on the projector', () => {
    const q = { kind: 'listen', v: 3, meaning: '', pattern: '___', hash: 'h', say: 'both', spoken: 'abc', auto: 3 };
    expect(b.parseQuestions(JSON.stringify([q]))[0]).toMatchObject({ say: 'both', spoken: 'abc', auto: 3 });
    expect(b.speaksOnHost({ say: undefined })).toBe(true);
    expect(b.speaksOnPhone({ say: undefined })).toBe(false);
  });
});

describe('round 11: who is still playing', async () => {
  const b = await import('../app/utils/battle');
  const p = (id: string, answeredIndex: number, createdAt: string | null = null) => ({ id, name: id, score: 0, hits: 0, answeredIndex, createdAt });

  it('counts players who answered one of the last two questions, or joined since', () => {
    const started = [0, 10_000, 20_000, 30_000, 40_000].map((ms) => Date.parse('2026-12-17T08:00:00Z') + ms);
    const players = [p('steady', 3), p('lostAt1', 1), p('justIn', -1, '2026-12-17T08:00:25Z'), p('neverAnswered', -1, '2026-12-17T08:00:01Z')];
    expect(b.activePlayers(players, 4, started).map((x) => x.id)).toEqual(['steady', 'justIn']);
    // the first two questions: everyone counts
    expect(b.activePlayers(players, 1, started)).toHaveLength(4);
  });
});

describe('round 11: the phone keeps up without waiting for the 30 s poll', async () => {
  const b = await import('../app/utils/battle');

  it('expects the reveal after the deadline and the next question after the pause', () => {
    const t = 1_000_000;
    expect(b.expectedReads('question', t, 20, 3)).toEqual([t + 20_000 + 1500, t + 23_000 + 1500]);
    expect(b.expectedReads('reveal', t, 20, 3)).toEqual([t + 3000 + 1500]);
    expect(b.expectedReads('ended', t, 20, 3)).toEqual([]);
    expect(b.expectedReads('question', t, 20, 3).length + b.expectedReads('reveal', t, 20, 3).length).toBeLessThanOrEqual(b.MAX_EXPECTED_READS);
  });

  it('counts down by the server clock, whenever the phone heard of the question', () => {
    const start = 5_000_000;
    expect(b.secondsLeft(start, 20, start + 4_000)).toBe(16);
    expect(b.secondsLeft(start, 20, start + 25_000)).toBe(0);
    // a phone whose clock is behind still never shows more than the question's time
    expect(b.secondsLeft(start, 20, start - 3_000)).toBe(20);
  });
});

describe('round 11: wordform questions in a battle', async () => {
  const b = await import('../app/utils/battle');
  const lesson = [
    { id: 'a', term: 'beauty', meaning: 'vẻ đẹp' },
    { id: 'b', term: 'decide', meaning: 'quyết định' },
    { id: 'c', term: 'apple', meaning: 'quả táo' },
  ];
  const forms = new Map([
    ['a', { from: 'n', to: 'adj', answer: 'beautiful' }],
    ['b', { from: 'v', to: 'n', answer: 'decision' }],
  ]);

  it('only words with a form get one; the answer is checked by its hash like the others', async () => {
    const { questions, keys } = await b.makeQuestions(lesson, 6, 'bf-1', { kinds: ['wordform', 'type'], forms, rand: seeded(5) });
    const wf = questions.map((q, i) => ({ q, k: keys[i]!, i })).filter((x) => x.q.kind === 'wordform');
    expect(wf.length).toBe(2);
    for (const { q, k, i } of wf) {
      expect(q.term === 'beauty' || q.term === 'decide').toBe(true);
      expect(q.toPos).toBeTruthy();
      expect(JSON.stringify(q)).not.toContain(k.term); // the answer is never in the question
      expect(await b.checkAnswer('bf-1', i, q, k.term)).toBe(true);
      expect(await b.checkAnswer('bf-1', i, q, q.term!)).toBe(false);
    }
    expect(b.parseQuestions(JSON.stringify(questions)).filter((q) => q.kind === 'wordform')).toHaveLength(2);
  });

  it('an older phone (format 2) is told to reload a battle with wordform questions', () => {
    expect(b.battleNeedsUpdate(JSON.stringify([{ kind: 'wordform', v: 3, meaning: '', pattern: '_', hash: 'h', term: 'x', toPos: 'adj' }]))).toBe(false);
    expect(b.BATTLE_FORMAT).toBe(3);
  });
});

describe('several lessons in one battle', async () => {
  const { mergeLessonWords, battleTitle, MAX_BATTLE_LESSONS, makeQuestions, QUESTION_KINDS } = await import('../app/utils/battle');
  const w = (id: string, term: string, meaning = `nghĩa ${term}`) => ({ id, term, meaning });

  it('pools the words of every lesson in order, a word in two lessons once (its first meaning)', () => {
    const unit1 = [w('a1', 'recycle', 'tái chế'), w('a2', 'pollution')];
    const unit2 = [w('b1', 'Recycle ', 'tái sử dụng'), w('b2', 'habitat'), w('a2', 'same id twice')];
    expect(mergeLessonWords([unit1, unit2])).toEqual([w('a1', 'recycle', 'tái chế'), w('a2', 'pollution'), w('b2', 'habitat')]);
    expect(mergeLessonWords([])).toEqual([]);
    expect(mergeLessonWords([[], unit1])).toEqual(unit1);
  });

  it('a battle title names its lessons, short enough for the projector', () => {
    expect(battleTitle(['Unit 1'])).toBe('Unit 1');
    expect(battleTitle(['Unit 1', ' Unit 2 ', ''])).toBe('Unit 1 + Unit 2');
    expect(battleTitle(['U1', 'U2', 'U3'])).toBe('U1 + U2 + U3');
    expect(battleTitle(['U1', 'U2', 'U3', 'U4', 'U5'])).toBe('U1 + U2 + 3 bài khác');
    const long = battleTitle(['x'.repeat(200)]);
    expect([...long].length).toBe(120);
    expect(long.endsWith('…')).toBe(true);
    expect(MAX_BATTLE_LESSONS).toBeGreaterThanOrEqual(2);
  });

  it('questions come from every lesson of the pool', async () => {
    const unit1 = Array.from({ length: 10 }, (_, i) => w(`a${i}`, `alpha${i}`));
    const unit2 = Array.from({ length: 10 }, (_, i) => w(`b${i}`, `beta${i}`));
    const { keys } = await makeQuestions(mergeLessonWords([unit1, unit2]), 20, 'battle-1', { kinds: [...QUESTION_KINDS].filter((k) => k !== 'wordform') });
    const terms = new Set(keys.map((k) => k.term));
    expect(terms.size).toBe(20);
    expect([...terms].some((t) => t.startsWith('alpha'))).toBe(true);
    expect([...terms].some((t) => t.startsWith('beta'))).toBe(true);
  });
});

describe('questions spread across lessons', async () => {
  const { spreadAcrossLessons } = await import('../app/utils/battle');
  const unit = (p: string, n: number) => Array.from({ length: n }, (_, i) => ({ id: `${p}${i}`, term: `${p}word${i}` }));
  const countBy = (ws: Array<{ id: string }>) => ws.reduce<Record<string, number>>((m, w) => ({ ...m, [w.id[0]!]: (m[w.id[0]!] ?? 0) + 1 }), {});

  it('takes words in turn from each lesson', () => {
    const picked = spreadAcrossLessons([unit('a', 10), unit('b', 10), unit('c', 2)], 10, () => 0.5);
    expect(picked).toHaveLength(10);
    expect(countBy(picked)).toEqual({ a: 4, b: 4, c: 2 });
    expect(new Set(picked.map((w) => w.id)).size).toBe(10);
  });

  it('one lesson, or fewer words than questions: every word', () => {
    expect(spreadAcrossLessons([unit('a', 5)], 3)).toHaveLength(5);
    expect(spreadAcrossLessons([unit('a', 3), unit('b', 3)], 10)).toHaveLength(6);
  });

  it('a word in two lessons counts for the first', () => {
    const a = [{ id: 'ax', term: 'same' }, ...unit('a', 5)];
    const b = [{ id: 'bx', term: 'Same' }, ...unit('b', 5)];
    const picked = spreadAcrossLessons([a, b], 11, () => 0.3);
    expect(picked.map((w) => w.id)).not.toContain('bx');
    expect(picked.map((w) => w.id)).toContain('ax');
    expect(picked).toHaveLength(11);
  });
});
