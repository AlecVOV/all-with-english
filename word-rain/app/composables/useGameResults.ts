import { generateClient } from 'aws-amplify/data';
import type { Schema } from '../../amplify/data/resource';
import { newRecordId, runOne, type MutationResult } from '../utils/mutationBatch';
import { dataAuth, ensureSession, useTeacher } from './useTeacher';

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
  query ListGameResults($limit: Int, $nextToken: String) {
    listGameResults(limit: $limit, nextToken: $nextToken) {
      items { ${FIELDS} }
      nextToken
    }
  }
`;

// ---------- the student's name and class, remembered on this device ----------

const PROFILE_KEY = 'wordrain:student';

export interface StudentProfile {
  name: string;
  /** the code as typed (normalized) */
  code: string;
  /** filled once the code was found */
  classId: string | null;
  className: string | null;
  teacher: string | null;
}

export const EMPTY_PROFILE: StudentProfile = { name: '', code: '', classId: null, className: null, teacher: null };

export function loadProfile(store: Storage | null = safeStorage()): StudentProfile {
  try {
    const raw = store?.getItem(PROFILE_KEY);
    const p = raw ? (JSON.parse(raw) as Partial<StudentProfile>) : {};
    const str = (v: unknown) => (typeof v === 'string' ? v : null);
    return {
      name: str(p.name) ?? '',
      code: str(p.code) ?? '',
      classId: str(p.classId),
      className: str(p.className),
      teacher: str(p.teacher),
    };
  } catch {
    return { ...EMPTY_PROFILE };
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

/** What goes into the row; "(không tên)" when the student left the name empty. */
export function resultInput(round: RoundSummary, profile: StudentProfile, id = newRecordId()) {
  const name = profile.name.normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);
  return {
    id,
    wordSetId: round.wordSetId,
    classId: profile.classId,
    teacher: profile.teacher,
    studentName: name || '(không tên)',
    rule: round.rule,
    style: round.style,
    speed: round.speed,
    points: round.points,
    cleared: round.cleared,
    misses: round.misses,
    seconds: round.seconds,
    completed: round.completed,
    missedWordIds: round.missedIds,
  };
}

export type SaveOutcome = 'saved' | 'failed' | 'skipped';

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
    if (useTeacher().session.value) return 'skipped';
    const input = resultInput(round, profile);
    try {
      await runOne(() => client.graphql({ query: CREATE, variables: { input } }) as Promise<MutationResult>);
      return 'saved';
    } catch {
      return 'failed';
    }
  }

  /** Every row the signed-in teacher may read (all pages). */
  async function listResults(): Promise<GameResultRow[]> {
    const auth = await dataAuth();
    const all: GameResultRow[] = [];
    let nextToken: string | null = null;
    do {
      let res: { data: { listGameResults: { items: GameResultRow[]; nextToken: string | null } } };
      try {
        res = (await client.graphql({ query: LIST, variables: { limit: 1000, nextToken }, ...auth })) as typeof res;
      } catch (e) {
        throw new Error(`Không tải được kết quả (${messageOf(e)})`);
      }
      all.push(...res.data.listGameResults.items);
      nextToken = res.data.listGameResults.nextToken;
    } while (nextToken);
    return all;
  }

  return { saveRound, listResults };
}
