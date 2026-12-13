import { generateClient } from 'aws-amplify/data';
import type { Schema } from '../../amplify/data/resource';
import { dataAuth, useTeacher } from './useTeacher';
import { graphqlErrorMessage, type Lesson } from './useWordSets';
import { parseSnapshot, type Snapshot } from '../utils/lessonDiff';

/**
 * Review queue and history (round 8): a lesson's revisions, approving or
 * rejecting it, restoring an older version. Reviewing and restoring are for
 * teachers/admins (the server checks the group too). Everyone may read
 * revisions, but only teachers/admins get the editor's email.
 */
const client = generateClient<Schema>();

export interface Revision {
  id: string;
  wordSetId: string;
  at: string;
  action: 'create' | 'edit' | 'approve' | 'reject' | 'restore' | 'delete' | 'suggest' | 'discard' | string;
  version?: number | null;
  editorName?: string | null;
  /** teachers/admins only */
  editorEmail?: string | null;
  summary?: string | null;
  before: Snapshot | null;
  after: Snapshot | null;
}

export const ACTION_LABEL: Record<string, string> = {
  create: 'Tạo bài',
  edit: 'Sửa',
  approve: 'Duyệt',
  reject: 'Từ chối',
  restore: 'Khôi phục',
  delete: 'Xoá bài',
  suggest: 'Đề xuất sửa',
  discard: 'Bỏ đề xuất',
};

const BASE = 'id wordSetId at action version editorName summary before after';
const revisionsQuery = (staff: boolean) => /* GraphQL */ `
  query RevisionsOfLesson($wordSetId: ID!, $limit: Int, $nextToken: String) {
    revisionsByWordSet(wordSetId: $wordSetId, sortDirection: DESC, limit: $limit, nextToken: $nextToken) {
      items { ${BASE}${staff ? ' editorEmail' : ''} }
      nextToken
    }
  }
`;
const FIELDS = 'id title wordCount folderId createdAt updatedAt status version createdByName rejectReason reviewedByName reviewedAt suggestionId suggestedByName suggestedAt';
/** (audit 1.7) apply or drop an editor's suggestion */
const REVIEW_SUGGESTION = /* GraphQL */ `
  mutation ReviewSuggestion($id: ID!, $revisionId: ID!, $decision: String!, $expectedVersion: Int!, $reviewerName: String) {
    reviewSuggestion(id: $id, revisionId: $revisionId, decision: $decision, expectedVersion: $expectedVersion, reviewerName: $reviewerName) { ${FIELDS} }
  }
`;
const REVIEW = /* GraphQL */ `
  mutation ReviewLesson($id: ID!, $decision: String!, $reason: String, $folderId: ID, $reviewerName: String) {
    reviewLesson(id: $id, decision: $decision, reason: $reason, folderId: $folderId, reviewerName: $reviewerName) { ${FIELDS} }
  }
`;
const RESTORE = /* GraphQL */ `
  mutation RestoreLesson($id: ID!, $revisionId: ID!, $expectedVersion: Int!, $editorName: String) {
    restoreLesson(id: $id, revisionId: $revisionId, expectedVersion: $expectedVersion, editorName: $editorName) { ${FIELDS} }
  }
`;

async function call<T>(query: string, variables: object): Promise<T> {
  try {
    const res = (await client.graphql({ query, variables: variables as never, ...(await dataAuth()) })) as { data: T };
    return res.data;
  } catch (e) {
    throw new Error(graphqlErrorMessage(e));
  }
}

export function useLessonReview() {
  /** Every revision of a lesson, newest first (all pages). */
  async function listRevisions(wordSetId: string): Promise<Revision[]> {
    const staff = useTeacher().isTeacher.value;
    const out: Revision[] = [];
    let nextToken: string | null = null;
    do {
      const data: { revisionsByWordSet: { items: Array<Omit<Revision, 'before' | 'after'> & { before: unknown; after: unknown }>; nextToken: string | null } } =
        await call(revisionsQuery(staff), { wordSetId, limit: 200, nextToken });
      for (const r of data.revisionsByWordSet.items) out.push({ ...r, before: parseSnapshot(r.before), after: parseSnapshot(r.after) });
      nextToken = data.revisionsByWordSet.nextToken;
    } while (nextToken);
    return out;
  }

  async function reviewLesson(id: string, decision: 'approve' | 'reject', opts: { reason?: string; folderId?: string | null; reviewerName?: string } = {}): Promise<Lesson> {
    const data = await call<{ reviewLesson: Lesson }>(REVIEW, {
      id,
      decision,
      reason: opts.reason ?? null,
      folderId: opts.folderId ?? null,
      reviewerName: opts.reviewerName || null,
    });
    return data.reviewLesson;
  }

  async function restoreLesson(id: string, revisionId: string, expectedVersion: number, editorName?: string): Promise<Lesson> {
    const data = await call<{ restoreLesson: Lesson }>(RESTORE, { id, revisionId, expectedVersion, editorName: editorName || null });
    return data.restoreLesson;
  }

  /** Teachers/admins (audit 1.7): put an editor's suggestion live ('apply') or drop it ('discard'). */
  async function reviewSuggestion(id: string, revisionId: string, decision: 'apply' | 'discard', expectedVersion: number, reviewerName?: string): Promise<Lesson> {
    const data = await call<{ reviewSuggestion: Lesson }>(REVIEW_SUGGESTION, { id, revisionId, decision, expectedVersion, reviewerName: reviewerName || null });
    return data.reviewSuggestion;
  }

  return { listRevisions, reviewLesson, restoreLesson, reviewSuggestion };
}
