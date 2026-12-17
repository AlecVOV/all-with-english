import { generateClient } from 'aws-amplify/data';
import type { Schema } from '../../amplify/data/resource';
import { newRecordId, runOne, type MutationResult } from '../utils/mutationBatch';
import { generateClassCode, normalizeClassCode } from './useClassrooms';
import { dataAuth, useTeacher } from './useTeacher';
import type { BattleQuestion, BattleStatus } from '../utils/battle';
import { isFreshRoom, roomExpiresAt } from '../utils/rooms';
import { createPoller } from '../utils/poller';
import { noteRowTime, withClockRetry } from '../utils/serverClock';
import { isClockSkewError } from '../utils/apiGuard';
import { isLiveConnected, onLiveChange } from '../utils/liveConnection';

/**
 * Live class battle over AppSync (see amplify/data/resource.ts ¶). The host
 * (teacher) moves the Battle row along; players subscribe to it. The host
 * subscribes to the players' rows to see answers come in. Players' phones do
 * not (audit 2: every answer pushed to every phone was ~95% of the cost):
 * they read the list once per question, at the reveal (pages/battle/index.vue),
 * and the server refuses them the player subscriptions (modelGuard.js).
 *
 * AppSync only sends subscribers the fields the triggering mutation selected,
 * so every mutation here selects all fields. Subscriptions can be blocked
 * (school proxies cut WebSockets): every watcher also polls now and then, and
 * often once the subscription fails.
 */
const client = generateClient<Schema>();

