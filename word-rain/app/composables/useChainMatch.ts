import { generateClient } from 'aws-amplify/data';
import type { Schema } from '../../amplify/data/resource';
import { newRecordId } from '../utils/mutationBatch';
import { isFreshRoom, roomExpiresAt } from '../utils/rooms';
import { createPoller } from '../utils/poller';
import { noteRowTime, serverNow, withClockRetry } from '../utils/serverClock';
import { isClockSkewError } from '../utils/apiGuard';
import { HEARTS, type MatchRow } from '../utils/wordChain';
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

const SAFETY_POLL_MS = 8000;
const FALLBACK_POLL_MS = 2500;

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
      if (isConditionFailure(e)) return null;
      throw new Error(messageOf(e));
    }
  }

  /** Keep `onChange` fed with the room's latest row until stop() is called. */
  function watchMatch(id: string, onChange: (row: MatchRow) => void): () => void {
    let stopped = false;
    let sub: { unsubscribe: () => void } | null = null;
    let lastTurnNo = -1;
    let lastStatus = '';
    const stop = () => {
      stopped = true;
      sub?.unsubscribe();
      sub = null;
      poller.stop();
    };
    const push = (row: MatchRow | null) => {
      if (stopped || !row) return;
      // older copies arriving late (poll vs subscription) are dropped
      if (row.turnNo < lastTurnNo || (row.turnNo === lastTurnNo && row.status === lastStatus)) return;
      lastTurnNo = row.turnNo;
      lastStatus = row.status;
      onChange(row);
      // "ended" is final: stop, or a review screen left open keeps polling
      if (row.status === 'ended') stop();
    };
    const refresh = () => getMatch(id).then(push);
    // backs off while reads fail (utils/poller.ts)
    const poller = createPoller(refresh);
    const startPolling = (ms: number) => !stopped && poller.every(ms);
    void refresh().catch(() => {});
    startPolling(SAFETY_POLL_MS);
    void dataAuth().then((auth) => {
      if (stopped) return;
      try {
        const obs = client.graphql({ query: ON_UPDATE, variables: { filter: { id: { eq: id } } }, ...auth }) as unknown as {
          subscribe: (o: { next: (v: { data: { onUpdateChainMatch: MatchRow } }) => void; error: () => void }) => { unsubscribe: () => void };
        };
        const s = obs.subscribe({ next: (v) => push(v?.data?.onUpdateChainMatch), error: () => startPolling(FALLBACK_POLL_MS) });
        if (stopped) s.unsubscribe();
        else sub = s;
      } catch {
        startPolling(FALLBACK_POLL_MS);
      }
    });
    return stop;
  }

  return { getMatch, findOpenMatch, createMatch, joinMatch, writeTurn, watchMatch };
}
