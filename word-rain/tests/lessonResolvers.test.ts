/**
 * The AppSync JS resolvers that write lessons (amplify/data/lessons): who may
 * do what, the version check, and that every write is one transaction of
 * lesson + revision. @aws-appsync/utils is replaced by tests/mocks/appsyncUtils.
 */
import { describe, expect, it } from 'vitest';
import type { AppSyncError } from './mocks/appsyncUtils';
import * as create from '../amplify/data/lessons/createLesson.js';
import * as load from '../amplify/data/lessons/loadLesson.js';
import * as save from '../amplify/data/lessons/saveLesson.js';
import * as review from '../amplify/data/lessons/reviewLesson.js';
import * as loadRev from '../amplify/data/lessons/loadRevision.js';
import * as restore from '../amplify/data/lessons/restoreLesson.js';
import * as folder from '../amplify/data/lessons/setLessonFolder.js';
import * as del from '../amplify/data/lessons/deleteLesson.js';
import * as loadFolders from '../amplify/data/lessons/loadFolders.js';

const API = 'api123';
const items = [
  { id: 'w1', term: 'apple', meaning: 'quả táo', pos: null },
  { id: 'w2', term: 'family', meaning: 'gia đình', pos: null },
];
const editor = { sub: 'sub-ed', claims: { sub: 'sub-ed', email: 'ed@x.vn' }, groups: null };
const teacher = { sub: 'sub-t', claims: { sub: 'sub-t', email: 't@x.vn', 'cognito:groups': ['teachers'] }, groups: ['teachers'] };
const guest = { cognitoIdentityId: 'ap-southeast-1:abc' };

function ctx(args: Record<string, unknown>, identity: unknown, stash: Record<string, unknown> = {}) {
  return { args, identity, stash: { awsAppsyncApiId: API, ...stash }, result: undefined as unknown, error: undefined as unknown };
}
const lesson = (over: Record<string, unknown> = {}) => ({ id: 'L1', title: 'Unit 1', items, wordCount: 2, version: 3, status: 'approved', ...over });

describe('createLesson', () => {
  it('an editor makes a pending lesson and its first revision in one transaction', () => {
    const c = ctx({ id: 'L1', title: ' Unit 1 ', items, creatorName: 'Lan' }, editor);
    const req = create.request(c);
    expect(req.operation).toBe('TransactWriteItems');
    // (audit 1.6) an editor's save also counts in the hourly quota row
    expect(req.transactItems.map((t: { table: string }) => t.table)).toEqual([`WordSet-${API}-NONE`, `WordSetRevision-${API}-NONE`, `UserProfile-${API}-NONE`]);
    const ws = req.transactItems[0].attributeValues;
    expect(ws).toMatchObject({ title: 'Unit 1', status: 'pending', version: 1, wordCount: 2, createdByName: 'Lan', createdBySub: 'sub-ed' });
    expect(req.transactItems[0].condition.expression).toContain('attribute_not_exists');
    expect(req.transactItems[1].attributeValues).toMatchObject({ action: 'create', wordSetId: 'L1', editorEmail: 'ed@x.vn', summary: 'Tạo bài 2 từ' });
    expect(create.response(c)).toMatchObject({ id: 'L1', status: 'pending' });
  });

  it('a teacher’s lesson is approved at once and may go straight into a folder', () => {
    const req = create.request(ctx({ id: 'L2', title: 'T', items, folderId: 'f9' }, teacher));
    expect(req.transactItems[0].attributeValues).toMatchObject({ status: 'approved', folderId: 'f9' });
  });

  it('an editor cannot file the lesson in a folder', () => {
    const req = create.request(ctx({ id: 'L2', title: 'T', items, folderId: 'f9' }, editor));
    expect(req.transactItems[0].attributeValues.folderId).toBeUndefined();
  });

  it('refuses guests, empty lessons and duplicate words', () => {
    expect(() => create.request(ctx({ id: 'L', title: 'T', items }, guest))).toThrow(/đăng nhập/);
    expect(() => create.request(ctx({ id: 'L', title: 'T', items: [] }, editor))).toThrow(/ít nhất 1 từ/);
    expect(() => create.request(ctx({ id: 'L', title: '  ', items }, editor))).toThrow(/tên/);
    expect(() => create.request(ctx({ id: 'L', title: 'T', items: [...items, { id: 'w3', term: 'Apple', meaning: 'x', pos: null }] }, editor))).toThrow(/trùng/);
    expect(() => create.request(ctx({ id: 'L', title: 'T', items: [{ id: 'w', term: 'a', meaning: '', pos: null }] }, editor))).toThrow(/thiếu/);
  });

  it('a retried create (same id) reports that it was already saved', () => {
    const c = ctx({ id: 'L1', title: 'T', items }, editor);
    create.request(c);
    c.error = { message: 'Transaction cancelled', type: 'DynamoDB:TransactionCanceledException' };
    c.result = { cancellationReasons: [{ type: 'ConditionalCheckFailed' }, { type: 'None' }] };
    expect(() => create.response(c)).toThrow(/đã được lưu/);
  });
});

