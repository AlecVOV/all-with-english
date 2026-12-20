import { generateClient } from 'aws-amplify/data';
import type { Schema } from '../../amplify/data/resource';
import { newRecordId } from '../utils/mutationBatch';
import { isFreshRoom, roomExpiresAt } from '../utils/rooms';
import { createPoller } from '../utils/poller';
import { noteRowTime, serverNow, withClockRetry } from '../utils/serverClock';
import { isClockSkewError } from '../utils/apiGuard';
import { HEARTS, type MatchRow, type Side } from '../utils/wordChain';
import { isLiveConnected, onLiveChange } from '../utils/liveConnection';
import { generateClassCode, normalizeClassCode } from './useClassrooms';
import { dataAuth } from './useTeacher';

/**
 * Online word chain between two players (ChainMatch, see
 * amplify/data/resource.ts ∆). No account needed. Every turn write is
 * conditional on turnNo: when both devices notice a missed turn, only the
 * first write counts. Synced by subscription, with polling as a safety net
 * and as the fallback when WebSockets are blocked.
 *
 * Like useBattle, every mutation selects all fields so subscribers get them.
 *
 * Times (expiresAt, the turn deadline) are the server's (utils/serverClock.ts):
 * both phones judge a turn's clock against the same "now", and a phone with
 * a wrong clock is not refused. Every row read or written tells the offset.
 */
const client = generateClient<Schema>();

const F = 'id code nameA nameB status chain turn turnNo deadline heartsA heartsB scoreA scoreB seconds wordSetId winner expiresAt createdAt updatedAt';
const GET = `query GetChainMatch($id: ID!) { getChainMatch(id: $id) { ${F} } }`;
/** rooms with a code, through the code index (listChainMatches with a filter scanned every room) */
const BY_CODE = `query ChainMatchesByCode($code: String!, $filter: ModelChainMatchFilterInput, $limit: Int, $nextToken: String) {
  chainMatchesByCode(code: $code, filter: $filter, limit: $limit, nextToken: $nextToken) { items { ${F} } nextToken } }`;
const CREATE = `mutation CreateChainMatch($input: CreateChainMatchInput!) { createChainMatch(input: $input) { ${F} } }`;
const UPDATE = `mutation UpdateChainMatch($input: UpdateChainMatchInput!, $condition: ModelChainMatchConditionInput) {
  updateChainMatch(input: $input, condition: $condition) { ${F} } }`;
const ON_UPDATE = `subscription OnUpdateChainMatch($filter: ModelSubscriptionChainMatchFilterInput) { onUpdateChainMatch(filter: $filter) { ${F} } }`;

/**
 * How a match keeps up (2026-12-20). The subscription alone was not enough:
 * a WebSocket that dies quietly (screen off, Wi-Fi to 4G) reports no error,
 * so every move then came only through the 8 s safety read, and a failing
 * read backed off to 60 s. Now:
 * - waiting for the other player's move: read every CHAIN_WAIT_POLL_MS, and
 *   once more just after their deadline (+ CHAIN_DEADLINE_READ_MS);
 * - my own turn, or the room still waiting for player B: the slow safety read;
 * - the realtime connection dropped (Amplify Hub) or the subscription failed:
 *   the fast fallback read until it is back; back → subscribe again + read now;
 * - the screen comes back on / the network returns (wake()): read now,
 *   subscribe again, rhythm reset;
 * - a turn write that lost the race: read now;
 * - a failing read backs off to CHAIN_MAX_POLL_MS at most (not 60 s).
 * Cost of a 10-minute match: word-rain/CLAUDE.md (round "fix/battle-chain-realtime").
 */
export const CHAIN_IDLE_POLL_MS = 8000;
export const CHAIN_FALLBACK_POLL_MS = 2500;
export const CHAIN_WAIT_POLL_MS = 2000;
export const CHAIN_DEADLINE_READ_MS = 1000;
export const CHAIN_MAX_POLL_MS = 10_000;
/** the Hub's "connected again" only subscribes anew this long after the last (re)subscribe: no loop with our own reconnects */
export const CHAIN_RESUBSCRIBE_COOLDOWN_MS = 10_000;

