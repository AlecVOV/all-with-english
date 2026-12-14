import { generateClient } from 'aws-amplify/data';
import type { Schema } from '../../amplify/data/resource';
import { newRecordId, runOne, type MutationResult } from '../utils/mutationBatch';
import { dataAuth, ensureSession, useTeacher } from './useTeacher';
import { activeClass, emptyProfile, parseProfile, PROFILE_KEY, type StudentProfile } from '../utils/profile';
import { serverNow, withClockRetry } from '../utils/serverClock';
import { isAppOutdatedError, isClockSkewError } from '../utils/apiGuard';

/**
 * One saved row per finished round, for the teacher's progress page. Guests
 * (students) may only create rows; teachers read their own classes' rows,
 * admins every row (see amplify/data/resource.ts). Plain GraphQL, like
 * useClassrooms, so a stale amplify_outputs.json does not matter.
 */
const client = generateClient<Schema>();

export interface GameResultRow {
  id: string;
  wordSetId: string;
  classId?: string | null;
  teacher?: string | null;
  studentName: string;
  rule: string;
  style: string;
  speed: string;
  points: number;
  cleared: number;
  misses: number;
  seconds: number;
  completed: boolean;
  missedWordIds?: (string | null)[] | null;
  createdAt?: string | null;
}

const FIELDS =
  'id wordSetId classId teacher studentName rule style speed points cleared misses seconds completed missedWordIds createdAt';

const CREATE = /* GraphQL */ `
  mutation CreateGameResult($input: CreateGameResultInput!) {
    createGameResult(input: $input) { id }
  }
`;
const LIST = /* GraphQL */ `
  query ListGameResults($filter: ModelGameResultFilterInput, $limit: Int, $nextToken: String) {
    listGameResults(filter: $filter, limit: $limit, nextToken: $nextToken) {
      items { ${FIELDS} }
      nextToken
    }
  }
`;
/** a teacher's rows through the teacher index (listGameResults scanned every result, then dropped the others) */
const BY_TEACHER = /* GraphQL */ `
  query ResultsByTeacher($teacher: String!, $filter: ModelGameResultFilterInput, $limit: Int, $nextToken: String) {
    resultsByTeacher(teacher: $teacher, filter: $filter, limit: $limit, nextToken: $nextToken) {
      items { ${FIELDS} }
      nextToken
    }
  }
`;

// ---------- the student's name and classes, remembered on this device ----------

export type { StudentProfile } from '../utils/profile';

/** The profile on this device, converted to the current version (utils/profile.ts). */
export function loadProfile(store: Storage | null = safeStorage()): StudentProfile {
  try {
    const raw = store?.getItem(PROFILE_KEY);
    return parseProfile(raw ? JSON.parse(raw) : null);
  } catch {
    return emptyProfile();
  }
}

