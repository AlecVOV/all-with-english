/**
 * reviewSuggestion, step 2 (step 1 = loadRevision.js), audit 1.7: a
 * teacher/admin applies or drops an editor's suggestion.
 * - apply: the lesson takes the suggested title and words (version + 1), an
 *   "edit" revision records it (who suggested, who applied), the suggestion
 *   mark is removed. Conditional on the version the teacher saw and on the
 *   suggestion still being the one waiting.
 * - discard: the mark is removed; a "discard" revision keeps the trace.
 * The suggestion itself stays in the history either way.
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
  if (!who.staff) util.error('Chỉ giáo viên hoặc quản trị viên được duyệt đề xuất.', 'Unauthorized');
  const before = ctx.stash.before;
  const revision = ctx.stash.revision;
  const decision = ctx.args.decision;
  if (decision !== 'apply' && decision !== 'discard') util.error('Quyết định không hợp lệ.', 'BadRequest');
  if (revision.action !== 'suggest' || before.suggestionId !== revision.id) util.error('Đề xuất này đã được xử lý rồi.', 'Conflict');
  if (before.status === 'deleted') util.error('Bài này đã bị xoá.', 'Conflict');
  const current = before.version || 0;
  if (ctx.args.expectedVersion !== current) util.error('Bài vừa được sửa. Tải lại trang rồi duyệt lại.', 'Conflict');
  const now = util.time.nowISO8601();
  const name = cleanName(ctx.args.reviewerName);
  const by = revision.editorName || 'Ẩn danh';
  const target = revision.after || {};
  const apply = decision === 'apply';
  if (apply && (!target.title || !Array.isArray(target.items) || !target.items.length)) util.error('Đề xuất không có danh sách từ.', 'BadRequest');
  if (apply) checkSize(before.items, target.items);
  const version = apply ? current + 1 : current;
  const names = { '#sid': 'suggestionId', '#sby': 'suggestedByName', '#sat': 'suggestedAt', '#u': 'updatedAt' };
  const values = { ':u': now };
  let expression = 'SET #u = :u REMOVE #sid, #sby, #sat';
  const changes = { suggestionId: null, suggestedByName: null, suggestedAt: null, updatedAt: now };
  if (apply) {
    names['#t'] = 'title';
    names['#i'] = 'items';
    names['#wc'] = 'wordCount';
    names['#v'] = 'version';
    values[':t'] = target.title;
    values[':i'] = target.items;
    values[':wc'] = target.items.length;
    values[':nv'] = version;
    expression = 'SET #t = :t, #i = :i, #wc = :wc, #v = :nv, #u = :u REMOVE #sid, #sby, #sat';
    changes.title = target.title;
    changes.items = target.items;
    changes.wordCount = target.items.length;
    changes.version = version;
  }
  const cond = versionCondition(current);
  cond.expression = '(' + cond.expression + ') AND #sid2 = :sid';
  cond.expressionNames['#sid2'] = 'suggestionId';
  cond.expressionValues = util.dynamodb.toMapValues(Object.assign({}, current === 0 ? { ':v': 0 } : { ':v': current }, { ':sid': revision.id }));
  const out = {
    id: util.autoId(),
    __typename: 'WordSetRevision',
    wordSetId: before.id,
    at: now,
    action: apply ? 'edit' : 'discard',
    version: version,
    editorName: name,
    editorSub: who.sub,
    summary: apply ? 'Áp dụng đề xuất của ' + by + ' · ' + (revision.summary || '') : 'Bỏ đề xuất của ' + by,
    before: apply ? snapshot(before) : null,
    after: apply ? { title: target.title, items: target.items, status: before.status || null, folderId: before.folderId || null } : null,
    createdAt: now,
    updatedAt: now,
  };
  if (who.email) out.editorEmail = who.email;
  ctx.stash.saved = Object.assign({}, before, changes);
  return {
    operation: 'TransactWriteItems',
    transactItems: [
      {
        table: table(ctx, 'WordSet'),
        operation: 'UpdateItem',
        key: util.dynamodb.toMapValues({ id: before.id }),
        update: { expression: expression, expressionNames: names, expressionValues: util.dynamodb.toMapValues(values) },
        condition: cond,
      },
      {
        table: table(ctx, 'WordSetRevision'),
        operation: 'PutItem',
        key: util.dynamodb.toMapValues({ id: out.id }),
        attributeValues: util.dynamodb.toMapValues(out),
      },
    ],
  };
}

export function response(ctx) {
  if (ctx.error) {
    const reasons = (ctx.result && ctx.result.cancellationReasons) || [];
    if (reasons.length && reasons[0] && reasons[0].type === 'ConditionalCheckFailed') {
      util.error('Bài hoặc đề xuất vừa thay đổi. Tải lại trang rồi duyệt lại.', 'Conflict');
    }
    util.error(ctx.error.message, ctx.error.type);
  }
  return ctx.stash.saved;
}
