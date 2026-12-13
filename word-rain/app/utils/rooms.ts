/**
 * Game rooms (Battle, BattlePlayer, ChainMatch) are thrown away after the
 * game: each row carries expiresAt, and DynamoDB's TTL deletes it some time
 * after that moment, for free (amplify/backend.ts). Two days leaves the
 * podium and the word-chain review readable well after the game.
 */
export const ROOM_TTL_SECONDS = 2 * 24 * 60 * 60;

/** expiresAt for a room row made now: epoch seconds (what DynamoDB TTL reads). */
export const roomExpiresAt = (nowMs: number = Date.now()) => Math.floor(nowMs / 1000) + ROOM_TTL_SECONDS;
