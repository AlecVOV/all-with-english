/**
 * Polling with backoff (audit 1.9). A safety-net poll must never turn into a
 * tight loop of failing calls: while reads fail (network down, API closed by
 * the kill switch…) the wait doubles each time, up to MAX_POLL_MS, and goes
 * back to the normal rhythm after the first success.
 */
export const MAX_POLL_MS = 60_000;

export interface Poller {
  /** (re)start polling every `ms` (resets the backoff) */
  every(ms: number): void;
  /** stop for good */
  stop(): void;
  /** the current wait, for tests */
  readonly delay: number;
}

export function createPoller(read: () => Promise<unknown>): Poller {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let base = 0;
  let delay = 0;
  let stopped = false;
  const next = () => {
    if (stopped || !base) return;
    timer = setTimeout(async () => {
      timer = null;
      let ok = true;
      try {
        await read();
      } catch {
        ok = false;
      }
      delay = ok ? base : Math.min(MAX_POLL_MS, delay * 2);
      next();
    }, delay);
  };
  return {
    every(ms: number) {
      if (stopped) return;
      base = ms;
      delay = ms;
      if (timer) clearTimeout(timer);
      timer = null;
      next();
    },
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      timer = null;
    },
    get delay() {
      return delay;
    },
  };
}
