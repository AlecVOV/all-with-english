/**
 * createLesson (see resource.ts, note L): a new lesson and its first revision
 * in one DynamoDB transaction. Signed-in users only (email code). Made by an
 * editor it is "pending";
 * by a teacher/admin it is approved at once. The id comes from the client so
 * a retried request cannot make the lesson twice.
 *
 * APPSYNC_JS: this file is uploaded as it is (no bundling), so the small
 * helpers below are repeated in each lesson resolver; tests check them.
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
/** (audit 1.6) an editor's lessons waiting for review at one time */
const MAX_PENDING = 5;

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


/** Gen 2 table names: <Model>-<apiId>-NONE (the pipeline puts the API id in the stash). */
function table(ctx, model) {
  return model + '-' + ctx.stash.awsAppsyncApiId + '-NONE';
}

function caller(ctx) {
  const id = ctx.identity || {};
  const claims = id.claims || {};
  const groups = id.groups || claims['cognito:groups'] || [];
  const staff = groups.indexOf('teachers') >= 0 || groups.indexOf('admins') >= 0;
  return { sub: id.sub || claims.sub || null, email: claims.email || null, staff: staff, admin: groups.indexOf('admins') >= 0 };
}

/**
 * (audit 1.4) May this caller put a lesson in (or take it out of) this
 * folder? Admins: any. Teachers: only a folder they own; a folder that no
 * longer exists counts as none. Folders come from loadFolders.js (stash).
 */
function checkFolder(ctx, who, folderId) {
  if (!folderId || who.admin) return;
  const folder = (ctx.stash.folders || {})[folderId];
  if (!folder) return;
  if (folder.owner !== who.sub) util.error('Bạn chỉ xếp bài vào (hoặc ra khỏi) thư mục của chính mình.', 'Unauthorized');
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

/** [{ id, term, meaning, pos }], trimmed; no empty field, no term twice; pos null or ≤ MAX_POS. */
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

export function request(ctx) {
  const who = caller(ctx);
  if (!who.sub) util.error('Cần đăng nhập bằng email để tạo bài.', 'Unauthorized');
  const title = cleanTitle(ctx.args.title);
  const items = cleanItems(ctx.args.items);
  checkSize(null, items);
  const now = util.time.nowISO8601();
  const status = who.staff ? 'approved' : 'pending';
  if (!who.staff && (ctx.stash.pendingCount || 0) >= MAX_PENDING) {
    util.error('Bạn đã có ' + MAX_PENDING + ' bài đang chờ duyệt. Chờ giáo viên duyệt bớt rồi tạo bài mới nhé.', 'LimitExceeded');
  }
  const name = cleanName(ctx.args.creatorName);
  const lesson = {
    id: ctx.args.id,
    __typename: 'WordSet',
    title: title,
    items: items,
    wordCount: items.length,
    version: 1,
    status: status,
    createdByName: name,
    createdAt: now,
    updatedAt: now,
  };
  if (who.sub) lesson.createdBySub = who.sub;
  // only a teacher/admin may file the new lesson in a folder
  if (who.staff && ctx.args.folderId) {
    checkFolder(ctx, who, ctx.args.folderId);
    lesson.folderId = ctx.args.folderId;
  }
  if (status === 'approved') {
    lesson.reviewedByName = name;
    lesson.reviewedAt = now;
  }
  const revision = {
    id: util.autoId(),
    __typename: 'WordSetRevision',
    wordSetId: lesson.id,
    at: now,
    action: 'create',
    version: 1,
    editorName: name,
    summary: 'Tạo bài ' + items.length + ' từ',
    after: { title: title, items: items, status: status, folderId: lesson.folderId || null },
    createdAt: now,
    updatedAt: now,
  };
  if (who.sub) revision.editorSub = who.sub;
  if (who.email) revision.editorEmail = who.email;
  ctx.stash.lesson = lesson;
  return {
    operation: 'TransactWriteItems',
    transactItems: txList([
      {
        table: table(ctx, 'WordSet'),
        operation: 'PutItem',
        key: util.dynamodb.toMapValues({ id: lesson.id }),
        attributeValues: util.dynamodb.toMapValues(lesson),
        condition: { expression: 'attribute_not_exists(#id)', expressionNames: { '#id': 'id' } },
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
      util.error('Bài học này đã được lưu rồi.', 'Conflict');
    }
    if (reasons[2] && reasons[2].type === 'ConditionalCheckFailed') {
      util.error('Bạn đã lưu quá nhiều lần trong một giờ. Thử lại sau nhé.', 'LimitExceeded');
    }
    util.error(ctx.error.message, ctx.error.type);
  }
  return ctx.stash.lesson;
}
