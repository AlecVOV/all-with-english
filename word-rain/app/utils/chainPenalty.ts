/**
 * Word chain online: when may this device write the heart a missed turn
 * costs? (components/ChainOnline.vue, penalise)
 *
 * 2026-12-20: a penalty write that failed (network) was never tried again:
 * the turn stayed marked "being penalised", so with the other phone asleep
 * the match sat at 0 seconds for good. Now:
 * - one try at a time per turn;
 * - failed (network): the same turn may be tried again PENALTY_RETRY_MS
 *   later, up to PENALTY_MAX_TRIES tries;
 * - written, or lost the race (the other device wrote first): done, never
 *   again for that turn (the lost race reads the row at once, useChainMatch).
 * reset() when entering or leaving a room: turnNo starts at 0 again.
 */
export const PENALTY_RETRY_MS = 3000;
export const PENALTY_MAX_TRIES = 5;

export interface PenaltyGate {
  /** may a penalty for `turnNo` be written now? */
  canTry(turnNo: number, now: number): boolean;
  /** a write for `turnNo` is on its way */
  started(turnNo: number): void;
  /** it failed (not a lost race): allowed again PENALTY_RETRY_MS after `now`, while tries are left */
  failed(turnNo: number, now: number): void;
  /** written, or another device got there first */
  done(turnNo: number): void;
  reset(): void;
}

export function createPenaltyGate(): PenaltyGate {
  let turn = -1;
  let tries = 0;
  let inFlight = false;
  let finished = false;
  let notBefore = 0;
  const forTurn = (turnNo: number) => {
    if (turnNo === turn) return;
    turn = turnNo;
    tries = 0;
    inFlight = false;
    finished = false;
    notBefore = 0;
  };
  return {
    canTry(turnNo, now) {
      if (turnNo !== turn) return true;
      return !inFlight && !finished && tries < PENALTY_MAX_TRIES && now >= notBefore;
    },
    started(turnNo) {
      forTurn(turnNo);
      inFlight = true;
      tries += 1;
    },
    failed(turnNo, now) {
      if (turnNo !== turn) return;
      inFlight = false;
      notBefore = now + PENALTY_RETRY_MS;
    },
    done(turnNo) {
      if (turnNo !== turn) return;
      inFlight = false;
      finished = true;
    },
    reset() {
      turn = -1;
      tries = 0;
      inFlight = false;
      finished = false;
      notBefore = 0;
    },
  };
}
