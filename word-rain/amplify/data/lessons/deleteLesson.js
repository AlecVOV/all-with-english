/**
 * deleteLesson, step 2 (step 1 = loadLesson.js), audit D2: a teacher/admin
 * deletes a lesson WITHOUT losing it. The lesson gets status "deleted" (every
 * list hides it, its links stop working) and a revision "delete" keeps it as
 * it was, in one DynamoDB transaction, so it can be brought back from its
 * history (restoreLesson). Its Word rows, if any, stay. Conditional on the
 * version read in step 1. Deleting it twice is refused.
 */
import { util } from '@aws-appsync/utils';

/**
 * (audit D1) DynamoDB stores at most 400 KB in one item, and a revision holds
 * the word list twice (before and after). MAX_ITEMS_BYTES must match
 * LESSON_MAX_BYTES in app/utils/lessonDiff.ts.
 */
const MAX_ITEMS_BYTES = 150000;
const MAX_REVISION_BYTES = 360000;

/**
 * A word list's UTF-8 size. URL-encoding writes each byte outside a few ASCII
 * characters as %XX, so the length minus 2 per % is the byte count. (Comparing
 * each character with '\u007f' after split('') undercounts in APPSYNC_JS:
 * 981 of 5 000 Vietnamese letters, found on the round 10 sandbox.) The app's
 * itemsBytes counts a little more, so the app refuses first.
 */
function itemsBytes(items) {
  if (!Array.isArray(items)) return 0;
  const encoded = util.urlEncode(JSON.stringify(items));
  return encoded.length - 2 * (encoded.split('%').length - 1);
}

function kb(n) {
  return Math.ceil(n / 1000);
}

/** The new list fits, and so does the revision holding the old and the new one. */
function checkSize(beforeItems, afterItems) {
  const after = itemsBytes(afterItems);
  if (after > MAX_ITEMS_BYTES) {
    util.error('Bài quá dài để lưu (khoảng ' + kb(after) + ' KB, tối đa ' + kb(MAX_ITEMS_BYTES) + ' KB). Hãy tách thành nhiều bài hoặc rút gọn phần nghĩa.', 'BadRequest');
  }
  if (after + itemsBytes(beforeItems) > MAX_REVISION_BYTES) {
    util.error('Bài quá lớn để lưu kèm lịch sử sửa. Hãy tách thành nhiều bài.', 'BadRequest');
  }
}

function table(ctx, model) {
  return model + '-' + ctx.stash.awsAppsyncApiId + '-NONE';
}

function caller(ctx) {
  const id = ctx.identity || {};
  const claims = id.claims || {};
  const groups = id.groups || claims['cognito:groups'] || [];
  const staff = groups.indexOf('teachers') >= 0 || groups.indexOf('admins') >= 0;
  return { sub: id.sub || claims.sub || null, email: claims.email || null, staff: staff };
}

function cleanName(name) {
  const n = typeof name === 'string' ? name.trim().slice(0, 40) : '';
  return n || 'Giáo viên';
}

function snapshot(ws) {
  return {
    title: ws.title,
    items: Array.isArray(ws.items) ? ws.items : null,
    status: ws.status || null,
    folderId: ws.folderId || null,
  };
}

function versionCondition(version) {
  if (version === 0) {
    return {
      expression: 'attribute_not_exists(#v) OR #v = :v',
      expressionNames: { '#v': 'version' },
      expressionValues: util.dynamodb.toMapValues({ ':v': 0 }),
    };
  }
  return { expression: '#v = :v', expressionNames: { '#v': 'version' }, expressionValues: util.dynamodb.toMapValues({ ':v': version }) };
}

export function request(ctx) {
  const who = caller(ctx);
  if (!who.staff) util.error('Chỉ giáo viên hoặc quản trị viên được xoá bài.', 'Unauthorized');
  const before = ctx.stash.before;
  if (before.status === 'deleted') util.error('Bài này đã bị xoá rồi.', 'Conflict');
  const current = before.version || 0;
  const version = current + 1;
  const now = util.time.nowISO8601();
  const was = snapshot(before);
  checkSize(was.items, was.items);
  const revision = {
    id: util.autoId(),
    __typename: 'WordSetRevision',
    wordSetId: before.id,
    at: now,
    action: 'delete',
    version: version,
    editorName: cleanName(ctx.args.editorName),
    editorSub: who.sub,
    summary: 'Xoá bài (khôi phục được trong lịch sử)',
    before: was,
    after: { title: was.title, items: was.items, status: 'deleted', folderId: was.folderId },
    createdAt: now,
    updatedAt: now,
  };
  if (who.email) revision.editorEmail = who.email;
  ctx.stash.saved = Object.assign({}, before, { status: 'deleted', version: version, updatedAt: now });
  return {
    operation: 'TransactWriteItems',
    transactItems: [
      {
        table: table(ctx, 'WordSet'),
        operation: 'UpdateItem',
        key: util.dynamodb.toMapValues({ id: before.id }),
        update: {
          expression: 'SET #s = :s, #v = :nv, #u = :u',
          expressionNames: { '#s': 'status', '#v': 'version', '#u': 'updatedAt' },
          expressionValues: util.dynamodb.toMapValues({ ':s': 'deleted', ':nv': version, ':u': now }),
        },
        condition: versionCondition(current),
      },
      {
        table: table(ctx, 'WordSetRevision'),
        operation: 'PutItem',
        key: util.dynamodb.toMapValues({ id: revision.id }),
        attributeValues: util.dynamodb.toMapValues(revision),
      },
    ],
  };
}

export function response(ctx) {
  if (ctx.error) {
    const reasons = (ctx.result && ctx.result.cancellationReasons) || [];
    if (reasons.length && reasons[0] && reasons[0].type === 'ConditionalCheckFailed') {
      util.error('Bài vừa được người khác sửa. Tải lại trang rồi xoá lại.', 'Conflict');
    }
    util.error(ctx.error.message, ctx.error.type);
  }
  return ctx.stash.saved;
}
