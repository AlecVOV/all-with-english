import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { answerView, createBattleRun, questionStartFrom, STALE_START_SLACK_MS, type BattleRun, type BattleRowLike } from '../app/utils/battleRun';
import { expectedReads, MAX_EXPECTED_READS, secondsLeft } from '../app/utils/battle';

/**
 * 2026-12-20: a student who played a second battle without reloading the
 * page got "Hết giờ!" and no answer box from the first question on: the
 * phone kept each question's start time (and its "a change is due" reads)
 * by the question's number alone, for the life of the page.
 */
const SECONDS = 20;
const AUTO = 3;
const iso = (ms: number) => new Date(ms).toISOString();
const row = (id: string, status: string, questionIndex: number, createdAt: number, updatedAt: number): BattleRowLike => ({
  id,
  status,
  questionIndex,
  seconds: SECONDS,
  createdAt: iso(createdAt),
  updatedAt: iso(updatedAt),
});

/** what the phone does on every copy of the row, as pages/battle/index.vue does it */
function receive(run: BattleRun, r: BattleRowLike) {
  run.note(r, Date.now());
}
/** the answer area of question `i` right now, nothing answered yet */
function viewOf(run: BattleRun, i: number) {
  const left = secondsLeft(run.startOf(i) ?? Date.now(), SECONDS, Date.now());
  return { left, view: answerView({ hasVerdict: false, answered: false, timeLeft: left, late: run.lateOn(i) }) };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-20T08:00:00Z'));
});
afterEach(() => vi.useRealTimers());

describe('a second battle on the same page', () => {
  it('battle 1 to question 6, leave, battle 2: questions 0..6 all get their full time and the answer box; battle 2 reads start from 0', () => {
    // ---- battle 1: lobby, then questions 0..6, each with its expected reads spent
    const created1 = Date.now();
    let run: BattleRun | null = createBattleRun('b1');
    receive(run, row('b1', 'lobby', 0, created1, created1));
    for (let i = 0; i <= 6; i++) {
      vi.advanceTimersByTime(5_000);
      const shown = Date.now();
      receive(run, row('b1', 'question', i, created1, shown));
      expect(viewOf(run, i).view).toBe('input');
      for (const at of expectedReads('question', shown, SECONDS, AUTO)) {
        vi.setSystemTime(at);
        while (run.takeExpectedRead(i, MAX_EXPECTED_READS));
      }
      expect(run.expectedUsed(i)).toBe(MAX_EXPECTED_READS);
      receive(run, row('b1', 'reveal', i, created1, Date.now()));
    }
    receive(run, row('b1', 'ended', 6, created1, Date.now()));

    // ---- "Xong": leave() drops the run
    run = null;

    // ---- a few minutes later, battle 2 on the same page
    vi.advanceTimersByTime(3 * 60_000);
    const created2 = Date.now();
    run = createBattleRun('b2');
    receive(run, row('b2', 'lobby', 0, created2, created2));
    for (let i = 0; i <= 6; i++) {
      vi.advanceTimersByTime(4_000);
      receive(run, row('b2', 'question', i, created2, Date.now()));
      const { left, view } = viewOf(run, i);
      expect(left).toBe(SECONDS);
      expect(view).toBe('input');
      expect(run.lateOn(i)).toBe(false);
      expect(run.expectedUsed(i)).toBe(0);
      expect(run.takeExpectedRead(i, MAX_EXPECTED_READS)).toBe(true);
      expect(run.expectedUsed(i)).toBe(1);
      receive(run, row('b2', 'reveal', i, created2, Date.now()));
    }
  });

  it('a run ignores rows of another battle (a late copy from the battle the phone left)', () => {
    const run = createBattleRun('b2');
    const old = Date.now() - 10 * 60_000;
    run.note(row('b1', 'question', 0, old, old), Date.now());
    expect(run.startOf(0)).toBeNull();
    run.note(row('b2', 'question', 0, Date.now(), Date.now()), Date.now());
    expect(run.startOf(0)).toBe(Date.now());
  });

  it('keeps the first copy’s start: a later copy of the same question does not restart its clock', () => {
    const run = createBattleRun('b1');
    const shown = Date.now();
    run.note(row('b1', 'question', 2, shown - 60_000, shown), shown);
    vi.advanceTimersByTime(8_000);
    run.note(row('b1', 'question', 2, shown - 60_000, shown + 8_000), Date.now());
    expect(run.startOf(2)).toBe(shown);
    expect(viewOf(run, 2).left).toBe(SECONDS - 8);
  });
});

describe('safety net: a start time that cannot belong to this question', () => {
  it('older than the battle itself → the copy’s own updatedAt', () => {
    const created = Date.now();
    const r = row('b1', 'question', 0, created, created + 2_000);
    expect(questionStartFrom(created - 5_000, r, created + 2_100)).toBe(created + 2_000);
  });

  it('further back than seconds + 2 min when the copy arrives → the copy’s own updatedAt', () => {
    const now = Date.now();
    const r = row('b1', 'question', 3, now - 3_600_000, now - 1_000);
    const tooOld = now - (SECONDS * 1000 + STALE_START_SLACK_MS) - 1;
    expect(questionStartFrom(tooOld, r, now)).toBe(now - 1_000);
    const fine = now - 10_000;
    expect(questionStartFrom(fine, r, now)).toBe(fine);
  });

  it('nothing kept → the copy’s updatedAt, or the time it came in when it has none', () => {
    const now = Date.now();
    expect(questionStartFrom(null, row('b1', 'question', 0, now - 5_000, now - 1_000), now)).toBe(now - 1_000);
    expect(questionStartFrom(null, { id: 'b1', status: 'question', questionIndex: 0, seconds: SECONDS }, now)).toBe(now);
  });
});

describe('a question heard of only after its time was up (arrived late)', () => {
  it('still shows the question, with "đã hết giờ trên máy thầy cô" instead of a silent "Hết giờ!"', () => {
    const run = createBattleRun('b1');
    const shown = Date.now();
    // the screen was off: this phone first hears of question 4 25 s after it began
    vi.advanceTimersByTime((SECONDS + 5) * 1000);
    run.note(row('b1', 'question', 4, shown - 60_000, shown), Date.now());
    expect(run.lateOn(4)).toBe(true);
    expect(viewOf(run, 4)).toEqual({ left: 0, view: 'late' });
  });

  it('a question that simply ran out while on screen is a plain timeout', () => {
    const run = createBattleRun('b1');
    run.note(row('b1', 'question', 1, Date.now() - 60_000, Date.now()), Date.now());
    vi.advanceTimersByTime((SECONDS + 1) * 1000);
    expect(run.lateOn(1)).toBe(false);
    expect(viewOf(run, 1).view).toBe('timeout');
  });
});

describe('answerView', () => {
  it('verdict, then answered, then late / timeout, else the answer box', () => {
    expect(answerView({ hasVerdict: true, answered: true, timeLeft: 0, late: true })).toBe('verdict');
    expect(answerView({ hasVerdict: false, answered: true, timeLeft: 5, late: false })).toBe('answered');
    expect(answerView({ hasVerdict: false, answered: false, timeLeft: 0, late: true })).toBe('late');
    expect(answerView({ hasVerdict: false, answered: false, timeLeft: 0, late: false })).toBe('timeout');
    expect(answerView({ hasVerdict: false, answered: false, timeLeft: 0.1, late: false })).toBe('input');
  });
});
