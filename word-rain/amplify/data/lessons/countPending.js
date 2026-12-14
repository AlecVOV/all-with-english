/**
 * (audit 1.6) createLesson step: how many lessons of this account still wait
 * for review. Query on the WordSet index of createdBySub, pending only.
 * Teachers/admins are not limited (createLesson decides).
 */
import { util } from '@aws-appsync/utils';

export function request(ctx) {
  const id = ctx.identity || {};
  const sub = id.sub || (id.claims && id.claims.sub) || '-';
  return {
    operation: 'Query',
    index: 'wordSetsByCreatedBySub',
    query: { expression: '#c = :c', expressionNames: { '#c': 'createdBySub' }, expressionValues: util.dynamodb.toMapValues({ ':c': sub }) },
    filter: { expression: '#s = :p', expressionNames: { '#s': 'status' }, expressionValues: util.dynamodb.toMapValues({ ':p': 'pending' }) },
    limit: 200,
  };
}

export function response(ctx) {
  if (ctx.error) util.error(ctx.error.message, ctx.error.type);
  ctx.stash.pendingCount = ((ctx.result && ctx.result.items) || []).length;
  return ctx.result;
}
