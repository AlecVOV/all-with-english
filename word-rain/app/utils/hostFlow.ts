/**
 * How the projector screen (pages/battle/host.vue) moves a battle along:
 * start → question → reveal → (auto, a few seconds) → next question … → ended.
 *
 * 2026-12-20: one failed write used to stop the battle. setStatus() caught
 * the error and went on: a failed reveal left the battle on "question" with
 * its clock already stopped, a failed "next" had already stopped the auto
 * advance, and the students waited for ever. Now every step:
 * - is tried again by itself, STEP_RETRY_DELAYS_MS apart (1 s, 2 s, 4 s);
 * - still failing: becomes `pending`, the screen shows "Thử lại"; retry()
 *   (the button, the network coming back, the tab shown again) does that
 *   same step again, and the flow (auto advance) goes on from there;
 * - never leaves busy/revealing stuck, and never starts the auto advance
 *   after a reveal that was not written.
 */
import { AUTO_NEXT_SECONDS, createAutoAdvance, type AutoAdvance, type BattleStatus } from './battle';

export const STEP_RETRY_DELAYS_MS: readonly number[] = [1000, 2000, 4000];

export type HostStep = 'start' | 'reveal' | 'next';
export interface HostPatch {
  status?: BattleStatus;
  questionIndex?: number;
  bossHp?: number;
}

export interface HostFlowState {
  /** a start / next is being written */
  busy: boolean;
  /** the step that failed after its retries: the screen shows "Thử lại" */
  pending: HostStep | null;
  /** waiting before trying a step again */
  retrying: boolean;
  /** the teacher paused the auto advance */
  autoPaused: boolean;
}

export interface HostFlowDeps {
  /** where the battle is now (null: none) */
  current(): { status: string; index: number; count: number } | null;
  /** write one change of the Battle row; false when it failed (the caller shows the message) */
  write(patch: HostPatch): Promise<boolean>;
  /** the boss's health, at the start */
  bossHp(): number;
  /** question `index` begins now (who still plays is judged from it) */
  questionBegins(index: number): void;
  startClock(): void;
  stopClock(): void;
  /** seconds of pause after the answer */
  autoSeconds(): number;
  onAutoTick(left: number): void;
  onState(state: HostFlowState): void;
  delays?: readonly number[];
}

export interface HostFlow {
  start(): Promise<void>;
  reveal(): Promise<void>;
  next(): Promise<void>;
  /** do the pending step again now (or end the wait before the next try) */
  retry(): void;
  /** the auto advance after a reveal (also after a reload on a reveal) */
  startAuto(): void;
  toggleAuto(): void;
  /** this battle is over for this screen (new battle, page left): drop the pending step and the waits */
  cancel(): void;
  readonly auto: AutoAdvance;
  readonly state: HostFlowState;
}

export function createHostFlow(d: HostFlowDeps): HostFlow {
  const delays = d.delays ?? STEP_RETRY_DELAYS_MS;
  let busy = false;
  let revealing = false;
  let retrying = false;
  let autoPaused = false;
  let pending: { step: HostStep; again: () => Promise<void> } | null = null;
  /** bumped by cancel(): steps of an older battle stop where they are */
  let generation = 0;
  let wait: { timer: ReturnType<typeof setTimeout>; resolve: () => void } | null = null;

  const state = (): HostFlowState => ({ busy, pending: pending?.step ?? null, retrying, autoPaused });
  const emit = () => d.onState(state());
  const sleep = (ms: number) =>
    new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        wait = null;
        resolve();
      }, ms);
      wait = { timer, resolve };
    });
  const endWait = () => {
    if (!wait) return;
    clearTimeout(wait.timer);
    const { resolve } = wait;
    wait = null;
    resolve();
  };

  /** write, try again after each delay; true once written; false (and `pending`) when it still fails, or when cancelled */
  async function attempt(step: HostStep, write: () => Promise<boolean>, again: () => Promise<void>): Promise<boolean> {
    const gen = generation;
    pending = null;
    emit();
    for (const delay of [...delays, null]) {
      let ok = false;
      try {
        ok = await write();
      } catch {
        ok = false;
      }
      if (gen !== generation) return false;
      if (ok) return true;
      if (delay === null) break;
      retrying = true;
      emit();
      await sleep(delay);
      retrying = false;
      emit();
      if (gen !== generation) return false;
    }
    pending = { step, again };
    emit();
    return false;
  }

  const auto = createAutoAdvance(AUTO_NEXT_SECONDS, (left) => d.onAutoTick(left), () => void next());
  function startAuto() {
    autoPaused = false;
    emit();
    auto.start(d.autoSeconds());
  }

  async function start() {
    const c = d.current();
    if (!c || busy || c.status !== 'lobby') return;
    const gen = generation;
    busy = true;
    emit();
    try {
      const ok = await attempt(
        'start',
        () => {
          d.questionBegins(0);
          return d.write({ status: 'question', questionIndex: 0, bossHp: d.bossHp() });
        },
        start,
      );
      if (ok) d.startClock();
    } finally {
      if (gen === generation) {
        busy = false;
        emit();
      }
    }
  }

  async function reveal() {
    const c = d.current();
    if (revealing || !c || c.status !== 'question') return;
    const gen = generation;
    revealing = true;
    d.stopClock();
    try {
      // the auto advance only once the reveal is written: the phones are on it then
      if (await attempt('reveal', () => d.write({ status: 'reveal' }), reveal)) startAuto();
    } finally {
      if (gen === generation) revealing = false;
    }
  }

  async function next() {
    const c = d.current();
    if (!c || busy || c.status !== 'reveal') return;
    const gen = generation;
    auto.stop();
    busy = true;
    emit();
    try {
      if (c.index + 1 >= c.count) {
        await attempt('next', () => d.write({ status: 'ended' }), next);
      } else {
        const i = c.index + 1;
        const ok = await attempt(
          'next',
          () => {
            d.questionBegins(i);
            return d.write({ status: 'question', questionIndex: i });
          },
          next,
        );
        if (ok) d.startClock();
      }
    } finally {
      if (gen === generation) {
        busy = false;
        emit();
      }
    }
  }

  return {
    start,
    reveal,
    next,
    retry() {
      // a step is waiting for its next try: try now
      if (wait) return endWait();
      const p = pending;
      if (!p) return;
      pending = null;
      emit();
      // the write landed after all (only its answer was lost) and the row now shows it: go on from there
      const c = d.current();
      if (p.step === 'reveal' && c?.status === 'reveal') return startAuto();
      if ((p.step === 'next' || p.step === 'start') && c?.status === 'question') return d.startClock();
      if (p.step === 'next' && c?.status === 'ended') return;
      void p.again();
    },
    startAuto,
    toggleAuto() {
      if (auto.paused) auto.resume();
      else auto.pause();
      autoPaused = auto.paused;
      emit();
    },
    cancel() {
      generation += 1;
      endWait();
      auto.stop();
      pending = null;
      busy = false;
      revealing = false;
      retrying = false;
      autoPaused = false;
      emit();
    },
    auto,
    get state() {
      return state();
    },
  };
}
