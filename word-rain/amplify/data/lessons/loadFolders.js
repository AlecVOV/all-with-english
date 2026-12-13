/**
 * (audit 1.4) A step of createLesson / reviewLesson / setLessonFolder: read
 * the folders involved (the one asked for, and the lesson's current one) to
 * learn who owns them. One BatchGetItem on the Folder table (the lesson data
 * source may read it, see backend.ts). A teacher may file lessons only in
 * and out of their own folders; an admin anywhere.
 */
import { util } from '@aws-appsync/utils';

function table(ctx, model) {
  return model + '-' + ctx.stash.awsAppsyncApiId + '-NONE';
}

export function request(ctx) {
  const ids = [];
  const asked = ctx.args.folderId;
  const current = ctx.stash.before && ctx.stash.before.folderId;
  if (typeof asked === 'string' && asked) ids.push(asked);
  if (typeof current === 'string' && current && ids.indexOf(current) < 0) ids.push(current);
  // BatchGetItem needs at least one key: a key nobody uses
  if (!ids.length) ids.push('-');
  ctx.stash.folderIds = ids;
  const tables = {};
  tables[table(ctx, 'Folder')] = { keys: ids.map((id) => util.dynamodb.toMapValues({ id: id })), consistentRead: true };
  return { operation: 'BatchGetItem', tables: tables };
}

export function response(ctx) {
  if (ctx.error) util.error(ctx.error.message, ctx.error.type);
  const rows = ((ctx.result && ctx.result.data) || {})[table(ctx, 'Folder')] || [];
  const folders = {};
  rows.forEach((f) => {
    if (f && f.id) folders[f.id] = f;
  });
  ctx.stash.folders = folders;
  return ctx.result;
}
