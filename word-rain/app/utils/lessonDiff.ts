/**
 * Lessons since round 8: words kept as items [{ id, term, meaning }] on the
 * lesson, a status (pending / approved / rejected, none = approved), and a
 * revision per save. Pure helpers for the form, the review page and the
 * history page. The server resolvers (amplify/data/lessons) compute the same
 * summary for the revision they store.
 */
export interface LessonItem {
  id: string;
  term: string;
  meaning: string;
  /**
   * part of speech (round 11, utils/wordLine.ts), null when none. The app
   * always sends the key: the server refuses a list without it (an app from
   * before round 11 would wipe every part of speech by saving).
   */
  pos?: string | null;
}

/** an item's part of speech, missing (older items) read as null */
export const posOf = (w: { pos?: string | null }) => (typeof w.pos === 'string' && w.pos.trim() ? w.pos.trim() : null);

/** deleted (audit D2): deleteLesson hides a lesson everywhere; it comes back from its history. */
export type LessonStatus = 'pending' | 'approved' | 'rejected' | 'deleted';

/** A lesson from before round 8 has no status: it was approved by being there. */
export function lessonStatus(ws: { status?: string | null }): LessonStatus {
  return ws.status === 'pending' || ws.status === 'rejected' || ws.status === 'deleted' ? ws.status : 'approved';
}
export const isApproved = (ws: { status?: string | null }) => lessonStatus(ws) === 'approved';
export const isDeleted = (ws: { status?: string | null }) => lessonStatus(ws) === 'deleted';
/** waiting for a teacher: pending, or rejected (the author may fix it) */
export const isInReview = (ws: { status?: string | null }) => lessonStatus(ws) === 'pending' || lessonStatus(ws) === 'rejected';

export const STATUS_LABEL: Record<LessonStatus, string> = { pending: 'Đang chờ duyệt', approved: 'Đã duyệt', rejected: 'Bị từ chối', deleted: 'Đã xoá' };

/**
 * Give each edited word an id: the id it had before when the term is the
 * same (case and spacing ignored), so spaced-repetition boxes, "missed
 * words" and the teacher's statistics keep following it; a new id otherwise.
 */
export function assignItemIds(words: ReadonlyArray<{ term: string; meaning: string; pos?: string | null }>, previous: ReadonlyArray<LessonItem>, newId: () => string): LessonItem[] {
  const key = (t: string) => t.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
  const free = new Map<string, string>();
  for (const p of previous) if (!free.has(key(p.term))) free.set(key(p.term), p.id);
  return words.map((w) => {
    const k = key(w.term);
    const id = free.get(k);
    if (id) free.delete(k); // one id per word, even if a term were listed twice
    return { id: id ?? newId(), term: w.term.trim(), meaning: w.meaning.trim(), pos: posOf(w) };
  });
}

export interface ItemDiff {
  added: LessonItem[];
  removed: LessonItem[];
  /** same id, different term, meaning and/or part of speech */
  changed: Array<{ before: LessonItem; after: LessonItem }>;
}

/** What changed between two word lists (matched by id). */
export function diffItems(before: ReadonlyArray<LessonItem> | null, after: ReadonlyArray<LessonItem>): ItemDiff {
  const old = new Map((before ?? []).map((b) => [b.id, b]));
  const added: LessonItem[] = [];
  const changed: ItemDiff['changed'] = [];
  const kept = new Set<string>();
  for (const a of after) {
    kept.add(a.id);
    const b = old.get(a.id);
    if (!b) added.push(a);
    else if (b.term !== a.term || b.meaning !== a.meaning || posOf(b) !== posOf(a)) changed.push({ before: b, after: a });
  }
  const removed = (before ?? []).filter((b) => !kept.has(b.id));
  return { added, removed, changed };
}

/** "+3 từ, −1 từ, sửa 2 nghĩa" (the same wording the server stores). */
export function summarizeChange(beforeTitle: string | null, before: ReadonlyArray<LessonItem> | null, afterTitle: string, after: ReadonlyArray<LessonItem>): string {
  const parts: string[] = [];
  if (beforeTitle !== null && beforeTitle !== afterTitle) parts.push('đổi tên bài');
  if (!before) {
    parts.push(beforeTitle === null ? `Tạo bài ${after.length} từ` : `lưu theo cách mới, ${after.length} từ`);
    return parts.join(', ');
  }
  const d = diffItems(before, after);
  const terms = d.changed.filter((c) => c.before.term !== c.after.term).length;
  const meanings = d.changed.filter((c) => c.before.meaning !== c.after.meaning).length;
  const kinds = d.changed.filter((c) => posOf(c.before) !== posOf(c.after)).length;
  if (d.added.length) parts.push(`+${d.added.length} từ`);
  if (d.removed.length) parts.push(`−${d.removed.length} từ`);
  if (terms) parts.push(`sửa ${terms} từ`);
  if (meanings) parts.push(`sửa ${meanings} nghĩa`);
  if (kinds) parts.push(`sửa ${kinds} loại từ`);
  return parts.length ? parts.join(', ') : 'không đổi gì';
}

/** AWSJSON comes back as a string; older code paths may hand an object. Anything else → null. */
export function parseItems(value: unknown): LessonItem[] | null {
  let v = value;
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(v)) return null;
  return v
    .filter((w): w is LessonItem => !!w && typeof w.id === 'string' && typeof w.term === 'string' && typeof w.meaning === 'string')
    .map((w) => ({ id: w.id, term: w.term, meaning: w.meaning, pos: posOf(w) }));
}

export interface Snapshot {
  title: string;
  items: LessonItem[] | null;
  status: string | null;
  folderId: string | null;
}

/** A revision's before/after (AWSJSON) → a snapshot, or null. */
export function parseSnapshot(value: unknown): Snapshot | null {
  let v = value;
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch {
      return null;
    }
  }
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  return {
    title: typeof o.title === 'string' ? o.title : '',
    items: parseItems(o.items),
    status: typeof o.status === 'string' ? o.status : null,
    folderId: typeof o.folderId === 'string' ? o.folderId : null,
  };
}

/**
 * Size limit of a lesson's word list. DynamoDB stores at most 400 KB in one
 * item, and a revision holds the list twice (before and after), so a longer
 * list could never be saved, approved or restored. The resolvers in
 * amplify/data/lessons check the exact UTF-8 size (audit D1; round 10: util.urlEncode).
 */
export const LESSON_MAX_BYTES = 150_000;

/**
 * Upper bound of the list's UTF-8 size: its JSON length, plus 2 bytes for
 * every non-ASCII character (Vietnamese letters take 2–3 bytes). The
 * resolvers measure the exact size, never more, so the app refuses first.
 */
export function itemsBytes(items: ReadonlyArray<LessonItem>): number {
  const json = JSON.stringify(items.map((w) => ({ id: w.id, term: w.term, meaning: w.meaning, pos: posOf(w) })));
  return json.length + 2 * json.replace(/[\x00-\x7f]/g, '').length;
}

/** Why the list is too big to save, or null. */
export function lessonSizeProblem(items: ReadonlyArray<LessonItem>): string | null {
  const bytes = itemsBytes(items);
  if (bytes <= LESSON_MAX_BYTES) return null;
  const kb = (n: number) => Math.ceil(n / 1000);
  return `Bài quá dài để lưu (khoảng ${kb(bytes)} KB, tối đa ${kb(LESSON_MAX_BYTES)} KB). Hãy tách thành nhiều bài hoặc rút gọn phần nghĩa.`;
}