/** how a row reached this device (?debug=chain) */
export type ChainVia = 'sub' | 'poll' | 'wake' | 'deadline' | 'lost' | 'live';

/** waiting for the other player's move (not before the match starts, not after it ends) */
export function waitingForOpponent(row: Pick<MatchRow, 'status' | 'turn' | 'winner'> | null, me: Side | undefined): boolean {
  return !!row && !!me && row.status === 'playing' && !row.winner && row.turn !== me;
}

/** the safety read's rhythm for this state of the match */
export function chainPollMs(o: { waiting: boolean; subscriptionFailed: boolean; dropped: boolean }): number {
  if (o.waiting) return CHAIN_WAIT_POLL_MS;
  if (o.subscriptionFailed || o.dropped) return CHAIN_FALLBACK_POLL_MS;
  return CHAIN_IDLE_POLL_MS;
}

export interface WatchMatchOptions {
  /** this device's seat: decides when it is waiting for the other player */
  me?: Side;
  /** every row received, also old copies and repeats (?debug=chain); `fresh` = passed on to onChange */
  onArrive?: (row: MatchRow, via: ChainVia, fresh: boolean) => void;
}
export type WatchedMatch = (() => void) & {
  /** the screen came back on / the network returned: read now, subscribe again */
  wake: () => void;
  /** read now */
  check: () => void;
};

/** watchers by match id: a turn write that lost the race makes them read at once */
const readers = new Map<string, Set<(via: ChainVia) => void>>();
function readNow(id: string, via: ChainVia) {
  readers.get(id)?.forEach((r) => r(via));
}

function errorsOf(e: unknown): Array<{ message?: string; errorType?: string }> {
  const errs = (e as { errors?: Array<{ message?: string; errorType?: string }> })?.errors;
  return Array.isArray(errs) ? errs : [];
}

/** The write lost the race (someone else changed the row first). */
export function isConditionFailure(e: unknown): boolean {
  return errorsOf(e).some((x) => /ConditionalCheckFailed|conditional request failed/i.test(`${x.errorType ?? ''} ${x.message ?? ''}`));
}

function messageOf(e: unknown): string {
  const errs = errorsOf(e);
  if (errs.length) return errs.map((x) => x.message).join(', ');
  return (e as Error)?.message ?? String(e);
}

async function gql<T>(query: string, variables: object): Promise<T> {
  const auth = await dataAuth();
  const res = (await client.graphql({ query, variables: variables as never, ...auth })) as { data: T };
  return res.data;
}