export function saveProfile(p: StudentProfile, store: Storage | null = safeStorage()) {
  try {
    store?.setItem(PROFILE_KEY, JSON.stringify(p));
  } catch {
    // storage full or blocked: the student types it again next time
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

// ---------- saving ----------

export interface RoundSummary {
  wordSetId: string;
  rule: string;
  style: string;
  speed: string;
  points: number;
  cleared: number;
  misses: number;
  seconds: number;
  completed: boolean;
  missedIds: string[];
}

/** Longest name kept: enough for a full Vietnamese name, short enough for the table. */
export const NAME_MAX = 40;

/** What goes into the row, for the active class; "(không tên)" when the student left the name empty. */
/** (audit 1.3) results are kept 90 days: DynamoDB TTL deletes them after expiresAt (checked by the server) */
export const RESULT_DAYS = 90;
/** the server refuses more missed words than this (amplify/data/guards/modelGuard.js) */
const MAX_MISSED = 200;

/** ISO time RESULT_DAYS ago: the teacher pages show nothing older */
export function resultWindowStart(nowMs: number = Date.now()): string {
  return new Date(nowMs - RESULT_DAYS * 86400_000).toISOString();
}

/** expiresAt counts from the server's now (utils/serverClock.ts): the server refuses more than 3 days off */
export function resultInput(round: RoundSummary, profile: StudentProfile, id = newRecordId(), nowMs: number = serverNow()) {
  const name = profile.name.normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);
  const cls = activeClass(profile);
  return {
    id,
    wordSetId: round.wordSetId,
    classId: cls?.classId ?? null,
    teacher: cls?.teacher ?? null,
    studentName: name || '(không tên)',
    rule: round.rule,
    style: round.style,
    speed: round.speed,
    points: round.points,
    cleared: round.cleared,
    misses: round.misses,
    seconds: Math.min(86400, Math.max(0, Math.round(round.seconds))),
    completed: round.completed,
    missedWordIds: [...new Set(round.missedIds)].slice(0, MAX_MISSED),
    expiresAt: Math.floor(nowMs / 1000) + RESULT_DAYS * 86400,
  };
}

/** 'clock': refused because this device's clock is off (even after correcting); 'outdated': the app is older than the server */
export type SaveOutcome = 'saved' | 'failed' | 'skipped' | 'clock' | 'outdated';

function messageOf(e: unknown): string {
  const errs = (e as { errors?: { message: string }[] })?.errors;
  if (Array.isArray(errs) && errs.length) return errs.map((x) => x.message).join(', ');
  return (e as Error)?.message ?? String(e);
}

export function useGameResults() {
  /**
   * Save a finished round, once (client-made id: a retry after a lost
   * response cannot add a second row). Never throws: the result screen must
   * not depend on it. Skipped for a signed-in teacher (the backend only lets
   * guests write results) and for a round quit before anything happened.
   */
  async function saveRound(round: RoundSummary, profile: StudentProfile): Promise<SaveOutcome> {
    if (round.cleared === 0 && round.misses === 0) return 'skipped';
    await ensureSession();
    // teachers/admins only (round 8: a signed-in editor still plays as a guest and saves results)
    if (useTeacher().isTeacher.value) return 'skipped';
    // the same id on every try: a retry cannot add a second row
    const id = newRecordId();
    const send = () => runOne(() => client.graphql({ query: CREATE, variables: { input: resultInput(round, profile, id) } }) as Promise<MutationResult>);
    try {
      // refused for the clock: once more, with the server's time the refusal carried
      await withClockRetry(send, isClockSkewError);
      return 'saved';
    } catch (e) {
      // never silent: the result screen says why (StageResult.vue)
      if (isClockSkewError(e)) return 'clock';
      if (isAppOutdatedError(e)) return 'outdated';
      return 'failed';
    }
  }

  /**
   * Every row the signed-in teacher may read (all pages): a teacher's own
   * classes' rows through the teacher index; an admin, who may read every
   * row (including rounds played without a class), the whole table.
   */
  async function listResults(): Promise<GameResultRow[]> {
    const auth = await dataAuth();
    const { isAdmin, session } = useTeacher();
    const sub = session.value?.sub;
    const byTeacher = !isAdmin.value && !!sub;
    // (audit 1.3) only the last 90 days: older rows are deleted by TTL anyway, maybe a little late
    const filter = { createdAt: { ge: resultWindowStart() } };
    type Page = { items: GameResultRow[]; nextToken: string | null };
    const all: GameResultRow[] = [];
    let nextToken: string | null = null;
    do {
      let page: Page;
      try {
        if (byTeacher) {
          const res = (await client.graphql({ query: BY_TEACHER, variables: { teacher: sub, filter, limit: 1000, nextToken }, ...auth })) as {
            data: { resultsByTeacher: Page };
          };
          page = res.data.resultsByTeacher;
        } else {
          const res = (await client.graphql({ query: LIST, variables: { filter, limit: 1000, nextToken }, ...auth })) as { data: { listGameResults: Page } };
          page = res.data.listGameResults;
        }
      } catch (e) {
        throw new Error(`Không tải được kết quả (${messageOf(e)})`);
      }
      all.push(...page.items);
      nextToken = page.nextToken;
    } while (nextToken);
    const since = resultWindowStart();
    return all.filter((r) => !r.createdAt || r.createdAt >= since);
  }

  return { saveRound, listResults };
}
