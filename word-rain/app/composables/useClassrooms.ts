import { generateClient } from 'aws-amplify/data';
import type { Schema } from '../../amplify/data/resource';
import { newRecordId, runOne, type MutationResult } from '../utils/mutationBatch';
import { dataAuth, useTeacher } from './useTeacher';
import type { BoardRow } from '../utils/classroom';

/**
 * Classes a teacher runs. Students join one by typing its code at PRESS START
 * (no account), and the class's owner (the teacher's Cognito sub) is copied
 * into each saved round so the teacher sees only their own students.
 *
 * Written as plain GraphQL (not client.models.Classroom) so it does not depend
 * on model introspection in amplify_outputs.json being up to date.
 */
const client = generateClient<Schema>();

export interface Classroom {
  id: string;
  name: string;
  code: string;
  owner?: string | null;
  /** round 9: the teacher's email; read by teachers/admins only (guests never ask for it) */
  ownerEmail?: string | null;
  createdAt?: string | null;
  /** students see the class's top 10 (snapshot in leaderboard) */
  showLeaderboard?: boolean | null;
  /** AWSJSON: parse with parseBoard() */
  leaderboard?: unknown;
  leaderboardAt?: string | null;
}

const FIELDS = 'id name code owner createdAt showLeaderboard leaderboard leaderboardAt';
/** teachers/admins may also read ownerEmail (a guest asking for it gets an error) */
const STAFF_FIELDS = `${FIELDS} ownerEmail`;

const listQuery = (fields: string) => /* GraphQL */ `
  query ListClassrooms($filter: ModelClassroomFilterInput, $limit: Int, $nextToken: String) {
    listClassrooms(filter: $filter, limit: $limit, nextToken: $nextToken) {
      items { ${fields} }
      nextToken
    }
  }
`;
const LIST = listQuery(FIELDS);
const STAFF_LIST = listQuery(STAFF_FIELDS);
/** a class by its code, through the code index (listClassrooms with a filter scanned every class) */
const byCodeQuery = (fields: string) => /* GraphQL */ `
  query ClassroomsByCode($code: String!, $limit: Int, $nextToken: String) {
    classroomsByCode(code: $code, limit: $limit, nextToken: $nextToken) {
      items { ${fields} }
      nextToken
    }
  }
`;
const BY_CODE = byCodeQuery(FIELDS);
const STAFF_BY_CODE = byCodeQuery(STAFF_FIELDS);
const CREATE = /* GraphQL */ `
  mutation CreateClassroom($input: CreateClassroomInput!) {
    createClassroom(input: $input) { ${FIELDS} }
  }
`;
const GET = /* GraphQL */ `
  query GetClassroom($id: ID!) {
    getClassroom(id: $id) { ${FIELDS} }
  }
`;
const UPDATE = /* GraphQL */ `
  mutation UpdateClassroom($input: UpdateClassroomInput!) {
    updateClassroom(input: $input) { id }
  }
`;
const DELETE = /* GraphQL */ `
  mutation DeleteClassroom($input: DeleteClassroomInput!) {
    deleteClassroom(input: $input) { id }
  }
`;

/** No 0/O, 1/I/L: a code read off the board should not be ambiguous. */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 6;

export function generateClassCode(rand: () => number = Math.random): string {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[Math.floor(rand() * CODE_ALPHABET.length)];
  return code;
}

/** What a student typed → the stored form (upper case, no spaces/dashes). Null if it cannot be a code. */
export function normalizeClassCode(typed: string): string | null {
  const code = typed.toUpperCase().replace(/[\s-]+/g, '');
  return code.length === CODE_LENGTH && [...code].every((c) => CODE_ALPHABET.includes(c)) ? code : null;
}

function messageOf(e: unknown): string {
  const errs = (e as { errors?: { message: string }[] })?.errors;
  if (Array.isArray(errs) && errs.length) return errs.map((x) => x.message).join(', ');
  return (e as Error)?.message ?? String(e);
}

type Page = { items: Classroom[]; nextToken: string | null };

