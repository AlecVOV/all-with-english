/**
 * setFolderClasses (amplify/data/folders): a teacher gives a folder to their
 * own classes only, other teachers' classes stay, an admin sets any list, and
 * the write is conditional on the list read first.
 */
import { describe, expect, it } from 'vitest';
import * as load from '../amplify/data/folders/loadFolder.js';
import * as lookUp from '../amplify/data/folders/loadFolderClasses.js';
import * as set from '../amplify/data/folders/setFolderClasses.js';

const API = 'api123';
const teacherA = { sub: 'sub-a', claims: { sub: 'sub-a', 'cognito:groups': ['teachers'] }, groups: ['teachers'] };
const teacherB = { sub: 'sub-b', claims: { sub: 'sub-b', 'cognito:groups': ['teachers'] }, groups: ['teachers'] };
const admin = { sub: 'sub-z', claims: { sub: 'sub-z', 'cognito:groups': ['admins'] }, groups: ['admins'] };
const editor = { sub: 'sub-e', claims: { sub: 'sub-e' }, groups: null };

/** classes in the Classroom table: id → owner */
const CLASSES: Record<string, string> = { a1: 'sub-a', a2: 'sub-a', b1: 'sub-b', b2: 'sub-b' };

/** Run the three steps as AppSync would, with the folder and Classroom table given. Returns the UpdateItem request. */
function run(identity: unknown, given: Record<string, unknown>, classIds: string[]) {
  // (audit 1.4) these cases are about a teacher's own folder; ownership has its own cases below
  const folder = 'owner' in given ? given : { ...given, owner: (identity as { sub?: string } | null)?.sub };
  const ctx: any = { args: { folderId: folder.id, classIds }, identity, stash: { awsAppsyncApiId: API }, result: undefined, error: undefined };
  expect(load.request(ctx)).toMatchObject({ operation: 'GetItem', key: { id: folder.id }, consistentRead: true });
  ctx.result = folder;
  load.response(ctx);
  const get = lookUp.request(ctx);
  expect(get.operation).toBe('TransactGetItems');
  expect(get.transactItems[0]).toEqual({ table: `Folder-${API}-NONE`, key: { id: folder.id } });
  ctx.result = {
    items: get.transactItems.map((t: { table: string; key: { id: string } }, i: number) =>
      i === 0 ? folder : CLASSES[t.key.id] ? { id: t.key.id, owner: CLASSES[t.key.id] } : null,
    ),
  };
  lookUp.response(ctx);
  return { ctx, req: set.request(ctx), get };
}
const listOf = (req: any) => req.update.expressionValues[':c'] ?? null;

describe('setFolderClasses', () => {
  it('a teacher turns a community folder into one for two of their classes', () => {
    const { req, get } = run(teacherA, { id: 'f1' }, ['a1', 'a2']);
    expect(get.transactItems.slice(1).map((t: any) => t.table)).toEqual([`Classroom-${API}-NONE`, `Classroom-${API}-NONE`]);
    expect(req.operation).toBe('UpdateItem');
    expect(req.update.expression).toBe('SET #c = :c, #u = :u');
    expect(listOf(req)).toEqual(['a1', 'a2']);
    // nobody gave it classes meanwhile
    expect(req.condition.expression).toContain('attribute_not_exists(#c)');
  });

  it('a teacher cannot add another teacher’s class or one that does not exist', () => {
    expect(() => run(teacherA, { id: 'f1' }, ['b1'])).toThrow(/lớp của chính mình/);
    expect(() => run(teacherA, { id: 'f1' }, ['zz'])).toThrow(/Không tìm thấy lớp/);
  });

  it('keeps the other teacher’s classes when a teacher changes their own', () => {
    const folder = { id: 'f1', classIds: ['b1', 'a1'] };
    // A swaps a1 for a2: b1 (teacher B) stays
    const { req } = run(teacherA, folder, ['a2']);
    expect(listOf(req)).toEqual(['b1', 'a2']);
    expect(req.condition.expression).toContain('#c = :old');
    expect(req.condition.expressionValues[':old']).toEqual(['b1', 'a1']);
    // A takes all of theirs off: still B's folder
    expect(listOf(run(teacherA, folder, []).req)).toEqual(['b1']);
    // B adds b2
    expect(listOf(run(teacherB, folder, ['b1', 'b2']).req)).toEqual(['b1', 'a1', 'b2']);
  });

  it('back to community when the last class is taken off', () => {
    const { req } = run(teacherA, { id: 'f1', classIds: ['a1'] }, []);
    expect(req.update.expression).toBe('SET #u = :u REMOVE #c');
  });

  it('drops classes that no longer exist', () => {
    expect(listOf(run(teacherB, { id: 'f1', classIds: ['gone', 'b1'] }, ['b1']).req)).toEqual(['b1']);
  });

  it('an admin sets the whole list, any teacher’s classes', () => {
    expect(listOf(run(admin, { id: 'f1', classIds: ['a1', 'b1'] }, ['b2']).req)).toEqual(['b2']);
    expect(run(admin, { id: 'f1', classIds: ['a1'] }, []).req.update.expression).toContain('REMOVE #c');
  });

  it('ignores duplicates and empty ids, refuses non-staff and too many classes', () => {
    expect(listOf(run(teacherA, { id: 'f1' }, ['a1', 'a1', '']).req)).toEqual(['a1']);
    expect(() => run(editor, { id: 'f1' }, ['a1'])).toThrow(/Chỉ giáo viên/);
    const many = Array.from({ length: 51 }, (_, i) => `c${i}`);
    expect(() => run(admin, { id: 'f1' }, many)).toThrow(/tối đa 50/);
  });

  it('reports a missing folder and a change made meanwhile', () => {
    const ctx: any = { args: { folderId: 'nope', classIds: [] }, identity: teacherA, stash: { awsAppsyncApiId: API }, result: null };
    expect(() => load.response(ctx)).toThrow(/Không tìm thấy thư mục/);
    const { ctx: c } = run(teacherA, { id: 'f1' }, ['a1']);
    c.error = { type: 'DynamoDB:ConditionalCheckFailedException', message: 'x' };
    expect(() => set.response(c)).toThrow(/người khác thay đổi/);
  });
});

describe('setFolderClasses: only the folder\'s owner or an admin (audit 1.4)', () => {
  it('a teacher cannot give another teacher\'s folder to classes', () => {
    expect(() => run(teacherA, { id: 'f1', owner: 'sub-b' }, ['a1'])).toThrow(/thư mục của chính mình/);
  });

  it('a folder without an owner (from before): admins only', () => {
    expect(() => run(teacherA, { id: 'f1', owner: null }, ['a1'])).toThrow(/thư mục của chính mình/);
    expect(run(admin, { id: 'f1', owner: null }, ['a1']).req.update.expression).toContain('SET #c');
  });
});
