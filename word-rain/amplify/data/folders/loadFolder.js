/**
 * setFolderClasses, step 1: read the folder as it is now (strongly
 * consistent). Its class list is what step 3's write is conditional on.
 */
import { util } from '@aws-appsync/utils';

export function request(ctx) {
  return {
    operation: 'GetItem',
    key: util.dynamodb.toMapValues({ id: ctx.args.folderId }),
    consistentRead: true,
  };
}

export function response(ctx) {
  if (ctx.error) util.error(ctx.error.message, ctx.error.type);
  if (!ctx.result) util.error('Không tìm thấy thư mục.', 'NotFound');
  ctx.stash.folder = ctx.result;
  return ctx.result;
}
