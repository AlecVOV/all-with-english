/**
 * resultGuard (audit 1.3, 1.5): second step before Amplify's
 * createGameResult (wired in amplify/backend.ts, after modelGuard). Reads
 * the class (data source on the Classroom table) and lets a player's result
 * through only if its teacher is that class's owner (none without a class):
 * nobody can file fake results under a teacher they choose.
 */
import { util } from '@aws-appsync/utils';

function isPlayer(ctx) {
  return !!(ctx.identity && ctx.identity.cognitoIdentityPoolId);
}

export function request(ctx) {
  const input = (ctx.args && ctx.args.input) || {};
  const classId = typeof input.classId === 'string' && input.classId ? input.classId : '-';
  return { operation: 'GetItem', key: util.dynamodb.toMapValues({ id: classId }) };
}

export function response(ctx) {
  if (ctx.error) util.error(ctx.error.message, ctx.error.type);
  if (!isPlayer(ctx)) return null;
  const input = ctx.args.input;
  const owner = (ctx.result && ctx.result.owner) || null;
  const teacher = input.teacher || null;
  if (teacher !== owner) util.error('Lớp hoặc giáo viên của kết quả không khớp.', 'BadRequest');
  return null;
}
