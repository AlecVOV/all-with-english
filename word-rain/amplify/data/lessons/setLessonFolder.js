/**
 * setLessonFolder: a teacher/admin files a lesson in a folder, or takes it
 * out (folderId null). Only the folder changes, so no revision is written.
 * Fails if the lesson does not exist (no accidental empty row).
 */
import { util } from '@aws-appsync/utils';

function caller(ctx) {
  const id = ctx.identity || {};
  const claims = id.claims || {};
  const groups = id.groups || claims['cognito:groups'] || [];
  return { sub: id.sub || claims.sub || null, admin: groups.indexOf('admins') >= 0 };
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

export function request(ctx) {
  const who = caller(ctx);
  const now = util.time.nowISO8601();
  const folderId = ctx.args.folderId || null;
  checkFolder(ctx, who, folderId);
  checkFolder(ctx, who, ctx.stash.before && ctx.stash.before.folderId);
  const update = folderId
    ? {
        expression: 'SET #f = :f, #u = :u',
        expressionNames: { '#f': 'folderId', '#u': 'updatedAt' },
        expressionValues: util.dynamodb.toMapValues({ ':f': folderId, ':u': now }),
      }
    : {
        expression: 'SET #u = :u REMOVE #f',
        expressionNames: { '#f': 'folderId', '#u': 'updatedAt' },
        expressionValues: util.dynamodb.toMapValues({ ':u': now }),
      };
  return {
    operation: 'UpdateItem',
    key: util.dynamodb.toMapValues({ id: ctx.args.id }),
    update: update,
    condition: { expression: 'attribute_exists(#id)', expressionNames: { '#id': 'id' } },
  };
}

export function response(ctx) {
  if (ctx.error) {
    if (ctx.error.type === 'DynamoDB:ConditionalCheckFailedException') util.error('Không tìm thấy bài học.', 'NotFound');
    util.error(ctx.error.message, ctx.error.type);
  }
  return ctx.result;
}
