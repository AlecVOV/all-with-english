import { generateClient } from 'aws-amplify/data';
import type { Schema } from '../../amplify/data/resource';
import { dataAuth, lessonAuth, useTeacher } from './useTeacher';
import { graphqlErrorMessage } from './useWordSets';
import { parseProfile, type StudentProfile } from '../utils/profile';

/**
 * Progress on an account (round 8, note Ω in resource.ts; round 10: the
 * whole progress, utils/progressSync.ts): one UserProfile row per user
 * (id = sub), read and written only by its owner, plus one ClassMember row
 * per class, so each class's teacher sees which students have an account.
 * The sync itself (when, merging, retries) is useProgressSync.
 */
const client = generateClient<Schema>();

const GET = /* GraphQL */ `
  query GetMyProfile($id: ID!) { getUserProfile(id: $id) { id profile updatedAt } }
`;
const CREATE = /* GraphQL */ `
  mutation CreateMyProfile($input: CreateUserProfileInput!) { createUserProfile(input: $input) { id updatedAt } }
`;
const UPDATE = /* GraphQL */ `
  mutation UpdateMyProfile($input: UpdateUserProfileInput!) { updateUserProfile(input: $input) { id updatedAt } }
`;
const LIST_MEMBERS = /* GraphQL */ `
  query ListMembers($filter: ModelClassMemberFilterInput, $limit: Int, $nextToken: String) {
    listClassMembers(filter: $filter, limit: $limit, nextToken: $nextToken) { items { id classId name teacher owner } nextToken }
  }
`;
const CREATE_MEMBER = /* GraphQL */ `
  mutation CreateMember($input: CreateClassMemberInput!) { createClassMember(input: $input) { id } }
`;
const UPDATE_MEMBER = /* GraphQL */ `
  mutation UpdateMember($input: UpdateClassMemberInput!) { updateClassMember(input: $input) { id } }
`;
const DELETE_MEMBER = /* GraphQL */ `
  mutation DeleteMember($input: DeleteClassMemberInput!) { deleteClassMember(input: $input) { id } }
`;

export interface ClassMemberRow {
  id: string;
  classId: string;
  name: string;
  teacher?: string | null;
  owner?: string | null;
}

/** The account's row as stored: `raw` is the profile JSON (any version, utils/progressSync parseProgress). */
export interface RemoteRow {
  raw: unknown;
  updatedAt: string | null;
}

async function call<T>(query: string, variables: object, auth: object): Promise<T> {
  try {
    const res = (await client.graphql({ query, variables: variables as never, ...auth })) as { data: T };
    return res.data;
  } catch (e) {
    throw new Error(graphqlErrorMessage(e));
  }
}

/** The member rows a profile should have: one per class (id = class + user, so saving twice updates it). */
export function memberRows(profile: StudentProfile, sub: string): ClassMemberRow[] {
  const name = profile.name.trim() || 'Học sinh';
  return profile.classes.map((c) => ({ id: `${c.classId}_${sub}`, classId: c.classId, name, teacher: c.teacher }));
}

export function useAccountProfile() {
  async function account() {
    const auth = await lessonAuth();
    const sub = useTeacher().session.value?.sub;
    if (!auth || !sub) throw new Error('Cần đăng nhập bằng email trước.');
    return { auth, sub };
  }

  /** The row saved on the account (raw JSON, parsed if AppSync sent a string), or null. */
  async function loadRow(): Promise<RemoteRow | null> {
    const { auth, sub } = await account();
    const data = await call<{ getUserProfile: { profile: unknown; updatedAt?: string | null } | null }>(GET, { id: sub }, auth);
    const row = data.getUserProfile;
    if (!row) return null;
    let raw = row.profile;
    if (typeof raw === 'string') {
      try {
        raw = JSON.parse(raw);
      } catch {
        // left as text: parseProgress calls it broken
      }
    }
    return { raw, updatedAt: row.updatedAt ?? null };
  }

  /** Write the account's document (create the row the first time). Returns the row's updatedAt. */
  async function saveRow(doc: unknown, exists: boolean): Promise<string | null> {
    const { auth, sub } = await account();
    const input = { id: sub, profile: JSON.stringify(doc) };
    const data = await call<Record<string, { updatedAt?: string | null } | null>>(exists ? UPDATE : CREATE, { input }, auth);
    return data[exists ? 'updateUserProfile' : 'createUserProfile']?.updatedAt ?? null;
  }

  /** The "has an account" rows of the profile's classes (after they changed). */
  async function saveMembers(profile: StudentProfile) {
    const { auth, sub } = await account();
    await syncMembers(parseProfile(profile), sub, auth);
  }

  async function syncMembers(profile: StudentProfile, sub: string, auth: object) {
    const wanted = memberRows(profile, sub);
    const mine: ClassMemberRow[] = [];
    let nextToken: string | null = null;
    do {
      const data: { listClassMembers: { items: ClassMemberRow[]; nextToken: string | null } } = await call(LIST_MEMBERS, { limit: 1000, nextToken }, auth);
      mine.push(...data.listClassMembers.items);
      nextToken = data.listClassMembers.nextToken;
    } while (nextToken);
    const have = new Set(mine.map((m) => m.id));
    for (const row of wanted) await call(have.has(row.id) ? UPDATE_MEMBER : CREATE_MEMBER, { input: row }, auth);
    const keep = new Set(wanted.map((w) => w.id));
    for (const old of mine) if (!keep.has(old.id)) await call(DELETE_MEMBER, { input: { id: old.id } }, auth);
  }

  /** Teachers/admins: students with an account in their classes (all pages). */
  async function listMembers(): Promise<ClassMemberRow[]> {
    const auth = await dataAuth();
    const out: ClassMemberRow[] = [];
    let nextToken: string | null = null;
    do {
      const data: { listClassMembers: { items: ClassMemberRow[]; nextToken: string | null } } = await call(LIST_MEMBERS, { limit: 1000, nextToken }, auth);
      out.push(...data.listClassMembers.items);
      nextToken = data.listClassMembers.nextToken;
    } while (nextToken);
    return out;
  }

  return { loadRow, saveRow, saveMembers, listMembers };
}
