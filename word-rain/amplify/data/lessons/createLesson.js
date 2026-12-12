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

const MAX_WORDS = 1000;

/** Gen 2 table names: <Model>-<apiId>-NONE (the pipeline puts the API id in the stash). */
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

/** [{ id, term, meaning }], trimmed; no empty field, no term twice. */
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
    const key = term.toLowerCase();
    if (seen[key]) util.error('Từ "' + term + '" bị trùng trong bài.', 'BadRequest');
    seen[key] = true;
    out.push({ id: id, term: term, meaning: meaning });
  }
  return out;
}

export function request(ctx) {
  const who = caller(ctx);
  if (!who.sub) util.error('Cần đăng nhập bằng email để tạo bài.', 'Unauthorized');
  const title = cleanTitle(ctx.args.title);
  const items = cleanItems(ctx.args.items);
  const now = util.time.nowISO8601();
  const status = who.staff ? 'approved' : 'pending';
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
  if (who.staff && ctx.args.folderId) lesson.folderId = ctx.args.folderId;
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
    transactItems: [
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
    ],
  };
}

export function response(ctx) {
  if (ctx.error) {
    const reasons = (ctx.result && ctx.result.cancellationReasons) || [];
    if (reasons.length && reasons[0] && reasons[0].type === 'ConditionalCheckFailed') {
      util.error('Bài học này đã được lưu rồi.', 'Conflict');
    }
    util.error(ctx.error.message, ctx.error.type);
  }
  return ctx.stash.lesson;
}
