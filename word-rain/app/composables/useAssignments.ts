import { generateClient } from 'aws-amplify/data';
import type { Schema } from '../../amplify/data/resource';
import { newRecordId, runOne, type MutationResult } from '../utils/mutationBatch';
import { dataAuth, useTeacher } from './useTeacher';

/**
 * Lessons a teacher gives a class, with an optional due date. Students
 * (guests) read their class's assignments; teachers read all and manage their
 * own; admins manage all. Plain GraphQL, like useClassrooms.
 */
const client = generateClient<Schema>();

export interface Assignment {
  id: string;
  classId: string;
  wordSetId: string;
  title: string;
  dueDate?: string | null;
  note?: string | null;
  owner?: string | null;
  createdAt?: string | null;
}

const FIELDS = 'id classId wordSetId title dueDate note owner createdAt';

const LIST = /* GraphQL */ `
  query ListAssignments($filter: ModelAssignmentFilterInput, $limit: Int, $nextToken: String) {
    listAssignments(filter: $filter, limit: $limit, nextToken: $nextToken) {
      items { ${FIELDS} }
      nextToken
    }
  }
`;
const CREATE = /* GraphQL */ `
  mutation CreateAssignment($input: CreateAssignmentInput!) {
    createAssignment(input: $input) { ${FIELDS} }
  }
`;
const DELETE = /* GraphQL */ `
  mutation DeleteAssignment($input: DeleteAssignmentInput!) {
    deleteAssignment(input: $input) { id }
  }
`;

function messageOf(e: unknown): string {
  const errs = (e as { errors?: { message: string }[] })?.errors;
  if (Array.isArray(errs) && errs.length) return errs.map((x) => x.message).join(', ');
  return (e as Error)?.message ?? String(e);
}

/** Due soonest first; no due date last; then newest. */
export function sortAssignments<A extends Pick<Assignment, 'dueDate' | 'createdAt'>>(list: A[]): A[] {
  return [...list].sort(
    (a, b) =>
      (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || (b.createdAt ?? '').localeCompare(a.createdAt ?? ''),
  );
}

export function useAssignments() {
  /** One class's assignments (students), or every one the teacher may read. */
  async function listAssignments(classId?: string): Promise<Assignment[]> {
    const auth = await dataAuth();
    const filter = classId ? { classId: { eq: classId } } : undefined;
    const all: Assignment[] = [];
    let nextToken: string | null = null;
    do {
      let res: { data: { listAssignments: { items: Assignment[]; nextToken: string | null } } };
      try {
        res = (await client.graphql({ query: LIST, variables: { filter, limit: 1000, nextToken }, ...auth })) as typeof res;
      } catch (e) {
        throw new Error(`Không tải được bài được giao (${messageOf(e)})`);
      }
      all.push(...res.data.listAssignments.items);
      nextToken = res.data.listAssignments.nextToken;
    } while (nextToken);
    return sortAssignments(all);
  }

  async function createAssignment(input: { classId: string; wordSetId: string; title: string; dueDate?: string | null; note?: string | null }) {
    const auth = await dataAuth();
    const row = {
      id: newRecordId(),
      classId: input.classId,
      wordSetId: input.wordSetId,
      title: input.title,
      dueDate: input.dueDate || null,
      note: input.note?.trim() || null,
      // round 8: create comes from the teachers group, not the owner rule, so the owner is sent
      owner: useTeacher().session.value?.sub ?? null,
    };
    try {
      await runOne(() => client.graphql({ query: CREATE, variables: { input: row }, ...auth }) as Promise<MutationResult>);
    } catch (e) {
      throw new Error(`Không giao được bài (${messageOf(e)})`);
    }
    return { ...row, owner: useTeacher().session.value?.sub ?? null, createdAt: new Date().toISOString() } as Assignment;
  }

  async function deleteAssignment(id: string) {
    const auth = await dataAuth();
    try {
      await runOne(() => client.graphql({ query: DELETE, variables: { input: { id } }, ...auth }) as Promise<MutationResult>);
    } catch (e) {
      throw new Error(`Không xoá được bài giao (${messageOf(e)})`);
    }
  }

  return { listAssignments, createAssignment, deleteAssignment };
}
