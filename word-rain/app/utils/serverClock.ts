/**
 * The server's idea of "now" (audit 2, device clocks). Times the server
 * checks (a room's expiresAt, a result's expiresAt, a word-chain deadline)
 * are made from serverNow(), not Date.now(): a phone whose clock is off by
 * hours would otherwise be refused (amplify/data/guards/modelGuard.js), and
 * two phones in a word-chain match would disagree about whose time is up.
 *
 * Where the offset comes from:
 * - a row this device has just written (createdAt/updatedAt of a mutation's
 *   answer): the server stamped it during the call → exact (to within the
 *   round trip);
 * - a row read (Battle, ChainMatch): stamped some time ago, so the server's
 *   "now" is at least that → it can only show that this clock is behind;
 * - a ClockSkew error from the server carries its time (errorInfo.serverNow).
 * Until then the offset is 0 (the device's clock).
 */

/** beyond this the device clock counts as "off" for the notice */
export const SKEW_NOTICE_MS = 2 * 60_000;
/** a time further off than this is not believed (a bad row, not a clock) */
const MAX_OFFSET_MS = 2 * 86_400_000;

let offset = 0;

export function serverNow(local: number = Date.now()): number {
  return local + offset;
}

/** server time minus device time, ms */
export function clockOffset(): number {
  return offset;
}

/** `exact`: stamped by the server during a call that just came back; otherwise a lower bound. */
export function noteServerTime(serverMs: number | null | undefined, exact: boolean, local: number = Date.now()) {
  if (typeof serverMs !== 'number' || !Number.isFinite(serverMs)) return;
  const seen = serverMs - local;
  if (Math.abs(seen) > MAX_OFFSET_MS) return;
  if (exact || seen > offset) offset = seen;
}

/** the newest server stamp of a row (updatedAt, else createdAt) */
export function noteRowTime(row: { updatedAt?: string | null; createdAt?: string | null } | null | undefined, exact = false, local: number = Date.now()) {
  const iso = row?.updatedAt ?? row?.createdAt;
  if (iso) noteServerTime(Date.parse(iso), exact, local);
}

/** for tests */
export function resetServerClock() {
  offset = 0;
}

/**
 * Send a write whose times come from serverNow(), and once more when the
 * server answers ClockSkew: by then the offset holds the server's time (the
 * answer carried it, plugins/apiGuard.client.ts), so `send` rebuilds its
 * input with corrected times. A second refusal is passed on (its message
 * tells the student to fix the clock).
 */
export async function withClockRetry<T>(send: () => Promise<T>, isSkew: (e: unknown) => boolean): Promise<T> {
  try {
    return await send();
  } catch (e) {
    if (!isSkew(e)) throw e;
    return send();
  }
}
