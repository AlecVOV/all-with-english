/**
 * What a student's phone keeps about the ONE battle it is playing: when each
 * question began (server ms), how many "a change is due" reads it spent on
 * each question, and which questions it only heard of after they were over.
 *
 * Bug fixed here (2026-12-20): pages/battle/index.vue used to keep these in
 * Maps keyed by the question's number alone, for the life of the page. A
 * student who played a second battle without reloading got question N's
 * start time from the first battle's question N: the clock was already at 0,
 * so "Hết giờ!" and no answer box from the first question on. Now each
 * battle gets its own run (createBattleRun), dropped when the student leaves
 * or follows another battle, and a run ignores rows of any other battle.
 */
import { secondsLeft } from './battle';

/** a question's start further back than its seconds plus this, when its row comes in, is not believed */
export const STALE_START_SLACK_MS = 120_000;

export interface BattleRowLike {
  id: string;
  status: string;
  questionIndex: number;
  seconds: number;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface BattleRun {
  readonly battleId: string;
  /** a copy of the battle row came in at `receivedAt` (server ms); rows of another battle are ignored */
  note(row: BattleRowLike, receivedAt: number): void;
  /** server time question `index` began, or null if this phone has not seen it */
  startOf(index: number): number | null;
  /** question `index` was already over when this phone first heard of it */
  lateOn(index: number): boolean;
  /** spend one "a change is due" read on question `index`; false once `max` are spent */
  takeExpectedRead(index: number, max: number): boolean;
  /** reads spent on question `index` (tests, debug) */
  expectedUsed(index: number): number;
}

const parse = (iso: string | null | undefined): number | null => {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
};

/**
 * When question `row.questionIndex` began, from the time already kept for it
 * (`kept`) and the copy of the row coming in now. A kept time before the
 * battle was created, or further back than the question's seconds + 2 min
 * when this copy arrives, cannot belong to this question: the copy's own
 * updatedAt (the host's write that showed the question) is used instead.
 */
export function questionStartFrom(kept: number | null, row: BattleRowLike, receivedAt: number): number {
  const own = parse(row.updatedAt) ?? receivedAt;
  if (kept === null) return own;
  const created = parse(row.createdAt);
  if (created !== null && kept < created) return own;
  if (kept < receivedAt - (row.seconds * 1000 + STALE_START_SLACK_MS)) return own;
  return kept;
}

export function createBattleRun(battleId: string): BattleRun {
  // keyed by `${battleId}:${index}` too, so a run can never answer for another battle's question
  const key = (index: number) => `${battleId}:${index}`;
  const starts = new Map<string, number>();
  const late = new Set<string>();
  const used = new Map<string, number>();
  return {
    battleId,
    note(row, receivedAt) {
      if (row.id !== battleId || row.status !== 'question') return;
      const k = key(row.questionIndex);
      const first = !starts.has(k);
      const start = questionStartFrom(starts.get(k) ?? null, row, receivedAt);
      starts.set(k, start);
      // heard of it only after its time was up on the server (the host's screen)
      if (first && secondsLeft(start, row.seconds, receivedAt) <= 0) late.add(k);
    },
    startOf(index) {
      return starts.get(key(index)) ?? null;
    },
    lateOn(index) {
      return late.has(key(index));
    },
    takeExpectedRead(index, max) {
      const k = key(index);
      const n = used.get(k) ?? 0;
      if (n >= max) return false;
      used.set(k, n + 1);
      return true;
    },
    expectedUsed(index) {
      return used.get(key(index)) ?? 0;
    },
  };
}

/** What the answer area of a question shows. */
export type AnswerView = 'verdict' | 'answered' | 'late' | 'timeout' | 'input';

export function answerView(o: { hasVerdict: boolean; answered: boolean; timeLeft: number; late: boolean }): AnswerView {
  if (o.hasVerdict) return 'verdict';
  if (o.answered) return 'answered';
  if (o.timeLeft <= 0) return o.late ? 'late' : 'timeout';
  return 'input';
}