export interface Battle {
  id: string;
  code: string;
  wordSetId: string;
  title: string;
  classId?: string | null;
  status: BattleStatus;
  questionIndex: number;
  questionCount: number;
  seconds: number;
  /** AWSJSON: parse with parseQuestions() */
  questions: unknown;
  bossHp?: number | null;
  owner?: string | null;
  expiresAt?: number | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface BattlePlayer {
  id: string;
  battleId: string;
  name: string;
  score: number;
  hits: number;
  answeredIndex: number;
  lastCorrect?: boolean | null;
  lastPoints?: number | null;
  updatedAt?: string | null;
}

const B = 'id code wordSetId title classId status questionIndex questionCount seconds questions bossHp owner expiresAt createdAt updatedAt';
const P = 'id battleId name score hits answeredIndex lastCorrect lastPoints createdAt updatedAt';

const GET_BATTLE = `query GetBattle($id: ID!) { getBattle(id: $id) { ${B} } }`;
/** open rooms with a code, through the code index (listBattles with a filter scanned every battle) */
const BATTLES_BY_CODE = `query BattlesByCode($code: String!, $filter: ModelBattleFilterInput, $limit: Int, $nextToken: String) {
  battlesByCode(code: $code, filter: $filter, limit: $limit, nextToken: $nextToken) { items { ${B} } nextToken } }`;
const CREATE_BATTLE = `mutation CreateBattle($input: CreateBattleInput!) { createBattle(input: $input) { ${B} } }`;
const UPDATE_BATTLE = `mutation UpdateBattle($input: UpdateBattleInput!) { updateBattle(input: $input) { ${B} } }`;
const ON_BATTLE = `subscription OnUpdateBattle($filter: ModelSubscriptionBattleFilterInput) { onUpdateBattle(filter: $filter) { ${B} } }`;

/** a battle's players through the battleId index (a Query; listBattlePlayers with a filter scanned every battle's rows) */
const PLAYERS_BY_BATTLE = `query PlayersByBattle($battleId: ID!, $limit: Int, $nextToken: String) {
  playersByBattle(battleId: $battleId, limit: $limit, nextToken: $nextToken) { items { ${P} } nextToken } }`;
const CREATE_PLAYER = `mutation CreateBattlePlayer($input: CreateBattlePlayerInput!) { createBattlePlayer(input: $input) { ${P} } }`;
const UPDATE_PLAYER = `mutation UpdateBattlePlayer($input: UpdateBattlePlayerInput!) { updateBattlePlayer(input: $input) { ${P} } }`;
const ON_PLAYER_CREATE = `subscription OnCreateBattlePlayer($filter: ModelSubscriptionBattlePlayerFilterInput) { onCreateBattlePlayer(filter: $filter) { ${P} } }`;
const ON_PLAYER_UPDATE = `subscription OnUpdateBattlePlayer($filter: ModelSubscriptionBattlePlayerFilterInput) { onUpdateBattlePlayer(filter: $filter) { ${P} } }`;

/** polling: a safety net while the subscription is up, often when it failed */
export const SAFETY_POLL_MS = 8000;
/** (audit 2) the realtime connection is known to be up: a slow safety net is enough */
export const CONNECTED_POLL_MS = 30_000;

/** how a battle update reached this device (?debug=battle) */
export type BattleVia = 'sub' | 'poll' | 'check';
export type WatchedBattle = (() => void) & { check: () => void; reconnect: () => void };
export const FALLBACK_POLL_MS = 2500;

/** how often a watcher polls: fast once its subscription failed, slow while realtime is up */
export function safetyPollMs(subscriptionFailed: boolean, connected: boolean): number {
  if (subscriptionFailed) return FALLBACK_POLL_MS;
  return connected ? CONNECTED_POLL_MS : SAFETY_POLL_MS;
}

/** (audit 2) a phone reads the players this long after the reveal: late answers land, and 35 phones do not ask at the same instant */
export function revealReadDelay(rand: () => number = Math.random): number {
  return 600 + Math.floor(rand() * 1400);
}
/** after the end, the last read of the players (answers sent at the last second) */
export const SETTLE_MS = 3000;

function messageOf(e: unknown): string {
  const errs = (e as { errors?: { message: string }[] })?.errors;
  if (Array.isArray(errs) && errs.length) return errs.map((x) => x.message).join(', ');
  return (e as Error)?.message ?? String(e);
}

async function gql<T>(query: string, variables: object): Promise<T> {
  const auth = await dataAuth();
  try {
    const res = (await client.graphql({ query, variables: variables as never, ...auth })) as { data: T };
    return res.data;
  } catch (e) {
    throw new Error(messageOf(e));
  }
}

async function mutate<T>(query: string, variables: object): Promise<T> {
  const auth = await dataAuth();
  let data: T | undefined;
  try {
    await runOne(async () => {
      const res = (await client.graphql({ query, variables: variables as never, ...auth })) as { data: T };
      data = res.data;
      return res as unknown as MutationResult;
    });
  } catch (e) {
    throw new Error(messageOf(e));
  }
  return data as T;
}

type Unsub = { unsubscribe: () => void };

/** Subscribe; on error call onFail (start polling). Returns the subscription, or null if it could not start. */
async function subscribe<T>(query: string, variables: object, onData: (d: T) => void, onFail: () => void): Promise<Unsub | null> {
  const auth = await dataAuth();
  try {
    const obs = client.graphql({ query, variables: variables as never, ...auth }) as unknown as {
      subscribe: (o: { next: (v: { data: T }) => void; error: (e: unknown) => void }) => Unsub;
    };
    return obs.subscribe({ next: (v) => v?.data && onData(v.data), error: () => onFail() });
  } catch {
    onFail();
    return null;
  }
}

export function useBattle() {
  async function getBattle(id: string): Promise<Battle | null> {
    const b = (await gql<{ getBattle: Battle | null }>(GET_BATTLE, { id })).getBattle;
    noteRowTime(b); // the server's now is at least its last write (utils/serverClock.ts)
    return b;
  }

  async function mustGet(id: string): Promise<Battle> {
    const b = await getBattle(id);
    if (!b) throw new Error('Không tìm thấy phòng thi đấu');
    return b;
  }

  /** An open (not ended) battle by its room code; null when malformed or not found. */
  async function findBattleByCode(typed: string): Promise<Battle | null> {
    const code = normalizeClassCode(typed);
    if (!code) return null;
    let nextToken: string | null = null;
    do {
      const d: { battlesByCode: { items: Battle[]; nextToken: string | null } } = await gql(BATTLES_BY_CODE, {
        code,
        filter: { status: { ne: 'ended' } },
        limit: 100,
        nextToken,
      });
      // TTL deletes late: an expired room is not a room any more
      d.battlesByCode.items.forEach((b) => noteRowTime(b));
      const found = d.battlesByCode.items.find((b) => isFreshRoom(b));
      if (found) return found;
      nextToken = d.battlesByCode.nextToken;
    } while (nextToken);
    return null;
  }

  async function createBattle(input: {
    id: string;
    wordSetId: string;
    title: string;
    classId?: string | null;
    questionCount: number;
    seconds: number;
    questions: BattleQuestion[];
  }): Promise<Battle> {
    const row = {
      ...input,
      classId: input.classId || null,
      code: generateClassCode(),
      status: 'lobby',
      questionIndex: 0,
      questions: JSON.stringify(input.questions),
      // round 8: create comes from the teachers group, not the owner rule, so the owner is sent
      owner: useTeacher().session.value?.sub ?? null,
    };
    // expiresAt from the server's now; refused for the clock → once more, corrected
    const made = await withClockRetry(
      () => mutate<{ createBattle: Battle } | undefined>(CREATE_BATTLE, { input: { ...row, expiresAt: roomExpiresAt() } }),
      isClockSkewError,
    );
    noteRowTime(made?.createBattle, true);
    // a retried create may come back without data: read it instead
    return made?.createBattle ?? (await mustGet(row.id));
  }

  async function updateBattle(id: string, patch: Partial<Pick<Battle, 'status' | 'questionIndex' | 'bossHp'>>): Promise<Battle> {
    const b = (await mutate<{ updateBattle: Battle } | undefined>(UPDATE_BATTLE, { input: { id, ...patch } }))?.updateBattle;
    noteRowTime(b, true);
    return b ?? (await mustGet(id));
  }

  async function listPlayers(battleId: string): Promise<BattlePlayer[]> {
    const all: BattlePlayer[] = [];
    let nextToken: string | null = null;
    do {
      const d: { playersByBattle: { items: BattlePlayer[]; nextToken: string | null } } = await gql(PLAYERS_BY_BATTLE, {
        battleId,
        limit: 1000,
        nextToken,
      });
      all.push(...d.playersByBattle.items);
      nextToken = d.playersByBattle.nextToken;
    } while (nextToken);
    return all;
  }

  async function joinBattle(battleId: string, name: string): Promise<BattlePlayer> {
    const base = {
      id: newRecordId(),
      battleId,
      name: name.normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, 40),
      score: 0,
      hits: 0,
      answeredIndex: -1,
    };
    // expiresAt from the server's now; refused for the clock → once more, corrected (same id)
    const made = await withClockRetry(
      () => mutate<{ createBattlePlayer: BattlePlayer } | undefined>(CREATE_PLAYER, { input: { ...base, expiresAt: roomExpiresAt() } }),
      isClockSkewError,
    );
    noteRowTime(made?.createBattlePlayer, true);
    return made?.createBattlePlayer ?? { ...base };
  }

