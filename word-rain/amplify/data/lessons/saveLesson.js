/**
 * saveLesson, step 2 (step 1 = loadLesson.js): new title and words for a
 * lesson, plus a revision holding the lesson before and after, in one
 * DynamoDB transaction. Only for signed-in users (the schema's rule), and only
 * if nobody saved since this editor opened the lesson (expectedVersion).
 * An editor's change to a rejected lesson sends it back to "pending"; a
 * pending or approved lesson keeps its status. Teachers/admins keep it too.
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

const MAX_WORDS = 1000;
/** (round 11) longest part of speech; POS_MAX in app/utils/wordLine.ts */
const MAX_POS = 30;
/* the same text as APP_OUTDATED_TEXT in app/utils/apiGuard.ts (tests/lessonResolvers.test.ts checks) */
const APP_OUTDATED = 'Có bản cập nhật, bấm để tải lại.';

/**
 * (audit 1.6) Sign-up is open, so an editor (no group) gets limits that a
 * person never reaches: MAX_SAVES_PER_HOUR lesson saves an hour. The count
 * is one row per account and hour in the UserProfile table (owner
 * "__quota__": nobody can read or change it through the API), updated in the
 * same transaction as the save, deleted by TTL two hours later.
 */
const MAX_SAVES_PER_HOUR = 30;

/**
 * The transaction's items, plus the editor's hourly count when there is one.
 * Built by push: AppSync type-checks the code, and concat of items with
 * different shapes is refused there (TS2769, found by evaluate-code).
 */
function txList(items, extra) {
  const all = [];
  items.forEach((i) => all.push(i));
  if (extra) all.push(extra);
  return all;
}

function quotaItem(ctx, who) {
  const now = util.time.nowEpochSeconds();
  return {
    table: 'UserProfile-' + ctx.stash.awsAppsyncApiId + '-NONE',
    operation: 'UpdateItem',
    key: util.dynamodb.toMapValues({ id: 'quota#' + who.sub + '#' + util.time.nowFormatted('yyyyMMddHH', 'UTC') }),
    update: {
      expression: 'SET #o = :o, #p = if_not_exists(#p, :p), #e = :e, #t = :t ADD #n :one',
      expressionNames: { '#o': 'owner', '#p': 'profile', '#e': 'expiresAt', '#t': '__typename', '#n': 'saves' },
      expressionValues: util.dynamodb.toMapValues({ ':o': '__quota__', ':p': '{}', ':e': now + 7200, ':t': 'UserProfile', ':one': 1 }),
    },
    condition: {
      expression: 'attribute_not_exists(#n) OR #n < :max',
      expressionNames: { '#n': 'saves' },
      expressionValues: util.dynamodb.toMapValues({ ':max': MAX_SAVES_PER_HOUR }),
    },
  };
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
  let i = 0;
  for (const raw_w of raw) {
    i = i + 1;
    const w = raw_w || {};
    const id = typeof w.id === 'string' ? w.id.trim().slice(0, 64) : '';
    const term = typeof w.term === 'string' ? w.term.trim() : '';
    const meaning = typeof w.meaning === 'string' ? w.meaning.trim() : '';
    if (!id || !term || !meaning) util.error('Từ số ' + i + ' thiếu từ hoặc nghĩa.', 'BadRequest');
    if (term.length > 120 || meaning.length > 300) util.error('Từ "' + term.slice(0, 30) + '" quá dài.', 'BadRequest');
    // (round 11) an app from before parts of speech sends no "pos" key: saving would wipe them all
    if (Object.keys(w).indexOf('pos') < 0) util.error(APP_OUTDATED, 'AppOutdated');
    if (w.pos !== null && typeof w.pos !== 'string') util.error('Loại từ của "' + term.slice(0, 30) + '" không hợp lệ.', 'BadRequest');
    const pos = typeof w.pos === 'string' && w.pos.trim() ? w.pos.trim() : null;
    if (pos && pos.length > MAX_POS) util.error('Loại từ của "' + term.slice(0, 30) + '" quá dài (tối đa ' + MAX_POS + ' ký tự).', 'BadRequest');
    const key = term.toLowerCase();
    if (seen[key]) util.error('Từ "' + term + '" bị trùng trong bài.', 'BadRequest');
    seen[key] = true;
    out.push({ id: id, term: term, meaning: meaning, pos: pos });
  }
  return out;
}

/** "+3 từ, −1 từ, sửa 2 nghĩa" (words matched by id). beforeItems null = a lesson still on Word rows. */
/** an item's part of speech; items saved before round 11 have none */
function posOf(w) {
  return typeof w.pos === 'string' && w.pos ? w.pos : null;
}

