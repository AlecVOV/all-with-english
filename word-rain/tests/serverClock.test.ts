import { afterEach, describe, expect, it, vi } from 'vitest';
import { clockOffset, noteRowTime, noteServerTime, resetServerClock, serverNow, withClockRetry } from '../app/utils/serverClock';
import { APP_OUTDATED_TEXT, CLOCK_SKEW_TEXT, inspectApiErrors, isAppOutdatedError, isClockSkewError } from '../app/utils/apiGuard';
import { isFreshRoom, roomExpiresAt, ROOM_TTL_SECONDS } from '../app/utils/rooms';

const LOCAL = Date.parse('2026-12-14T08:00:00Z');
const HOUR = 3_600_000;
afterEach(() => resetServerClock());

describe('serverClock (audit 2: a device clock that is off)', () => {
  it('a row this device just wrote gives the exact offset, either way', () => {
    noteServerTime(LOCAL + 7 * HOUR, true, LOCAL);
    expect(clockOffset()).toBe(7 * HOUR);
    expect(serverNow(LOCAL)).toBe(LOCAL + 7 * HOUR);
    noteServerTime(LOCAL - 3 * HOUR, true, LOCAL);
    expect(clockOffset()).toBe(-3 * HOUR);
  });

  it('a row read only shows a clock that is behind (it may have been written long ago)', () => {
    noteRowTime({ updatedAt: new Date(LOCAL - 40 * 60_000).toISOString() }, false, LOCAL);
    expect(clockOffset()).toBe(0);
    noteRowTime({ createdAt: new Date(LOCAL + 2 * HOUR).toISOString() }, false, LOCAL);
    expect(clockOffset()).toBe(2 * HOUR);
    noteRowTime({ updatedAt: new Date(LOCAL + HOUR).toISOString() }, false, LOCAL);
    expect(clockOffset()).toBe(2 * HOUR); // never lowered by an older stamp
  });

  it('ignores nonsense: no time, a bad string, days away', () => {
    noteRowTime(null, true, LOCAL);
    noteRowTime({ updatedAt: 'yesterday' }, true, LOCAL);
    noteServerTime(LOCAL + 30 * 24 * HOUR, true, LOCAL);
    expect(clockOffset()).toBe(0);
  });

  it('rooms expire 6 hours after the server\'s now, and are judged by it', () => {
    noteServerTime(LOCAL + 7 * HOUR, true, LOCAL);
    const realNow = Date.now();
    noteServerTime(realNow + 7 * HOUR, true, realNow);
    const at = roomExpiresAt();
    expect(Math.abs(at - (Math.floor((Date.now() + 7 * HOUR) / 1000) + ROOM_TTL_SECONDS))).toBeLessThanOrEqual(1);
    // a room made 6 h 30 ago by the server's clock is gone, even though this clock is 7 h behind
    expect(isFreshRoom({ expiresAt: Math.floor((Date.now() + HOUR / 2) / 1000) })).toBe(false);
  });

  it('withClockRetry sends once more after a ClockSkew answer, and only then', async () => {
    const skew = () => new Error(CLOCK_SKEW_TEXT);
    const send = vi.fn().mockRejectedValueOnce(skew()).mockResolvedValueOnce('ok');
    await expect(withClockRetry(send, isClockSkewError)).resolves.toBe('ok');
    expect(send).toHaveBeenCalledTimes(2);
    const twice = vi.fn().mockRejectedValue(skew());
    await expect(withClockRetry(twice, isClockSkewError)).rejects.toThrow(CLOCK_SKEW_TEXT);
    expect(twice).toHaveBeenCalledTimes(2);
    const other = vi.fn().mockRejectedValue(new Error('Network error'));
    await expect(withClockRetry(other, isClockSkewError)).rejects.toThrow('Network error');
    expect(other).toHaveBeenCalledTimes(1);
  });
});

describe('reading the guards\' answers', () => {
  it('finds ClockSkew (with the server time) and AppOutdated in a GraphQL answer', () => {
    const body = { data: null, errors: [{ message: CLOCK_SKEW_TEXT, errorType: 'ClockSkew', errorInfo: { serverNow: LOCAL } }] };
    expect(inspectApiErrors(body)).toEqual({ clockSkew: true, serverNow: LOCAL, outdated: false });
    expect(inspectApiErrors({ errors: [{ message: APP_OUTDATED_TEXT, errorType: 'AppOutdated' }] })).toEqual({ clockSkew: false, serverNow: null, outdated: true });
    expect(inspectApiErrors({ data: { x: 1 } })).toEqual({ clockSkew: false, serverNow: null, outdated: false });
    expect(inspectApiErrors(null).clockSkew).toBe(false);
  });

  it('knows them again once re-thrown with only their message (runOne)', () => {
    expect(isClockSkewError(new Error(CLOCK_SKEW_TEXT))).toBe(true);
    expect(isClockSkewError({ errors: [{ errorType: 'ClockSkew' }] })).toBe(true);
    expect(isClockSkewError(new Error('Network error'))).toBe(false);
    expect(isAppOutdatedError(new Error(`Không vào được phòng (${APP_OUTDATED_TEXT})`))).toBe(true);
    expect(isAppOutdatedError(new Error('x'))).toBe(false);
  });
});