export function useChainMatch() {
  async function getMatch(id: string): Promise<MatchRow | null> {
    const row = (await gql<{ getChainMatch: MatchRow | null }>(GET, { id })).getChainMatch;
    noteRowTime(row);
    return row;
  }

  /** A room still waiting for its second player, by code. */
  async function findOpenMatch(typed: string): Promise<MatchRow | null> {
    const code = normalizeClassCode(typed);
    if (!code) return null;
    let nextToken: string | null = null;
    do {
      const d: { chainMatchesByCode: { items: MatchRow[]; nextToken: string | null } } = await gql(BY_CODE, {
        code,
        filter: { status: { eq: 'waiting' } },
        limit: 100,
        nextToken,
      });
      // TTL deletes late: an expired room is not a room any more
      d.chainMatchesByCode.items.forEach((m) => noteRowTime(m));
      const found = d.chainMatchesByCode.items.find((m) => isFreshRoom(m));
      if (found) return found;
      nextToken = d.chainMatchesByCode.nextToken;
    } while (nextToken);
    return null;
  }

  async function createMatch(input: { nameA: string; seconds: number; wordSetId?: string | null }): Promise<MatchRow> {
    const row = {
      id: newRecordId(),
      code: generateClassCode(),
      nameA: input.nameA.normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, 40),
      status: 'waiting',
      chain: '[]',
      turn: 'A',
      turnNo: 0,
      heartsA: HEARTS,
      heartsB: HEARTS,
      scoreA: 0,
      scoreB: 0,
      seconds: input.seconds,
      wordSetId: input.wordSetId || null,
    };
    try {
      // refused for the clock → once more, with the server's time (same id)
      const made = await withClockRetry(() => gql<{ createChainMatch: MatchRow }>(CREATE, { input: { ...row, expiresAt: roomExpiresAt() } }), isClockSkewError);
      noteRowTime(made.createChainMatch, true);
      return made.createChainMatch;
    } catch (e) {
      throw new Error(`Không tạo được phòng (${messageOf(e)})`);
    }
  }

  /** Take the second seat. Null when someone else got it first. A moves first. */
  async function joinMatch(id: string, nameB: string, seconds: number): Promise<MatchRow | null> {
    const input = () => ({
      id,
      nameB: nameB.normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, 40),
      status: 'playing',
      deadline: new Date(serverNow() + seconds * 1000).toISOString(),
    });
    try {
      const d = await withClockRetry(() => gql<{ updateChainMatch: MatchRow }>(UPDATE, { input: input(), condition: { status: { eq: 'waiting' } } }), isClockSkewError);
      noteRowTime(d.updateChainMatch, true);
      return d.updateChainMatch;
    } catch (e) {
      if (isConditionFailure(e)) return null;
      throw new Error(`Không vào được phòng (${messageOf(e)})`);
    }
  }

  /**
   * Write a turn (move, penalty or correction) only if the row is still at
   * `expectedTurnNo`. Null when another write got there first: the
   * subscription brings the winning state.
   */
  async function writeTurn(id: string, expectedTurnNo: number, patch: Record<string, unknown>): Promise<MatchRow | null> {
    // a deadline is "so many seconds from now": kept that way if it is sent again with a corrected clock
    const ahead = typeof patch.deadline === 'string' ? Date.parse(patch.deadline) - serverNow() : null;
    const input = () => ({ id, ...patch, ...(ahead === null ? {} : { deadline: new Date(serverNow() + ahead).toISOString() }) });
    try {
      const d = await withClockRetry(() => gql<{ updateChainMatch: MatchRow }>(UPDATE, { input: input(), condition: { turnNo: { eq: expectedTurnNo } } }), isClockSkewError);
      noteRowTime(d.updateChainMatch, true);
      return d.updateChainMatch;
    } catch (e) {
      if (isConditionFailure(e)) {
        // the row moved on without us: fetch the winning state now, not at the next poll
        readNow(id, 'lost');
        return null;
      }
      throw new Error(messageOf(e));
    }
  }

  /** Keep `onChange` fed with the room's latest row until stop() is called. */
  function watchMatch(id: string, onChange: (row: MatchRow, via: ChainVia) => void, options: WatchMatchOptions = {}): WatchedMatch {
    const { me, onArrive } = options;
    let stopped = false;
    let sub: { unsubscribe: () => void } | null = null;
    let subscribedAt = 0;
    let failed = false;
    /** the realtime connection was up during this watch and is not any more */
    let seenConnected = isLiveConnected();
    let dropped = false;
    let latest: MatchRow | null = null;
    let deadlineTimer: ReturnType<typeof setTimeout> | null = null;
    let lastTurnNo = -1;
    let lastStatus = '';
    const stop = () => {
      stopped = true;
      sub?.unsubscribe();
      sub = null;
      poller.stop();
      offLive();
      if (deadlineTimer) clearTimeout(deadlineTimer);
      deadlineTimer = null;
      readers.get(id)?.delete(read);
      if (readers.get(id)?.size === 0) readers.delete(id);
    };
    const repoll = () => {
      if (!stopped) poller.every(chainPollMs({ waiting: waitingForOpponent(latest, me), subscriptionFailed: failed, dropped }));
    };
    /** one read just after the other player's deadline: their turn ends (move or penalty) then */
    const planDeadlineRead = () => {
      if (deadlineTimer) clearTimeout(deadlineTimer);
      deadlineTimer = null;
      if (!latest?.deadline || !waitingForOpponent(latest, me)) return;
      const at = Date.parse(latest.deadline) + CHAIN_DEADLINE_READ_MS;
      if (!Number.isFinite(at)) return;
      deadlineTimer = setTimeout(() => {
        deadlineTimer = null;
        read('deadline');
      }, Math.max(0, at - serverNow()));
    };
    const push = (row: MatchRow | null | undefined, via: ChainVia) => {
      if (stopped || !row) return;
      // older copies arriving late (poll vs subscription) are dropped
      const fresh = !(row.turnNo < lastTurnNo || (row.turnNo === lastTurnNo && row.status === lastStatus));
      onArrive?.(row, via, fresh);
      if (!fresh) return;
      const wasWaiting = waitingForOpponent(latest, me);
      lastTurnNo = row.turnNo;
      lastStatus = row.status;
      latest = row;
      onChange(row, via);
      // "ended" is final: stop, or a review screen left open keeps polling
      if (row.status === 'ended') return stop();
      planDeadlineRead();
      // whose turn it is decides the rhythm
      if (waitingForOpponent(row, me) !== wasWaiting) repoll();
    };
    const read = (via: ChainVia) => {
      if (!stopped) void getMatch(id).then((r) => push(r, via), () => {});
    };
    // backs off while reads fail, at most 10 s on this screen (utils/poller.ts)
    const poller = createPoller(() => getMatch(id).then((r) => push(r, 'poll')), { maxMs: CHAIN_MAX_POLL_MS });

    const listen = () =>
      void dataAuth().then((auth) => {
        if (stopped) return;
        subscribedAt = Date.now();
        try {
          const obs = client.graphql({ query: ON_UPDATE, variables: { filter: { id: { eq: id } } }, ...auth }) as unknown as {
            subscribe: (o: { next: (v: { data: { onUpdateChainMatch: MatchRow } }) => void; error: () => void }) => { unsubscribe: () => void };
          };
          const s = obs.subscribe({
            next: (v) => push(v?.data?.onUpdateChainMatch, 'sub'),
            error: () => {
              failed = true;
              repoll();
            },
          });
          if (stopped) s.unsubscribe();
          else {
            sub?.unsubscribe();
            sub = s;
          }
        } catch {
          failed = true;
          repoll();
        }
      });
    /** close the old subscription, open a new one, read now, polling rhythm (and backoff) reset */
    const reconnect = (via: ChainVia, resubscribe: boolean) => {
      if (stopped) return;
      if (resubscribe) {
        sub?.unsubscribe();
        sub = null;
        failed = false;
        listen();
      }
      repoll();
      read(via);
    };

    // the realtime connection's state (utils/liveConnection.ts, Amplify Hub "api")
    const offLive = onLiveChange(() => {
      if (stopped) return;
      if (isLiveConnected()) {
        const wasDropped = dropped;
        seenConnected = true;
        dropped = false;
        // back after a drop: the subscription may not have survived it
        if (wasDropped) reconnect('live', Date.now() - subscribedAt >= CHAIN_RESUBSCRIBE_COOLDOWN_MS);
        else repoll();
      } else if (seenConnected) {
        dropped = true;
        repoll();
      }
    });

    if (!readers.has(id)) readers.set(id, new Set());
    readers.get(id)!.add(read);
    read('poll');
    repoll();
    listen();
    return Object.assign(stop, {
      wake: () => reconnect('wake', true),
      check: () => read('poll'),
    });
  }

  return { getMatch, findOpenMatch, createMatch, joinMatch, writeTurn, watchMatch };
}