function summarize(beforeTitle, beforeItems, afterTitle, afterItems) {
  const parts = [];
  if (beforeTitle !== afterTitle) parts.push('đổi tên bài');
  if (!Array.isArray(beforeItems)) {
    parts.push('lưu theo cách mới, ' + afterItems.length + ' từ');
    return parts.join(', ');
  }
  const old = {};
  // a loop body without braces: APPSYNC_JS writes each statement's value in front of the request
  // ("Unable to parse the JSON document", found by the audit sandbox)
  for (const b of beforeItems) {
    old[b.id] = b;
  }
  const kept = {};
  let added = 0;
  let terms = 0;
  let meanings = 0;
  let kinds = 0;
  for (const a of afterItems) {
    kept[a.id] = true;
    const b = old[a.id];
    if (!b) added = added + 1;
    else {
      if (b.term !== a.term) terms = terms + 1;
      if (b.meaning !== a.meaning) meanings = meanings + 1;
      if (posOf(b) !== posOf(a)) kinds = kinds + 1;
    }
  }
  let removed = 0;
  for (const b of beforeItems) {
    if (!kept[b.id]) removed = removed + 1;
  }
  if (added) parts.push('+' + added + ' từ');
  if (removed) parts.push('−' + removed + ' từ');
  if (terms) parts.push('sửa ' + terms + ' từ');
  if (meanings) parts.push('sửa ' + meanings + ' nghĩa');
  if (kinds) parts.push('sửa ' + kinds + ' loại từ');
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

/**
 * (audit 1.7) Who changes a lesson at once: teachers/admins always; an editor
 * only their own lesson while it is pending or rejected. Anyone else's change
 * (above all to an approved lesson students already use) becomes a
 * suggestion: the lesson stays as it is until a teacher applies it.
 */
function directEdit(who, before) {
  if (who.staff) return true;
  const status = before.status || 'approved';
  return before.createdBySub === who.sub && (status === 'pending' || status === 'rejected');
}

/**
 * The suggestion: a "suggest" revision (lesson now → proposed), and the
 * lesson only remembers which revision is waiting (suggestionId). The words
 * students see do not change; the version does not move.
 */
function suggestion(ctx, who, before, current, title, items, now) {
  const name = cleanName(ctx.args.editorName);
  const revision = {
    id: util.autoId(),
    __typename: 'WordSetRevision',
    wordSetId: before.id,
    at: now,
    action: 'suggest',
    version: current,
    editorName: name,
    editorSub: who.sub,
    summary: 'Đề xuất: ' + summarize(before.title, Array.isArray(before.items) ? before.items : null, title, items),
    before: snapshot(before),
    after: { title: title, items: items, status: before.status || null, folderId: before.folderId || null },
    createdAt: now,
    updatedAt: now,
  };
  if (who.email) revision.editorEmail = who.email;
  const marks = { suggestionId: revision.id, suggestedByName: name, suggestedAt: now };
  ctx.stash.saved = Object.assign({}, before, marks);
  return {
    operation: 'TransactWriteItems',
    transactItems: [
      {
        table: table(ctx, 'WordSet'),
        operation: 'UpdateItem',
        key: util.dynamodb.toMapValues({ id: before.id }),
        update: {
          expression: 'SET #sid = :sid, #sby = :sby, #sat = :sat',
          expressionNames: { '#sid': 'suggestionId', '#sby': 'suggestedByName', '#sat': 'suggestedAt' },
          expressionValues: util.dynamodb.toMapValues({ ':sid': revision.id, ':sby': name, ':sat': now }),
        },
        condition: versionCondition(current),
      },
      {
        table: table(ctx, 'WordSetRevision'),
        operation: 'PutItem',
        key: util.dynamodb.toMapValues({ id: revision.id }),
        attributeValues: util.dynamodb.toMapValues(revision),
      },
      quotaItem(ctx, who),
    ],
  };
}

export function request(ctx) {
  const who = caller(ctx);
  if (!who.sub) util.error('Cần đăng nhập bằng email để sửa bài.', 'Unauthorized');
  const before = ctx.stash.before;
  if (before.status === 'deleted') util.error('Bài này đã bị xoá. Khôi phục bài trong lịch sử trước khi sửa.', 'Conflict');
  const current = before.version || 0;
  if (ctx.args.expectedVersion !== current) {
    util.error('Bài vừa được người khác sửa. Tải lại trang để xem bản mới rồi sửa tiếp.', 'Conflict');
  }
  const title = cleanTitle(ctx.args.title);
  const items = cleanItems(ctx.args.items);
  checkSize(before.items, items);
  const now = util.time.nowISO8601();
  if (!directEdit(who, before)) return suggestion(ctx, who, before, current, title, items, now);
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
    transactItems: txList([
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
    ], who.staff ? null : quotaItem(ctx, who)),
  };
}

export function response(ctx) {
  if (ctx.error) {
    const reasons = (ctx.result && ctx.result.cancellationReasons) || [];
    if (reasons.length && reasons[0] && reasons[0].type === 'ConditionalCheckFailed') {
      util.error('Bài vừa được người khác sửa. Tải lại trang để xem bản mới rồi sửa tiếp.', 'Conflict');
    }
    if (reasons[2] && reasons[2].type === 'ConditionalCheckFailed') {
      util.error('Bạn đã lưu quá nhiều lần trong một giờ. Thử lại sau nhé.', 'LimitExceeded');
    }
    util.error(ctx.error.message, ctx.error.type);
  }
  return ctx.stash.saved;
}