/** Every page of a list (or index) call; stopAtFirst: return as soon as a page has a row. */
async function listAll(by: { code: string } | null = null, stopAtFirst = false): Promise<Classroom[]> {
  const auth = await dataAuth();
  const staff = 'authMode' in auth;
  const all: Classroom[] = [];
  let nextToken: string | null = null;
  do {
    let page: Page;
    try {
      if (by) {
        const res = (await client.graphql({ query: staff ? STAFF_BY_CODE : BY_CODE, variables: { code: by.code, limit: 100, nextToken }, ...auth })) as {
          data: { classroomsByCode: Page };
        };
        page = res.data.classroomsByCode;
      } else {
        const res = (await client.graphql({ query: staff ? STAFF_LIST : LIST, variables: { limit: 1000, nextToken }, ...auth })) as {
          data: { listClassrooms: Page };
        };
        page = res.data.listClassrooms;
      }
    } catch (e) {
      throw new Error(messageOf(e));
    }
    all.push(...page.items);
    nextToken = page.nextToken;
  } while (nextToken && !(stopAtFirst && all.length));
  return all;
}

export function useClassrooms() {
  /**
   * A teacher gets their own classes, an admin every class; newest first.
   * (Since round 8 every signed-in user may read every class, so a
   * teacher's list is narrowed here to the classes they own.)
   */
  async function listClassrooms(): Promise<Classroom[]> {
    const all = await listAll();
    const { session, isTeacher, isAdmin } = useTeacher();
    const mine = isTeacher.value && !isAdmin.value ? all.filter((c) => c.owner === session.value?.sub) : all;
    return mine.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  }

  /** Look a typed code up (works for guests). Null when the code is malformed or unknown. */
  async function findClassByCode(typed: string): Promise<Classroom | null> {
    const code = normalizeClassCode(typed);
    if (!code) return null;
    const [found] = await listAll({ code }, true);
    return found ?? null;
  }

  /**
   * New class with a random code. 31^6 ≈ 900 million codes, so a clash is
   * not worth a lookup (which a teacher could not do anyway: they only see
   * their own classes).
   */
  async function createClassroom(name: string): Promise<Classroom> {
    const auth = await dataAuth();
    // id made here, so a retry after a lost response cannot create a second class
    // owner sent by the app: since round 8 only the teachers group may create, the owner rule no longer fills it
    const s = useTeacher().session.value;
    const input = { id: newRecordId(), name: name.trim(), code: generateClassCode(), owner: s?.sub ?? null, ownerEmail: s?.email || null };
    try {
      await runOne(() => client.graphql({ query: CREATE, variables: { input }, ...auth }) as Promise<MutationResult>);
    } catch (e) {
      throw new Error(`Không tạo được lớp (${messageOf(e)})`);
    }
    return { ...input, owner: useTeacher().session.value?.sub ?? null, createdAt: new Date().toISOString() };
  }

  async function deleteClassroom(id: string): Promise<void> {
    const auth = await dataAuth();
    try {
      await runOne(() => client.graphql({ query: DELETE, variables: { input: { id } }, ...auth }) as Promise<MutationResult>);
    } catch (e) {
      throw new Error(`Không xoá được lớp (${messageOf(e)})`);
    }
  }

  /** One class by id (students: their saved class, for assignments and the leaderboard). */
  async function getClassroom(id: string): Promise<Classroom | null> {
    const auth = await dataAuth();
    try {
      const res = (await client.graphql({ query: GET, variables: { id }, ...auth })) as { data: { getClassroom: Classroom | null } };
      return res.data.getClassroom;
    } catch (e) {
      throw new Error(messageOf(e));
    }
  }

  /** Turn the leaderboard on/off and/or publish a new top-10 snapshot. */
  async function updateLeaderboard(id: string, change: { show?: boolean; board?: BoardRow[] }): Promise<void> {
    const auth = await dataAuth();
    const input: Record<string, unknown> = { id };
    if (change.show !== undefined) input.showLeaderboard = change.show;
    if (change.board) {
      input.leaderboard = JSON.stringify(change.board);
      input.leaderboardAt = new Date().toISOString();
    }
    try {
      await runOne(() => client.graphql({ query: UPDATE, variables: { input }, ...auth }) as Promise<MutationResult>);
    } catch (e) {
      throw new Error(`Không cập nhật được bảng xếp hạng (${messageOf(e)})`);
    }
  }

  /** round 9: fill in the teacher's email on a class made before it was stored (its owner or an admin) */
  async function setOwnerEmail(id: string, ownerEmail: string): Promise<void> {
    const auth = await dataAuth();
    try {
      await runOne(() => client.graphql({ query: UPDATE, variables: { input: { id, ownerEmail } }, ...auth }) as Promise<MutationResult>);
    } catch (e) {
      throw new Error(messageOf(e));
    }
  }

  return { setOwnerEmail, listClassrooms, findClassByCode, getClassroom, createClassroom, deleteClassroom, updateLeaderboard };
}
