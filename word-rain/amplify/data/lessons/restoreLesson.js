/**
 * restoreLesson, step 2 (step 1 = loadRevision.js): put the lesson's title
 * and words back as they were after the chosen revision. The restore is a
 * revision of its own (before = the lesson now), so a wrong restore can be
 * undone the same way. Teachers/admins only; conditional on expectedVersion.
 */
import { util } from '@aws-appsync/utils';

/**
 * (audit D1) DynamoDB stores at most 400 KB in one item, and a revision holds
 * the word list twice (before and after). MAX_ITEMS_BYTES must match
 * LESSON_MAX_BYTES in app/utils/lessonDiff.ts.
 */
const MAX_ITEMS_BYTES = 150000;
const MAX_REVISION_BYTES = 360000;

/** Upper bound of a word list's UTF-8 size: JSON length + 2 bytes per non-ASCII character (as itemsBytes in the app). */
function itemsBytes(items) {
  if (!Array.isArray(items)) return 0;
  const json = JSON.stringify(items);
  return json.length + 2 * json.replace(/[\x00-\x7f]/g, '').length;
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
  const target = revision.after || {};
  if (!target.title || !Array.isArray(target.items) || target.items.length === 0) {
    util.error('Bản này không có danh sách từ để khôi phục.', 'BadRequest');
  }
  checkSize(before.items, target.items);
  const now = util.time.nowISO8601();
  const version = current + 1;
  const name = cleanName(ctx.args.editorName);
  const changes = { title: target.title, items: target.items, wordCount: target.items.length, version: version, updatedAt: now };
  const revisionOut = {
    id: util.autoId(),
    __typename: 'WordSetRevision',
    wordSetId: before.id,
    at: now,
    action: 'restore',
    version: version,
    editorName: name,
    editorSub: who.sub,
    summary: 'Khôi phục bản lúc ' + revision.at + (revision.version ? ' (v' + revision.version + ')' : ''),
    before: snapshot(before),
    after: { title: target.title, items: target.items, status: before.status || null, folderId: before.folderId || null },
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
          expression: 'SET #t = :t, #i = :i, #wc = :wc, #v = :nv, #u = :u',
          expressionNames: { '#t': 'title', '#i': 'items', '#wc': 'wordCount', '#v': 'version', '#u': 'updatedAt' },
          expressionValues: util.dynamodb.toMapValues({ ':t': changes.title, ':i': changes.items, ':wc': changes.wordCount, ':nv': version, ':u': now }),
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
