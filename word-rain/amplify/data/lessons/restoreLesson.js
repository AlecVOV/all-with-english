/**
 * restoreLesson, step 2 (step 1 = loadRevision.js): put the lesson's title
 * and words back as they were after the chosen revision. The restore is a
 * revision of its own (before = the lesson now), so a wrong restore can be
 * undone the same way. Teachers/admins only; conditional on expectedVersion.
 * A deleted lesson (deleteLesson) comes back the same way, with the status
 * it had before; restoring the delete revision itself means "undelete".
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
  if (!who.staff) util.error('Chỉ giáo viên hoặc quản trị viên được khôi phục bài.', 'Unauthorized');
  const before = ctx.stash.before;
  const revision = ctx.stash.revision;
  const current = before.version || 0;
  if (ctx.args.expectedVersion !== current) {
    util.error('Bài vừa được người khác sửa. Tải lại trang rồi khôi phục lại.', 'Conflict');
  }
  // (audit D2) a delete revision is undone by going back to how the lesson was just before it
  const fromDelete = revision.action === 'delete';
  const target = (fromDelete ? revision.before : revision.after) || {};
  const withItems = Array.isArray(target.items) && target.items.length > 0;
  // a lesson still on Word rows (before round 8) has no list in its revisions: undeleting it keeps its words as they are
  if (!target.title || (!withItems && !fromDelete)) {
    util.error('Bản này không có danh sách từ để khôi phục.', 'BadRequest');
  }
  if (withItems) checkSize(before.items, target.items);
  const now = util.time.nowISO8601();
  const version = current + 1;
  const name = cleanName(ctx.args.editorName);
  // a deleted lesson comes back with the status it had then (none = approved); otherwise the status is kept
  const wasDeleted = before.status === 'deleted';
  let status = before.status || null;
  if (wasDeleted) status = target.status && target.status !== 'deleted' ? target.status : null;
  const changes = { title: target.title, version: version, updatedAt: now, status: status };
  const names = { '#t': 'title', '#v': 'version', '#u': 'updatedAt', '#s': 'status' };
  const values = { ':t': target.title, ':nv': version, ':u': now };
  let set = 'SET #t = :t, #v = :nv, #u = :u';
  if (withItems) {
    changes.items = target.items;
    changes.wordCount = target.items.length;
    names['#i'] = 'items';
    names['#wc'] = 'wordCount';
    values[':i'] = target.items;
    values[':wc'] = target.items.length;
    set = set + ', #i = :i, #wc = :wc';
  }
  let expression = set + ' REMOVE #s';
  if (status) {
    values[':s'] = status;
    expression = set + ', #s = :s';
  }
  const revisionOut = {
    id: util.autoId(),
    __typename: 'WordSetRevision',
    wordSetId: before.id,
    at: now,
    action: 'restore',
    version: version,
    editorName: name,
    editorSub: who.sub,
    summary: (wasDeleted ? 'Khôi phục bài đã xoá, bản lúc ' : 'Khôi phục bản lúc ') + revision.at + (revision.version ? ' (v' + revision.version + ')' : ''),
    before: snapshot(before),
    after: { title: target.title, items: withItems ? target.items : snapshot(before).items, status: status, folderId: before.folderId || null },
    createdAt: now,
    updatedAt: now,
  };
  if (who.email) revisionOut.editorEmail = who.email;
  ctx.stash.saved = Object.assign({}, before, changes);
  return {
    operation: 'TransactWriteItems',
    transactItems: [
      {
        table: table(ctx, 'WordSet'),
        operation: 'UpdateItem',
        key: util.dynamodb.toMapValues({ id: before.id }),
        update: {
          expression: expression,
          expressionNames: names,
          expressionValues: util.dynamodb.toMapValues(values),
        },
        condition: versionCondition(current),
      },
      {
        table: table(ctx, 'WordSetRevision'),
        operation: 'PutItem',
        key: util.dynamodb.toMapValues({ id: revisionOut.id }),
        attributeValues: util.dynamodb.toMapValues(revisionOut),
      },
    ],
  };
}

export function response(ctx) {
  if (ctx.error) {
    const reasons = (ctx.result && ctx.result.cancellationReasons) || [];
    if (reasons.length && reasons[0] && reasons[0].type === 'ConditionalCheckFailed') {
      util.error('Bài vừa được người khác sửa. Tải lại trang rồi khôi phục lại.', 'Conflict');
    }
    util.error(ctx.error.message, ctx.error.type);
  }
  return ctx.stash.saved;
}
