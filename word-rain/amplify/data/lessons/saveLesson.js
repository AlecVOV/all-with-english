/**
 * saveLesson, step 2 (step 1 = loadLesson.js): new title and words for a
 * lesson, plus a revision holding the lesson before and after, in one
 * DynamoDB transaction. Only for signed-in users (the schema's rule), and only
 * if nobody saved since this editor opened the lesson (expectedVersion).
 * An editor's change to a rejected lesson sends it back to "pending"; a
 * pending or approved lesson keeps its status. Teachers/admins keep it too.
 */
import { util } from '@aws-appsync/utils';

const MAX_WORDS = 1000;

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
  return n || 'Ẩn danh';
}

function cleanTitle(title) {
  const t = typeof title === 'string' ? title.trim() : '';
  if (!t) util.error('Bài học cần có tên.', 'BadRequest');
  if (t.length > 200) util.error('Tên bài quá dài (tối đa 200 ký tự).', 'BadRequest');
  return t;
}

function cleanItems(raw) {
  if (!Array.isArray(raw) || raw.length === 0) util.error('Bài học cần ít nhất 1 từ.', 'BadRequest');
  if (raw.length > MAX_WORDS) util.error('Bài học tối đa ' + MAX_WORDS + ' từ.', 'BadRequest');
  const out = [];
  const seen = {};
  for (let i = 0; i < raw.length; i++) {
    const w = raw[i] || {};
    const id = typeof w.id === 'string' ? w.id.trim().slice(0, 64) : '';
    const term = typeof w.term === 'string' ? w.term.trim() : '';
    const meaning = typeof w.meaning === 'string' ? w.meaning.trim() : '';
    if (!id || !term || !meaning) util.error('Từ số ' + (i + 1) + ' thiếu từ hoặc nghĩa.', 'BadRequest');
    if (term.length > 120 || meaning.length > 300) util.error('Từ "' + term.slice(0, 30) + '" quá dài.', 'BadRequest');
    const key = term.toLowerCase();
    if (seen[key]) util.error('Từ "' + term + '" bị trùng trong bài.', 'BadRequest');
    seen[key] = true;
    out.push({ id: id, term: term, meaning: meaning });
  }
  return out;
}

/** "+3 từ, −1 từ, sửa 2 nghĩa" (words matched by id). beforeItems null = a lesson still on Word rows. */
function summarize(beforeTitle, beforeItems, afterTitle, afterItems) {
  const parts = [];
  if (beforeTitle !== afterTitle) parts.push('đổi tên bài');
  if (!Array.isArray(beforeItems)) {
    parts.push('lưu theo cách mới, ' + afterItems.length + ' từ');
    return parts.join(', ');
  }
  const old = {};
  for (let i = 0; i < beforeItems.length; i++) old[beforeItems[i].id] = beforeItems[i];
  const kept = {};
  let added = 0;
  let terms = 0;
  let meanings = 0;
  for (let i = 0; i < afterItems.length; i++) {
    const a = afterItems[i];
    kept[a.id] = true;
    const b = old[a.id];
    if (!b) added++;
    else {
      if (b.term !== a.term) terms++;
      if (b.meaning !== a.meaning) meanings++;
    }
  }
  let removed = 0;
  for (let i = 0; i < beforeItems.length; i++) if (!kept[beforeItems[i].id]) removed++;
  if (added) parts.push('+' + added + ' từ');
  if (removed) parts.push('−' + removed + ' từ');
  if (terms) parts.push('sửa ' + terms + ' từ');
  if (meanings) parts.push('sửa ' + meanings + ' nghĩa');
  return parts.length ? parts.join(', ') : 'không đổi gì';
}

function snapshot(ws) {
  return {
    title: ws.title,
    items: Array.isArray(ws.items) ? ws.items : null,
    status: ws.status || null,
    folderId: ws.folderId || null,
  };
}

/** The version condition: unchanged since the editor read it (a lesson never saved since round 8 has none). */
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
  if (!who.sub) util.error('Cần đăng nhập bằng email để sửa bài.', 'Unauthorized');
  const before = ctx.stash.before;
  const current = before.version || 0;
  if (ctx.args.expectedVersion !== current) {
    util.error('Bài vừa được người khác sửa. Tải lại trang để xem bản mới rồi sửa tiếp.', 'Conflict');
  }
  const title = cleanTitle(ctx.args.title);
  const items = cleanItems(ctx.args.items);
  const now = util.time.nowISO8601();
  const version = current + 1;
  let status = before.status || null;
  if (!who.staff && status === 'rejected') status = 'pending';
  const name = cleanName(ctx.args.editorName);

  const after = { title: title, items: items, status: status, folderId: before.folderId || null };
  const changes = { title: title, items: items, wordCount: items.length, version: version, updatedAt: now };
  const names = { '#title': 'title', '#items': 'items', '#wc': 'wordCount', '#v': 'version', '#u': 'updatedAt' };
  const values = { ':title': title, ':items': items, ':wc': items.length, ':nv': version, ':u': now };
  let expression = 'SET #title = :title, #items = :items, #wc = :wc, #v = :nv, #u = :u';
  if (status) {
    changes.status = status;
    names['#s'] = 'status';
    values[':s'] = status;
    expression = expression + ', #s = :s';
  }
  const cond = versionCondition(current);
  const revision = {
    id: util.autoId(),
    __typename: 'WordSetRevision',
    wordSetId: before.id,
    at: now,
    action: 'edit',
    version: version,
    editorName: name,
    editorSub: who.sub,
    summary: summarize(before.title, Array.isArray(before.items) ? before.items : null, title, items),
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
        update: {
          expression: expression,
          expressionNames: names,
          expressionValues: util.dynamodb.toMapValues(values),
        },
        condition: cond,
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
      util.error('Bài vừa được người khác sửa. Tải lại trang để xem bản mới rồi sửa tiếp.', 'Conflict');
    }
    util.error(ctx.error.message, ctx.error.type);
  }
  return ctx.stash.saved;
}
