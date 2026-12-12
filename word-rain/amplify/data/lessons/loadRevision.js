/**
 * First step of restoreLesson: read the lesson and the revision to restore,
 * in one BatchGetItem over both tables (strongly consistent).
 */
import { util } from '@aws-appsync/utils';

function table(ctx, model) {
  return model + '-' + ctx.stash.awsAppsyncApiId + '-NONE';
}

export function request(ctx) {
  const tables = {};
  tables[table(ctx, 'WordSet')] = { keys: [util.dynamodb.toMapValues({ id: ctx.args.id })], consistentRead: true };
  tables[table(ctx, 'WordSetRevision')] = { keys: [util.dynamodb.toMapValues({ id: ctx.args.revisionId })], consistentRead: true };
  return { operation: 'BatchGetItem', tables: tables };
}

export function response(ctx) {
  if (ctx.error) util.error(ctx.error.message, ctx.error.type);
  const data = (ctx.result && ctx.result.data) || {};
  const lessons = data[table(ctx, 'WordSet')] || [];
  const revisions = data[table(ctx, 'WordSetRevision')] || [];
  const lesson = lessons[0];
  const revision = revisions[0];
  if (!lesson) util.error('Không tìm thấy bài học.', 'NotFound');
  if (!revision || revision.wordSetId !== lesson.id) util.error('Không tìm thấy bản lưu này của bài.', 'NotFound');
  ctx.stash.before = lesson;
  ctx.stash.revision = revision;
  return lesson;
}
