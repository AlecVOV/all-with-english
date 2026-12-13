/**
 * playerGuard (audit 1.5): second step before Amplify's updateBattlePlayer
 * (wired in amplify/backend.ts, after modelGuard). Reads the player's row
 * and lets a player's update through only if it is one answer forward:
 * answeredIndex grows, score grows by at most one question's points (200),
 * hits by at most 1. The same update sent again (a retry after a lost
 * answer) is let through: it changes nothing.
 */
import { util } from '@aws-appsync/utils';

const MAX_POINTS = 200;

function isPlayer(ctx) {
  return !!(ctx.identity && ctx.identity.cognitoIdentityPoolId);
}

export function request(ctx) {
  const input = (ctx.args && ctx.args.input) || {};
  return { operation: 'GetItem', key: util.dynamodb.toMapValues({ id: input.id || '-' }), consistentRead: true };
}

export function response(ctx) {
  if (ctx.error) util.error(ctx.error.message, ctx.error.type);
  if (!isPlayer(ctx)) return null;
  const input = ctx.args.input;
  const old = ctx.result;
  if (!old) util.error('Không tìm thấy người chơi.', 'NotFound');
  const same = input.answeredIndex === old.answeredIndex && input.score === old.score && input.hits === old.hits;
  if (same) return null;
  const gained = input.score - old.score;
  const hit = input.hits - old.hits;
  if (input.answeredIndex <= old.answeredIndex || gained < 0 || gained > MAX_POINTS || hit < 0 || hit > 1 || (hit === 0 && gained > 0)) {
    util.error('Câu trả lời không hợp lệ.', 'BadRequest');
  }
  return null;
}