  async function saveAnswer(p: Pick<BattlePlayer, 'id' | 'score' | 'hits' | 'answeredIndex' | 'lastCorrect' | 'lastPoints'>): Promise<BattlePlayer> {
    const d = await mutate<{ updateBattlePlayer: BattlePlayer } | undefined>(UPDATE_PLAYER, { input: p });
    noteRowTime(d?.updateBattlePlayer, true);
    return d?.updateBattlePlayer ?? (p as BattlePlayer);
  }

  /** Keep `onChange` fed with the battle's latest state until stop() is called. */
  /**
   * Follow one battle. onChange gets every newer copy and how it came
   * (subscription, the safety poll, or a check() the page asked for). The
   * returned stop() also has check() (read now: the phone expected a change
   * that has not come) and reconnect() (subscribe again and read: the screen
   * came back on, the network returned).
   */
  function watchBattle(id: string, onChange: (b: Battle, via: BattleVia) => void): WatchedBattle {
    let stopped = false;
    let sub: Unsub | null = null;
    let lastUpdate = '';
    const stop = () => {
      stopped = true;
      sub?.unsubscribe();
      sub = null;
      poller.stop();
      offLive();
    };
    const push = (b: Battle | null, via: BattleVia) => {
      if (stopped || !b) return;
      noteRowTime(b);
      // ignore older copies arriving late (poll vs subscription), and the same copy twice
      if (b.updatedAt && lastUpdate && b.updatedAt <= lastUpdate) return;
      lastUpdate = b.updatedAt ?? lastUpdate;
      onChange(b, via);
      // "ended" is final: nothing more to wait for (a screen left open would poll forever)
      if (b.status === 'ended') stop();
    };
    const read = (via: BattleVia) => getBattle(id).then((b) => push(b, via));
    const refresh = () => read('poll');
    // backs off while reads fail (utils/poller.ts)
    const poller = createPoller(refresh);
    // 8 s, 30 s once realtime is up, 2.5 s if the subscription failed
    let failed = false;
    const repoll = () => !stopped && poller.every(safetyPollMs(failed, isLiveConnected()));
    const offLive = onLiveChange(repoll);
    void refresh().catch(() => {});
    repoll();
    const fail = () => {
      failed = true;
      repoll();
    };
    const listen = () =>
      void subscribe<{ onUpdateBattle: Battle }>(ON_BATTLE, { filter: { id: { eq: id } } }, (d) => push(d.onUpdateBattle, 'sub'), fail).then((s) => {
        if (stopped) s?.unsubscribe();
        else sub = s;
      });
    listen();
    return Object.assign(stop, {
      check: () => {
        if (!stopped) void read('check').catch(() => {});
      },
      reconnect: () => {
        if (stopped) return;
        sub?.unsubscribe();
        sub = null;
        failed = false;
        listen();
        repoll();
        void read('check').catch(() => {});
      },
    });
  }