describe('saveLesson', () => {
  const run = (args: Record<string, unknown>, identity: unknown, before = lesson()) => {
    const c = ctx({ id: 'L1', ...args }, identity);
    c.result = before;
    load.response(c);
    return { c, req: save.request(c) };
  };

  it('writes the lesson and a revision with before/after, conditional on the version', () => {
    const next = [items[0], { id: 'w2', term: 'family', meaning: 'gia đình, họ hàng', pos: null }, { id: 'w3', term: 'school', meaning: 'trường', pos: null }];
    // (audit 1.7) a direct edit of an approved lesson: a teacher's (an editor's is a suggestion, tested below)
    const { c, req } = run({ title: 'Unit 1', items: next, expectedVersion: 3, editorName: 'Lan' }, teacher);
    const [up, rev] = req.transactItems;
    expect(up.operation).toBe('UpdateItem');
    expect(up.condition.expression).toBe('#v = :v');
    expect(up.condition.expressionValues).toEqual({ ':v': 3 });
    expect(up.update.expressionValues).toMatchObject({ ':nv': 4, ':wc': 3 });
    expect(rev.attributeValues).toMatchObject({ action: 'edit', version: 4, summary: '+1 từ, sửa 1 nghĩa', editorSub: 'sub-t' });
    expect(rev.attributeValues.before.items).toEqual(items);
    expect(rev.attributeValues.after.items).toEqual(next);
    expect(save.response(c)).toMatchObject({ version: 4, wordCount: 3 });
  });

  it('refuses a save made on an older version (someone saved meanwhile)', () => {
    expect(() => run({ title: 'T', items, expectedVersion: 2 }, editor)).toThrow(/người khác sửa/);
  });

  it('a lesson from before round 8 (no version, words in Word rows) can be saved once with version 0', () => {
    const { req } = run({ title: 'Unit 1', items, expectedVersion: 0 }, teacher, { id: 'L1', title: 'Unit 1', wordCount: 2 } as never);
    expect(req.transactItems[0].condition.expression).toContain('attribute_not_exists(#v)');
    expect(req.transactItems[1].attributeValues.summary).toBe('lưu theo cách mới, 2 từ');
    expect(req.transactItems[1].attributeValues.before.items).toBeNull();
  });

  it('an editor’s change to a rejected lesson sends it back for review', () => {
    const { req } = run({ title: 'T', items, expectedVersion: 3 }, editor, lesson({ status: 'rejected', createdBySub: 'sub-ed' }));
    expect(req.transactItems[0].update.expressionValues[':s']).toBe('pending');
  });

  it('needs a signed-in user', () => {
    expect(() => run({ title: 'T', items, expectedVersion: 3 }, guest)).toThrow(/đăng nhập/);
  });

  it('a version clash at write time is reported the same way', () => {
    const { c } = run({ title: 'T', items, expectedVersion: 3 }, editor);
    c.error = { message: 'cancelled', type: 'DynamoDB:TransactionCanceledException' };
    c.result = { cancellationReasons: [{ type: 'ConditionalCheckFailed' }] };
    expect(() => save.response(c)).toThrow(/người khác sửa/);
  });
});

