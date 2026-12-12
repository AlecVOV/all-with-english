/**
 * First step of saveLesson / reviewLesson: read the lesson as it is now
 * (strongly consistent), for the "before" snapshot and the version check.
 */
import { util } from '@aws-appsync/utils';

export function request(ctx) {
  return {
    operation: 'GetItem',
    key: util.dynamodb.toMapValues({ id: ctx.args.id }),
    consistentRead: true,
  };
}

export function response(ctx) {
  if (ctx.error) util.error(ctx.error.message, ctx.error.type);
  if (!ctx.result) util.error('Không tìm thấy bài học.', 'NotFound');
  ctx.stash.before = ctx.result;
  return ctx.result;
}
