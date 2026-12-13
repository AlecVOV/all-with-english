import { generateClient } from 'aws-amplify/data';
import type { Schema } from '../../amplify/data/resource';
import { newRecordId, runOne, type MutationResult } from '../utils/mutationBatch';
import { generateClassCode, normalizeClassCode } from './useClassrooms';
import { dataAuth, useTeacher } from './useTeacher';
import type { BattleQuestion, BattleStatus } from '../utils/battle';
import { isFreshRoom, roomExpiresAt } from '../utils/rooms';

/**
 * Live class battle over AppSync (see amplify/data/resource.ts ¶). The host
 * (teacher) moves the Battle row along; players subscribe to it. The host
 * subscribes to the players' rows to see answers come in.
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

/** polling while the subscription works (a safety net) and when it does not */
const SAFETY_POLL_MS = 8000;
const FALLBACK_POLL_MS = 2500;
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
    return (await gql<{ getBattle: Battle | null }>(GET_BATTLE, { id })).getBattle;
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
      expiresAt: roomExpiresAt(),
    };
    // a retried create may come back without data: read it instead
    return (await mutate<{ createBattle: Battle } | undefined>(CREATE_BATTLE, { input: row }))?.createBattle ?? (await mustGet(row.id));
  }

  async function updateBattle(id: string, patch: Partial<Pick<Battle, 'status' | 'questionIndex' | 'bossHp'>>): Promise<Battle> {
    return (await mutate<{ updateBattle: Battle } | undefined>(UPDATE_BATTLE, { input: { id, ...patch } }))?.updateBattle ?? (await mustGet(id));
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
    const input = {
      id: newRecordId(),
      battleId,
      name: name.normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, 40),
      score: 0,
      hits: 0,
      answeredIndex: -1,
      expiresAt: roomExpiresAt(),
    };
    return (await mutate<{ createBattlePlayer: BattlePlayer } | undefined>(CREATE_PLAYER, { input }))?.createBattlePlayer ?? { ...input };
  }

  async function saveAnswer(p: Pick<BattlePlayer, 'id' | 'score' | 'hits' | 'answeredIndex' | 'lastCorrect' | 'lastPoints'>): Promise<BattlePlayer> {
    const d = await mutate<{ updateBattlePlayer: BattlePlayer } | undefined>(UPDATE_PLAYER, { input: p });
    return d?.updateBattlePlayer ?? (p as BattlePlayer);
  }

  /** Keep `onChange` fed with the battle's latest state until stop() is called. */
  function watchBattle(id: string, onChange: (b: Battle) => void): () => void {
    let stopped = false;
    let sub: Unsub | null = null;
    let poll: ReturnType<typeof setInterval> | null = null;
    let lastUpdate = '';
    const stop = () => {
      stopped = true;
      sub?.unsubscribe();
      sub = null;
      if (poll) clearInterval(poll);
      poll = null;
    };
    const push = (b: Battle | null) => {
      if (stopped || !b) return;
      // ignore older copies arriving late (poll vs subscription)
      if (b.updatedAt && lastUpdate && b.updatedAt < lastUpdate) return;
      lastUpdate = b.updatedAt ?? lastUpdate;
      onChange(b);
      // "ended" is final: nothing more to wait for (a screen left open would poll forever)
      if (b.status === 'ended') stop();
    };
    const refresh = () => getBattle(id).then(push, () => {});
    const startPolling = (ms: number) => {
      if (stopped) return;
      if (poll) clearInterval(poll);
      poll = setInterval(refresh, ms);
    };
    void refresh();
    startPolling(SAFETY_POLL_MS);
    void subscribe<{ onUpdateBattle: Battle }>(ON_BATTLE, { filter: { id: { eq: id } } }, (d) => push(d.onUpdateBattle), () => startPolling(FALLBACK_POLL_MS)).then((s) => {
      if (stopped) s?.unsubscribe();
      else sub = s;
    });
    return stop;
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
    let poll: ReturnType<typeof setInterval> | null = null;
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
      }, () => {});
    const startPolling = (ms: number) => {
      if (stopped || settling) return;
      if (poll) clearInterval(poll);
      poll = setInterval(refresh, ms);
    };
    void refresh();
    startPolling(SAFETY_POLL_MS);
    const filter = { battleId: { eq: battleId } };
    const fail = () => startPolling(FALLBACK_POLL_MS);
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
      if (poll) clearInterval(poll);
      poll = null;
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
          if (!stopped) void refresh().then(() => (stopped = true));
        }, SETTLE_MS);
      },
    });
  }

  return { getBattle, findBattleByCode, createBattle, updateBattle, listPlayers, joinBattle, saveAnswer, watchBattle, watchPlayers };
}