  /**
   * Every player of the battle, as they join and answer. The returned stop()
   * also has settle(): once the battle has ended, stop watching and read the
   * list one last time a few seconds later (a late answer still makes the
   * podium), instead of polling for as long as the screen stays open.
   */
  function watchPlayers(battleId: string, onChange: (players: BattlePlayer[]) => void): (() => void) & { settle: () => void } {
    let stopped = false;
    let settling = false;
    let last: ReturnType<typeof setTimeout> | null = null;
    const subs: Unsub[] = [];
    const byId = new Map<string, BattlePlayer>();
    const emit = () => !stopped && onChange([...byId.values()]);
    const upsert = (p: BattlePlayer | null | undefined) => {
      if (!p || p.battleId !== battleId) return;
      const old = byId.get(p.id);
      if (old?.updatedAt && p.updatedAt && p.updatedAt < old.updatedAt) return;
      byId.set(p.id, p);
      emit();
    };
    const refresh = () =>
      listPlayers(battleId).then((list) => {
        for (const p of list) upsert(p);
        emit();
      });
    // backs off while reads fail (utils/poller.ts); 8 s, 30 s once realtime is up, 2.5 s if a subscription failed
    const poller = createPoller(refresh);
    let failed = false;
    const repoll = () => !stopped && !settling && poller.every(safetyPollMs(failed, isLiveConnected()));
    const offLive = onLiveChange(repoll);
    void refresh().catch(() => {});
    repoll();
    const filter = { battleId: { eq: battleId } };
    const fail = () => {
      failed = true;
      repoll();
    };
    for (const [query, key] of [
      [ON_PLAYER_CREATE, 'onCreateBattlePlayer'],
      [ON_PLAYER_UPDATE, 'onUpdateBattlePlayer'],
    ] as const) {
      void subscribe<Record<string, BattlePlayer>>(query, { filter }, (d) => upsert(d[key]), fail).then((s) => {
        if (!s) return;
        if (stopped || settling) s.unsubscribe();
        else subs.push(s);
      });
    }
    const quiet = () => {
      subs.splice(0).forEach((s) => s.unsubscribe());
      poller.stop();
      offLive();
    };
    const stop = () => {
      stopped = true;
      if (last) clearTimeout(last);
      quiet();
    };
    return Object.assign(stop, {
      settle: () => {
        if (stopped || settling) return;
        settling = true;
        quiet();
        last = setTimeout(() => {
          last = null;
          if (!stopped) void refresh().then(
            () => (stopped = true),
            () => (stopped = true),
          );
        }, SETTLE_MS);
      },
    });
  }

  return { getBattle, findBattleByCode, createBattle, updateBattle, listPlayers, joinBattle, saveAnswer, watchBattle, watchPlayers };
}
