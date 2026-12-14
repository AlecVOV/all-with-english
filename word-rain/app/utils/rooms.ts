/**
 * Game rooms (Battle, BattlePlayer, ChainMatch) are thrown away after the
 * lesson (audit 1.2): each row carries expiresAt, and DynamoDB's TTL deletes
 * it some time after that moment, for free (amplify/backend.ts). Students
 * do not look back at old games: the end screen shows what was loaded when
 * the game ended, and says it is not kept. The server refuses more than
 * 30 hours (amplify/data/guards/modelGuard.js). Times are the server's
 * (utils/serverClock.ts): a phone with a wrong clock still makes a good room.
 *
 * TTL may delete late (up to about two days), so the app never counts on a
 * row being gone: finding a room by code skips expired ones (isFreshRoom).
 */
import { serverNow } from './serverClock';

export const ROOM_TTL_SECONDS = 6 * 60 * 60;

/** Usable: before its expiresAt, or (a row from an older app, without one) made in the last ROOM_TTL_SECONDS. */
export function isFreshRoom(row: { expiresAt?: number | null; createdAt?: string | null }, nowMs: number = serverNow()): boolean {
  if (typeof row.expiresAt === 'number') return row.expiresAt * 1000 > nowMs;
  const made = row.createdAt ? Date.parse(row.createdAt) : NaN;
  return Number.isFinite(made) && made > nowMs - ROOM_TTL_SECONDS * 1000;
}

/** shown on every end screen (battle, word chain) */
export const ROOM_NOT_KEPT = 'Kết quả trận chỉ hiện lúc này, không lưu lại.';

/** expiresAt for a room row made now (the server's now, utils/serverClock.ts): epoch seconds (what DynamoDB TTL reads). */
export const roomExpiresAt = (nowMs: number = serverNow()) => Math.floor(nowMs / 1000) + ROOM_TTL_SECONDS;
