/**
 * setLessonFolder: a teacher/admin files a lesson in a folder, or takes it
 * out (folderId null). Only the folder changes, so no revision is written.
 * Fails if the lesson does not exist (no accidental empty row).
 */
import { util } from '@aws-appsync/utils';

export function request(ctx) {
  const now = util.time.nowISO8601();
  const folderId = ctx.args.folderId || null;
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
