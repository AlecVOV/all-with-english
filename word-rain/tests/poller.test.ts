import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPoller, MAX_POLL_MS } from '../app/utils/poller';

/** Audit 1.9: a failing poll slows down instead of hammering the API. */
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('createPoller', () => {
  it('polls at its rhythm while reads succeed', async () => {
    const read = vi.fn(async () => {});
    const p = createPoller(read);
    p.every(8000);
    await vi.advanceTimersByTimeAsync(80_000);
    expect(read).toHaveBeenCalledTimes(10);
    p.stop();
  });

  it('doubles the wait while reads fail, up to a minute, and comes back after a success', async () => {
    let fail = true;
    const read = vi.fn(async () => {
      if (fail) throw new Error('offline');
    });
    const p = createPoller(read);
    p.every(2500);
    await vi.advanceTimersByTimeAsync(2500);
    expect(p.delay).toBe(5000);
    await vi.advanceTimersByTimeAsync(5000 + 10_000 + 20_000 + 40_000);
    expect(p.delay).toBe(MAX_POLL_MS);
    // 10 minutes offline: about a dozen calls, not 240 (2.5 s)
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(read.mock.calls.length).toBeLessThan(20);
    fail = false;
    await vi.advanceTimersByTimeAsync(MAX_POLL_MS);
    expect(p.delay).toBe(2500);
    p.stop();
  });

  it('stop() is final', async () => {
    const read = vi.fn(async () => {});
    const p = createPoller(read);
    p.every(1000);
    p.stop();
    p.every(1000);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(read).not.toHaveBeenCalled();
  });
  it('every() called from inside a read (a watcher changing its rhythm) keeps one chain of reads, not two', async () => {
    let p: ReturnType<typeof createPoller>;
    const read = vi.fn(async () => {
      p.every(2000);
    });
    p = createPoller(read);
    p.every(2000);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(read).toHaveBeenCalledTimes(10);
    p.stop();
  });

  it('a live game screen can cap the backoff lower (maxMs)', async () => {
    const read = vi.fn(async () => {
      throw new Error('offline');
    });
    const p = createPoller(read, { maxMs: 10_000 });
    p.every(2000);
    await vi.advanceTimersByTimeAsync(2000 + 4000 + 8000 + 10_000);
    expect(p.delay).toBe(10_000);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(p.delay).toBe(10_000);
    p.stop();
  });
});