describe('reviewLesson', () => {
  const run = (args: Record<string, unknown>, identity: unknown, before = lesson({ status: 'pending' })) => {
    const c = ctx({ id: 'L1', ...args }, identity);
    c.result = before;
    load.response(c);
    return { c, req: review.request(c) };
  };

  it('approves into a folder, with a revision', () => {
    const { req } = run({ decision: 'approve', folderId: 'f9', reviewerName: 'Cô Hoa' }, teacher);
    const [up, rev] = req.transactItems;
    expect(up.update.expression).toMatch(/^SET .*#f = :f REMOVE #rr$/);
    expect(up.update.expressionValues).toMatchObject({ ':s': 'approved', ':f': 'f9' });
    expect(rev.attributeValues).toMatchObject({ action: 'approve', summary: 'Duyệt bài' });
  });

  it('rejecting needs a reason, and only staff may review', () => {
    expect(() => run({ decision: 'reject' }, teacher)).toThrow(/lý do/);
    const { req } = run({ decision: 'reject', reason: 'Sai nghĩa' }, teacher);
    expect(req.transactItems[0].update.expressionValues).toMatchObject({ ':s': 'rejected', ':rr': 'Sai nghĩa' });
    expect(() => run({ decision: 'approve' }, editor)).toThrow(/Chỉ giáo viên/);
    expect(() => run({ decision: 'maybe' }, teacher)).toThrow(/không hợp lệ/);
  });
});

describe('restoreLesson', () => {
  const rev = { id: 'R1', wordSetId: 'L1', at: '2026-12-01T00:00:00Z', version: 2, after: { title: 'Unit 1 cũ', items: [items[0]] } };
  const loaded = (revision = rev, current = lesson()) => {
    const c = ctx({ id: 'L1', revisionId: 'R1', expectedVersion: 3 }, teacher);
    c.result = { data: { [`WordSet-${API}-NONE`]: [current], [`WordSetRevision-${API}-NONE`]: [revision] } };
    loadRev.response(c);
    return c;
  };

  it('reads the lesson and the revision from both tables at once', () => {
    const req = loadRev.request(ctx({ id: 'L1', revisionId: 'R1' }, teacher));
    expect(Object.keys(req.tables)).toEqual([`WordSet-${API}-NONE`, `WordSetRevision-${API}-NONE`]);
  });

  it('puts the old title and words back, and the restore is itself a revision', () => {
    const c = loaded();
    const req = restore.request(c);
    expect(req.transactItems[0].update.expressionValues).toMatchObject({ ':t': 'Unit 1 cũ', ':wc': 1, ':nv': 4 });
    expect(req.transactItems[1].attributeValues).toMatchObject({ action: 'restore', version: 4 });
    expect(req.transactItems[1].attributeValues.before.items).toEqual(items);
  });

  it('refuses a revision of another lesson, an outdated page, and non-staff', () => {
    expect(() => loaded({ ...rev, wordSetId: 'L2' })).toThrow(/bản lưu/);
    const old = loaded();
    old.args.expectedVersion = 1;
    expect(() => restore.request(old)).toThrow(/người khác sửa/);
    const c = loaded();
    c.identity = editor;
    expect(() => restore.request(c)).toThrow(/Chỉ giáo viên/);
    expect(() => restore.request(loaded({ ...rev, after: { title: 'x', items: null } as never }))).toThrow(/không có danh sách/);
  });
});

describe('setLessonFolder', () => {
  it('sets or removes the folder of an existing lesson only', () => {
    const set = folder.request(ctx({ id: 'L1', folderId: 'f1' }, teacher));
    expect(set.update.expression).toBe('SET #f = :f, #u = :u');
    expect(set.condition.expression).toBe('attribute_exists(#id)');
    expect(folder.request(ctx({ id: 'L1', folderId: null }, teacher)).update.expression).toBe('SET #u = :u REMOVE #f');
  });
});

describe('parts of speech (round 11)', () => {
  it('createLesson and saveLesson keep each item’s pos, and the revision carries it', () => {
    const withPos = [{ id: 'w1', term: 'beauty', meaning: 'vẻ đẹp', pos: 'noun' }, { id: 'w2', term: 'run', meaning: 'chạy', pos: null }];
    const req = create.request(ctx({ id: 'L9', title: 'T', items: withPos }, editor));
    expect(JSON.stringify(req)).toContain('"pos":"noun"');
    const c = ctx({ id: 'L1', title: 'Unit 1', items: withPos, expectedVersion: 3 }, editor, { before: lesson() });
    expect(JSON.stringify(save.request(c))).toContain('"pos":"noun"');
  });

  it('an app from before round 11 (items without a pos key) is told to reload, and nothing is written', async () => {
    const { APP_OUTDATED_TEXT } = await import('../app/utils/apiGuard');
    const old = [{ id: 'w1', term: 'apple', meaning: 'quả táo' }];
    expect(() => create.request(ctx({ id: 'L9', title: 'T', items: old }, editor))).toThrow(APP_OUTDATED_TEXT);
    const c = ctx({ id: 'L1', title: 'Unit 1', items: old, expectedVersion: 3 }, editor, { before: lesson() });
    try {
      save.request(c);
      expect.unreachable();
    } catch (e) {
      expect((e as AppSyncError).type).toBe('AppOutdated');
    }
  });

  it('refuses a part of speech that is not text, or longer than 30 characters', () => {
    const bad = (pos: unknown) => () => create.request(ctx({ id: 'L9', title: 'T', items: [{ id: 'w1', term: 'a1', meaning: 'b', pos }] }, editor));
    expect(bad(5)).toThrow(/Loại từ/);
    expect(bad('x'.repeat(31))).toThrow(/tối đa 30/);
    expect(bad('  ')).not.toThrow(); // blank = none
  });

  it('the summary counts changed parts of speech, like the app', () => {
    const before = lesson({ items: [{ id: 'w1', term: 'apple', meaning: '(n) quả táo' }] });
    const c = ctx({ id: 'L1', title: 'Unit 1', items: [{ id: 'w1', term: 'apple', meaning: 'quả táo', pos: 'noun' }], expectedVersion: 3 }, editor, { before });
    expect(JSON.stringify(save.request(c))).toContain('sửa 1 nghĩa, sửa 1 loại từ');
  });
});

describe('lesson size (audit D1): refused with a clear message, before DynamoDB fails', () => {
  // 1000 words of the longest allowed term + meaning, Vietnamese: about 1.2 MB, far over 400 KB
  const huge = Array.from({ length: 1000 }, (_, i) => ({ id: `w${i}`, term: `từ ${i} `.padEnd(120, 'ạ'), meaning: 'nghĩa '.padEnd(300, 'ệ'), pos: null }));
  // about 120 KB: under the list limit, but two of them do not fit one revision
  const big = Array.from({ length: 400 }, (_, i) => ({ id: `w${i}`, term: `word ${i}`, meaning: 'nghĩa '.padEnd(90, 'ệ'), pos: null }));
  // the 300-word lesson a teacher might really make
  const normal = Array.from({ length: 300 }, (_, i) => ({ id: `w${i}`, term: `word number ${i}`, meaning: `nghĩa tiếng Việt của từ số ${i}`, pos: null }));

  it('createLesson and saveLesson refuse a list over the limit, and take a normal big one', () => {
    expect(() => create.request(ctx({ id: 'L9', title: 'T', items: huge }, editor))).toThrow(/quá dài để lưu.*tối đa 150 KB/);
    expect(create.request(ctx({ id: 'L9', title: 'T', items: normal }, editor)).operation).toBe('TransactWriteItems');
    const c = ctx({ id: 'L1', title: 'T', items: huge, expectedVersion: 3 }, editor, { before: lesson() });
    expect(() => save.request(c)).toThrow(/quá dài để lưu/);
  });

  it('counts a list of 3-byte Vietnamese letters like the app (itemsBytes), without regex (APPSYNC_JS has none)', async () => {
    const { itemsBytes } = await import('../app/utils/lessonDiff');
    // ~100 KB of JSON characters: under the limit as plain length, over it once each "ệ" counts 3 bytes
    const viet = Array.from({ length: 500 }, (_, i) => ({ id: `w${i}`, term: `w${i}`, meaning: 'ệ'.repeat(180), pos: null }));
    const bytes = itemsBytes(viet);
    expect(JSON.stringify(viet).length).toBeLessThan(150_000);
    expect(bytes).toBeGreaterThan(150_000);
    expect(() => create.request(ctx({ id: 'L9', title: 'T', items: viet }, editor))).toThrow(`khoảng ${Math.ceil(bytes / 1000)} KB`);
  });

  it('measures the real UTF-8 size: "ệ" is 3 bytes, "ă" 2 (round 10: comparing characters undercounted on AppSync)', () => {
    const list = (ch: string, words: number, n: number) => Array.from({ length: words }, (_, i) => ({ id: `w${i}`, term: `w${i}`, meaning: ch.repeat(n), pos: null }));
    const utf8 = (items: unknown) => Buffer.byteLength(JSON.stringify(items));
    // 2-byte letters: about 145 KB real, the app's estimate (3 per letter) says ~217 KB, so the app refuses first; the server lets it through
    const twoByte = list('ă', 440, 140);
    expect(utf8(twoByte)).toBeLessThan(150_000);
    expect(create.request(ctx({ id: 'L9', title: 'T', items: twoByte }, editor)).operation).toBe('TransactWriteItems');
    // 3-byte letters, 155 KB real: refused, with the real size in the message
    const threeByte = list('ệ', 380, 130);
    expect(utf8(threeByte)).toBeGreaterThan(150_000);
    expect(() => create.request(ctx({ id: 'L9', title: 'T', items: threeByte }, editor))).toThrow(`khoảng ${Math.ceil(utf8(threeByte) / 1000)} KB`);
  });

  it('saveLesson refuses when the old and new lists together would not fit the revision', () => {
    // a lesson saved before the limit existed, about 250 KB
    const old = Array.from({ length: 800 }, (_, i) => ({ id: `o${i}`, term: `old ${i}`, meaning: 'nghĩa '.padEnd(90, 'ệ'), pos: null }));
    const c = ctx({ id: 'L1', title: 'T', items: big, expectedVersion: 3 }, editor, { before: lesson({ items: old }) });
    expect(() => save.request(c)).toThrow(/lịch sử/);
    // the same new list over a small old one is fine
    const ok = ctx({ id: 'L1', title: 'T', items: big, expectedVersion: 3 }, editor, { before: lesson() });
    expect(save.request(ok).operation).toBe('TransactWriteItems');
  });

  it('reviewLesson and restoreLesson check the revision they write', () => {
    const c = ctx({ id: 'L1', decision: 'approve' }, teacher);
    c.result = lesson({ status: 'pending', items: huge });
    load.response(c);
    expect(() => review.request(c)).toThrow(/quá dài để lưu|lịch sử/);
    const r = ctx({ id: 'L1', revisionId: 'R1', expectedVersion: 3 }, teacher);
    r.result = {
      data: {
        [`WordSet-${API}-NONE`]: [lesson()],
        [`WordSetRevision-${API}-NONE`]: [{ id: 'R1', wordSetId: 'L1', at: 'x', after: { title: 'T', items: huge } }],
      },
    };
    loadRev.response(r);
    expect(() => restore.request(r)).toThrow(/quá dài để lưu/);
  });
});

describe('deleteLesson (audit D2): a soft delete with a revision', () => {
  const run = (identity: unknown, before = lesson()) => {
    const c = ctx({ id: 'L1', editorName: 'Cô Hoa' }, identity);
    c.result = before;
    load.response(c);
    return c;
  };

  it('marks the lesson deleted and keeps it whole in a "delete" revision, in one transaction', () => {
    const c = run(teacher);
    const req = del.request(c);
    expect(req.operation).toBe('TransactWriteItems');
    const [up, rev] = req.transactItems;
    expect(up.operation).toBe('UpdateItem');
    expect(up.update.expressionValues).toMatchObject({ ':s': 'deleted', ':nv': 4 });
    expect(up.condition.expressionValues).toMatchObject({ ':v': 3 });
    expect(rev.attributeValues).toMatchObject({ action: 'delete', wordSetId: 'L1', version: 4, editorName: 'Cô Hoa', editorEmail: 't@x.vn' });
    expect(rev.attributeValues.before).toMatchObject({ title: 'Unit 1', items, status: 'approved' });
    expect(del.response(c)).toMatchObject({ id: 'L1', status: 'deleted', version: 4 });
  });

  it('only staff may delete, and not twice', () => {
    expect(() => del.request(run(editor))).toThrow(/Chỉ giáo viên/);
    expect(() => del.request(run(teacher, lesson({ status: 'deleted' })))).toThrow(/đã bị xoá rồi/);
  });

  it('a deleted lesson cannot be edited or reviewed', () => {
    const s = ctx({ id: 'L1', title: 'T', items, expectedVersion: 3 }, editor, { before: lesson({ status: 'deleted' }) });
    expect(() => save.request(s)).toThrow(/đã bị xoá/);
    const r = ctx({ id: 'L1', decision: 'approve' }, teacher, { before: lesson({ status: 'deleted' }) });
    expect(() => review.request(r)).toThrow(/đã bị xoá/);
  });
});

describe('restoreLesson brings a deleted lesson back (audit D2)', () => {
  const loadedWith = (current: Record<string, unknown>, revision: Record<string, unknown>) => {
    const c = ctx({ id: 'L1', revisionId: revision.id, expectedVersion: current.version ?? 0 }, teacher);
    c.result = { data: { [`WordSet-${API}-NONE`]: [current], [`WordSetRevision-${API}-NONE`]: [revision] } };
    loadRev.response(c);
    return c;
  };

  it('from its delete revision: as it was before, with its old status', () => {
    const rev = { id: 'R9', wordSetId: 'L1', at: 'x', action: 'delete', version: 4, before: { title: 'Unit 1', items, status: 'pending' }, after: { title: 'Unit 1', items, status: 'deleted' } };
    const req = restore.request(loadedWith(lesson({ status: 'deleted', version: 4 }), rev));
    const [up, out] = req.transactItems;
    expect(up.update.expression).toContain('#s = :s');
    expect(up.update.expressionValues).toMatchObject({ ':s': 'pending', ':i': items, ':nv': 5 });
    expect(out.attributeValues).toMatchObject({ action: 'restore', after: { status: 'pending' } });
    expect(out.attributeValues.summary).toMatch(/bài đã xoá/);
  });

  it('a lesson from before round 8 (words in Word rows) comes back with its words untouched', () => {
    const rev = { id: 'R9', wordSetId: 'L1', at: 'x', action: 'delete', before: { title: 'Old', items: null, status: null } };
    const req = restore.request(loadedWith({ id: 'L1', title: 'Old', status: 'deleted', version: 1 }, rev));
    const up = req.transactItems[0];
    expect(up.update.expression).toBe('SET #t = :t, #v = :nv, #u = :u REMOVE #s');
    expect(up.update.expressionValues).not.toHaveProperty(':i');
  });

  it('from an older edit: the words of that edit, and approved again', () => {
    const rev = { id: 'R2', wordSetId: 'L1', at: 'x', action: 'edit', after: { title: 'Unit 1 cũ', items: [items[0]], status: 'approved' } };
    const req = restore.request(loadedWith(lesson({ status: 'deleted', version: 4 }), rev));
    expect(req.transactItems[0].update.expressionValues).toMatchObject({ ':s': 'approved', ':wc': 1 });
  });

  it('a lesson that is not deleted keeps its status, as before', () => {
    const rev = { id: 'R2', wordSetId: 'L1', at: 'x', action: 'edit', after: { title: 'T', items, status: 'approved' } };
    const req = restore.request(loadedWith(lesson({ status: 'pending' }), rev));
    expect(req.transactItems[0].update.expressionValues).toMatchObject({ ':s': 'pending' });
  });
});

describe('filing lessons: only in and out of the teacher\'s own folders (audit 1.4)', () => {
  const admin = { sub: 'sub-z', claims: { sub: 'sub-z', 'cognito:groups': ['admins'] }, groups: ['admins'] };
  const folders = { mine: { id: 'mine', owner: 'sub-t' }, theirs: { id: 'theirs', owner: 'sub-x' }, old: { id: 'old', owner: null } };

  it('loadFolders reads the folder asked for and the lesson\'s current one, in one batch', () => {
    const c = ctx({ id: 'L1', folderId: 'mine' }, teacher, { before: lesson({ folderId: 'theirs' }) });
    const req = loadFolders.request(c);
    expect(req.tables[`Folder-${API}-NONE`].keys).toEqual([{ id: 'mine' }, { id: 'theirs' }]);
    c.result = { data: { [`Folder-${API}-NONE`]: [folders.mine, folders.theirs] } };
    loadFolders.response(c);
    expect(Object.keys(c.stash.folders)).toEqual(['mine', 'theirs']);
    expect(loadFolders.request(ctx({ id: 'L1' }, teacher)).tables[`Folder-${API}-NONE`].keys).toEqual([{ id: '-' }]);
  });

  it('setLessonFolder: own folder yes; another teacher\'s or an ownerless one, in or out, no; admins anywhere', () => {
    const go = (identity: unknown, folderId: string | null, current: string | null) =>
      () => folder.request(ctx({ id: 'L1', folderId }, identity, { before: lesson({ folderId: current }), folders }));
    expect(go(teacher, 'mine', null)).not.toThrow();
    expect(go(teacher, null, 'mine')).not.toThrow();
    expect(go(teacher, 'theirs', null)).toThrow(/thư mục của chính mình/);
    expect(go(teacher, 'mine', 'theirs')).toThrow(/thư mục của chính mình/);
    expect(go(teacher, 'old', null)).toThrow(/thư mục của chính mình/);
    expect(go(admin, 'theirs', 'old')).not.toThrow();
  });

  it('createLesson and reviewLesson: the same rule for the folder asked for', () => {
    expect(() => create.request(ctx({ id: 'L5', title: 'T', items, folderId: 'theirs' }, teacher, { folders }))).toThrow(/thư mục của chính mình/);
    expect(create.request(ctx({ id: 'L5', title: 'T', items, folderId: 'mine' }, teacher, { folders })).transactItems[0].attributeValues.folderId).toBe('mine');
    const c = ctx({ id: 'L1', decision: 'approve', folderId: 'theirs' }, teacher, { before: lesson({ status: 'pending' }), folders });
    expect(() => review.request(c)).toThrow(/thư mục của chính mình/);
  });
});

describe('limits for self-registered editors (audit 1.6)', () => {
  it('countPending queries the creator index for pending lessons', async () => {
    const countPending = await import('../amplify/data/lessons/countPending.js');
    const c = ctx({}, editor);
    const req = countPending.request(c);
    expect(req).toMatchObject({ operation: 'Query', index: 'wordSetsByCreatedBySub', query: { expressionValues: { ':c': 'sub-ed' } } });
    c.result = { items: [{ id: 'a' }, { id: 'b' }] };
    countPending.response(c);
    expect(c.stash.pendingCount).toBe(2);
  });

  it('at most 5 pending lessons for an editor; teachers are not limited', () => {
    expect(() => create.request(ctx({ id: 'L9', title: 'T', items }, editor, { pendingCount: 5 }))).toThrow(/5 bài đang chờ duyệt/);
    expect(create.request(ctx({ id: 'L9', title: 'T', items }, editor, { pendingCount: 4 })).operation).toBe('TransactWriteItems');
    expect(create.request(ctx({ id: 'L9', title: 'T', items }, teacher, { pendingCount: 50 })).operation).toBe('TransactWriteItems');
  });

  it('an editor\u2019s save also counts in an hourly row nobody can read, refused past 30 an hour', () => {
    const req = create.request(ctx({ id: 'L9', title: 'T', items }, editor, { pendingCount: 0 }));
    const quota = req.transactItems[2];
    expect(quota.table).toBe(`UserProfile-${API}-NONE`);
    expect(quota.key.id).toBe('quota#sub-ed#2026121308');
    expect(quota.update.expressionValues).toMatchObject({ ':o': '__quota__', ':one': 1 });
    expect(quota.condition.expressionValues).toMatchObject({ ':max': 30 });
    const s = save.request(ctx({ id: 'L1', title: 'T', items, expectedVersion: 3 }, editor, { before: lesson({ status: 'pending' }) }));
    expect(s.transactItems).toHaveLength(3);
    // teachers: no quota row
    expect(create.request(ctx({ id: 'L9', title: 'T', items }, teacher)).transactItems).toHaveLength(2);
    // the transaction fails on the quota row: a clear message
    const c = ctx({ id: 'L9', title: 'T', items }, editor, { pendingCount: 0 });
    create.request(c);
    c.error = { message: 'cancelled', type: 'DynamoDB:TransactionCanceledException' };
    c.result = { cancellationReasons: [{ type: 'None' }, { type: 'None' }, { type: 'ConditionalCheckFailed' }] };
    expect(() => create.response(c)).toThrow(/quá nhiều lần trong một giờ/);
  });
});

describe('an editor\u2019s change to a live lesson is a suggestion (audit 1.7)', () => {
  const edited = [{ id: 'w1', term: 'apple', meaning: 'trái táo', pos: null }];
  const saveAs = (identity: unknown, before: Record<string, unknown>) => save.request(ctx({ id: 'L1', title: 'Unit 1', items: edited, expectedVersion: 3 }, identity, { before }));

  it('an approved lesson stays as it is: only a "suggest" revision and a mark on the lesson', () => {
    const req = saveAs(editor, lesson());
    const [up, rev, quota] = req.transactItems;
    expect(up.update.expression).toBe('SET #sid = :sid, #sby = :sby, #sat = :sat');
    expect(up.update.expressionValues).not.toHaveProperty(':items');
    expect(up.condition.expressionValues).toMatchObject({ ':v': 3 });
    expect(rev.attributeValues).toMatchObject({ action: 'suggest', version: 3, after: { items: edited } });
    expect(rev.attributeValues.summary).toMatch(/^Đề xuất: /);
    expect(quota.table).toBe(`UserProfile-${API}-NONE`);
    expect(up.update.expressionValues[':sid']).toBe(rev.attributeValues.id);
  });

  it('own pending or rejected lesson: changed at once, as before; someone else\u2019s pending one: a suggestion', () => {
    const own = lesson({ status: 'pending', createdBySub: 'sub-ed' });
    expect(saveAs(editor, own).transactItems[1].attributeValues.action).toBe('edit');
    expect(saveAs(editor, { ...own, status: 'rejected' }).transactItems[1].attributeValues.action).toBe('edit');
    expect(saveAs(editor, { ...own, createdBySub: 'someone' }).transactItems[1].attributeValues.action).toBe('suggest');
    // teachers: always at once
    expect(saveAs(teacher, lesson()).transactItems[1].attributeValues.action).toBe('edit');
  });
});

describe('reviewSuggestion: a teacher applies or drops it (audit 1.7)', () => {
  const suggest = { id: 'S1', wordSetId: 'L1', at: 'x', action: 'suggest', editorName: 'Lan', summary: 'Đề xuất: sửa 1 nghĩa', after: { title: 'Unit 1', items: [items[0]] } };
  const loaded = (current: Record<string, unknown>, revision: Record<string, unknown> = suggest, args: Record<string, unknown> = {}) => {
    const c = ctx({ id: 'L1', revisionId: revision.id, decision: 'apply', expectedVersion: current.version ?? 0, reviewerName: 'Cô Hoa', ...args }, teacher);
    c.result = { data: { [`WordSet-${API}-NONE`]: [current], [`WordSetRevision-${API}-NONE`]: [revision] } };
    loadRev.response(c);
    return c;
  };

  it('apply: the suggested words go live, version + 1, an "edit" revision, the mark removed', async () => {
    const reviewSuggestion = await import('../amplify/data/lessons/reviewSuggestion.js');
    const c = loaded(lesson({ suggestionId: 'S1' }));
    const req = reviewSuggestion.request(c);
    const [up, rev] = req.transactItems;
    expect(up.update.expression).toContain('REMOVE #sid, #sby, #sat');
    expect(up.update.expressionValues).toMatchObject({ ':i': [items[0]], ':nv': 4 });
    expect(up.condition.expression).toContain('#sid2 = :sid');
    expect(rev.attributeValues).toMatchObject({ action: 'edit', version: 4 });
    expect(rev.attributeValues.summary).toMatch(/Áp dụng đề xuất của Lan/);
    expect(reviewSuggestion.response(c)).toMatchObject({ version: 4, suggestionId: null });
  });

  it('discard: only the mark goes, with a "discard" revision; the words do not change', async () => {
    const reviewSuggestion = await import('../amplify/data/lessons/reviewSuggestion.js');
    const req = reviewSuggestion.request(loaded(lesson({ suggestionId: 'S1' }), suggest, { decision: 'discard' }));
    expect(req.transactItems[0].update.expression).toBe('SET #u = :u REMOVE #sid, #sby, #sat');
    expect(req.transactItems[1].attributeValues).toMatchObject({ action: 'discard', version: 3 });
  });

  it('refuses a suggestion already handled, a revision that is not one, an old page, and non-staff', async () => {
    const reviewSuggestion = await import('../amplify/data/lessons/reviewSuggestion.js');
    expect(() => reviewSuggestion.request(loaded(lesson({ suggestionId: 'OTHER' })))).toThrow(/đã được xử lý/);
    expect(() => reviewSuggestion.request(loaded(lesson({ suggestionId: 'S1' }), { ...suggest, action: 'edit' }))).toThrow(/đã được xử lý/);
    expect(() => reviewSuggestion.request(loaded(lesson({ suggestionId: 'S1' }), suggest, { expectedVersion: 1 }))).toThrow(/vừa được sửa/);
    const c = loaded(lesson({ suggestionId: 'S1' }));
    c.identity = editor;
    expect(() => reviewSuggestion.request(c)).toThrow(/Chỉ giáo viên/);
  });
});
