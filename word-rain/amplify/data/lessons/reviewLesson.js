/**
 * reviewLesson, step 2 (step 1 = loadLesson.js): a teacher/admin approves a
 * lesson (optionally filing it in a folder) or rejects it with a reason.
 * Lesson and revision in one transaction, conditional on the version read
 * in step 1, so a review never lands on a lesson changed meanwhile.
 */
import { util } from '@aws-appsync/utils';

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
  if (!who.staff) util.error('Chỉ giáo viên hoặc quản trị viên được duyệt bài.', 'Unauthorized');
  const decision = ctx.args.decision;
  if (decision !== 'approve' && decision !== 'reject') util.error('Quyết định không hợp lệ.', 'BadRequest');
  const reason = typeof ctx.args.reason === 'string' ? ctx.args.reason.trim().slice(0, 300) : '';
  if (decision === 'reject' && !reason) util.error('Từ chối cần ghi lý do.', 'BadRequest');

  const before = ctx.stash.before;
  const current = before.version || 0;
  const version = current + 1;
  const now = util.time.nowISO8601();
  const name = cleanName(ctx.args.reviewerName);
  const status = decision === 'approve' ? 'approved' : 'rejected';
  const folderId = decision === 'approve' && ctx.args.folderId ? ctx.args.folderId : before.folderId || null;

  const names = { '#s': 'status', '#rb': 'reviewedByName', '#ra': 'reviewedAt', '#v': 'version', '#u': 'updatedAt' };
  const values = { ':s': status, ':rb': name, ':ra': now, ':nv': version, ':u': now };
  let expression = 'SET #s = :s, #rb = :rb, #ra = :ra, #v = :nv, #u = :u';
  const changes = { status: status, reviewedByName: name, reviewedAt: now, version: version, updatedAt: now };
  if (decision === 'reject') {
    names['#rr'] = 'rejectReason';
    values[':rr'] = reason;
    expression = expression + ', #rr = :rr';
    changes.rejectReason = reason;
  } else {
    names['#rr'] = 'rejectReason';
    expression = expression + ' REMOVE #rr';
    changes.rejectReason = null;
  }
  if (decision === 'approve' && ctx.args.folderId) {
    names['#f'] = 'folderId';
    values[':f'] = folderId;
    // SET must come before REMOVE in an update expression
    expression = expression.replace(' REMOVE', ', #f = :f REMOVE');
    changes.folderId = folderId;
  }

  const after = { title: before.title, items: Array.isArray(before.items) ? before.items : null, status: status, folderId: folderId };
  const revision = {
    id: util.autoId(),
    __typename: 'WordSetRevision',
    wordSetId: before.id,
    at: now,
    action: decision,
    version: version,
    editorName: name,
    editorSub: who.sub,
    summary: decision === 'approve' ? 'Duyệt bài' : 'Từ chối: ' + reason,
    before: snapshot(before),
    after: after,
    createdAt: now,
    updatedAt: now,
  };
  if (who.email) revision.editorEmail = who.email;
  ctx.stash.saved = Object.assign({}, before, changes);
  return {
    operation: 'TransactWriteItems',
    transactItems: [
      {
        table: table(ctx, 'WordSet'),
        operation: 'UpdateItem',
        key: util.dynamodb.toMapValues({ id: before.id }),
        update: { expression: expression, expressionNames: names, expressionValues: util.dynamodb.toMapValues(values) },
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
      util.error('Bài vừa được sửa trong lúc duyệt. Tải lại rồi duyệt lại.', 'Conflict');
    }
    util.error(ctx.error.message, ctx.error.type);
  }
  return ctx.stash.saved;
}
