/**
 * modelGuard (audit 1.2, 1.4, 1.5): the first step of Amplify's own model
 * resolvers for the game tables (wired in amplify/backend.ts). AppSync runs
 * it on the server before Amplify's auth and write steps, so a script
 * calling the API directly gets the same limits as the app.
 *
 * Amplify does not let guests (identity pool) call custom resolvers, so the
 * checks live here instead of in custom mutations. "Players" = callers
 * through the identity pool (guests, and signed-in students playing);
 * teachers/admins (user pool) and backend IAM roles are not limited here,
 * except that every new room must expire within a day.
 *
 * - no mass listing: players may not list classes, rooms, players, results
 *   or assignments; they look one up by code / battle / class (an index);
 * - subscriptions: only to one room (filter by id / battleId), never to
 *   every new room;
 * - writes: sizes and value ranges of every field a player may write;
 *   expiresAt about 6 hours ahead (rooms) or 90 days (results), with room
 *   for a device clock that is off (numbers below).
 *
 * Two answers the app acts on (app/utils/apiGuard.ts), by errorType:
 * - ClockSkew: a time (expiresAt, deadline) outside the window below. The
 *   app's clock is wrong: errorInfo.serverNow (epoch ms) lets it correct
 *   itself and send once more; the message is shown if it still fails.
 * - AppOutdated: a call only an older app makes (expiresAt missing, a
 *   list of every room or class): "there is a new version, reload".
 * Data-dependent checks (an answer only moves forward, a result's teacher is
 * the class owner) are the next step: playerGuard.js, resultGuard.js.
 *
 * Round 10, the progress saved on an account (UserProfile, user pool callers):
 * one row per account (id = the caller's sub, so never one of the
 * "quota#<sub>#<hour>" rows the lesson resolvers keep in the same table),
 * only id/profile/owner, and the profile JSON at most PROFILE_MAX_BYTES of
 * UTF-8 (the app's progressBytes counts a little more, so it trims first).
 */
import { util } from '@aws-appsync/utils';

const DAY = 86400;
const HOUR = 3600;
const RESULT_DAYS = 90;
/*
 * How far a device's clock may be off before the server refuses its times.
 * The app reads the server's time from rows and errors (app/utils/serverClock.ts),
 * so these only matter for a first write from a device whose clock is wrong:
 * - rooms: the app sends now + 6 h; accepted: now + 30 min … now + 30 h
 *   (clock up to 5 h 30 behind or 24 h ahead). Never less than 30 min: a room
 *   that expires at once is useless; never more than 30 h: rooms are for one lesson.
 * - results: the app sends now + 90 days; accepted: ± 3 days.
 * - word-chain turn deadline: the app sends now + 5…60 s; accepted: now ± 10 min.
 */
const ROOM_MIN = 30 * 60;
const ROOM_MAX = 30 * HOUR;
const RESULT_SLACK = 3 * DAY;
const DEADLINE_SLACK_MS = 10 * 60 * 1000;
/* the same texts as app/utils/apiGuard.ts (tests/guards.test.ts checks) */
const CLOCK_SKEW = 'Giờ trên máy bạn đang lệch, hãy bật giờ tự động.';
const APP_OUTDATED = 'Có bản cập nhật, bấm để tải lại.';
/** a room code: 6 of these characters (APPSYNC_JS has no regex literals) */
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function isCode(v) {
  return typeof v === 'string' && v.length === 6 && v.split('').every((c) => CODE_CHARS.indexOf(c) >= 0);
}
const HEARTS = 3;
const MAX_CHAIN_ENTRIES = 300;
const MAX_CHAIN_CHARS = 40000;
const MAX_WORD = 80;
const MAX_SCORE = 100000;
/* must match PROGRESS_MAX_BYTES in app/utils/progressSync.ts */
const PROFILE_MAX_BYTES = 100000;
const PROFILE_TOO_BIG = 'Dữ liệu đồng bộ quá lớn (tối đa 100 KB).';

/** a caller through the identity pool: a guest, or a signed-in student's game calls */
function isPlayer(ctx) {
  return !!(ctx.identity && ctx.identity.cognitoIdentityPoolId);
}

function bad(what) {
  util.error(what + ' không hợp lệ.', 'BadRequest');
}

function str(v, max, what, optional) {
  if ((v === null || v === undefined) && optional) return;
  if (typeof v !== 'string' || !v.trim() || v.length > max) bad(what);
}

function int(v, lo, hi, what, optional) {
  if ((v === null || v === undefined) && optional) return;
  if (typeof v !== 'number' || Math.floor(v) !== v || v < lo || v > hi) bad(what);
}

function only(input, allowed) {
  Object.keys(input).forEach((k) => {
    if (allowed.indexOf(k) < 0) util.error('Không được ghi trường ' + k + '.', 'Unauthorized');
  });
}

/** the device's clock is off: say so, and give the server's time so the app can correct itself */
function clockSkew() {
  util.error(CLOCK_SKEW, 'ClockSkew', null, { serverNow: util.time.nowEpochMilliSeconds() });
}

/** a call only an app older than these checks makes */
function outdated() {
  util.error(APP_OUTDATED, 'AppOutdated');
}

function expires(v, lo, hi) {
  if (v === null || v === undefined) outdated();
  if (typeof v !== 'number' || Math.floor(v) !== v) bad('Hạn lưu (expiresAt)');
  if (v < lo || v > hi) clockSkew();
}

const roomExpires = (v, now) => expires(v, now + ROOM_MIN, now + ROOM_MAX);

function chainOf(v) {
  const chain = typeof v === 'string' ? JSON.parse(v) : v;
  if (!Array.isArray(chain) || chain.length > MAX_CHAIN_ENTRIES) bad('Chuỗi từ');
  chain.forEach((e) => {
    if (!e || typeof e !== 'object') bad('Chuỗi từ');
    str(e.word, MAX_WORD, 'Từ trong chuỗi');
    if (e.by !== 'A' && e.by !== 'B') bad('Người nối');
    int(e.points, 0, 1000, 'Điểm của từ');
  });
  if (JSON.stringify(chain).length > MAX_CHAIN_CHARS) bad('Chuỗi từ (quá dài)');
  return chain;
}

function deadline(v) {
  if (v === null || v === undefined) return;
  const at = typeof v === 'string' ? util.time.parseISO8601ToEpochMilliSeconds(v) : 0;
  if (!at) bad('Hạn lượt');
  const now = util.time.nowEpochMilliSeconds();
  if (at < now - DEADLINE_SLACK_MS || at > now + DEADLINE_SLACK_MS) clockSkew();
}

/** filter: { <key>: { eq: "<id>" } } on a model subscription */
function needsFilter(ctx, key) {
  const f = ctx.args && ctx.args.filter;
  const v = f && f[key] && f[key].eq;
  if (typeof v !== 'string' || !v) util.unauthorized();
}

const NO_LIST = ['listClassrooms', 'listBattles', 'listChainMatches', 'listBattlePlayers', 'listGameResults', 'listAssignments'];
/*
 * Players do not follow other players' rows either (audit 2, battle cost):
 * every answer used to be pushed to every phone in the room. Phones read
 * the list once per question at the reveal (playersByBattle); only the host
 * (a teacher, user pool) subscribes to the players.
 */
const NO_SUBSCRIBE = ['onCreateBattle', 'onDeleteBattle', 'onCreateChainMatch', 'onDeleteChainMatch', 'onCreateBattlePlayer', 'onUpdateBattlePlayer', 'onDeleteBattlePlayer'];

function checkPlayer(ctx, field) {
  const now = util.time.nowEpochSeconds();
  const input = (ctx.args && ctx.args.input) || {};
  // the app looks rooms and classes up by code; only an older app lists them all
  if (NO_LIST.indexOf(field) >= 0) outdated();
  if (NO_SUBSCRIBE.indexOf(field) >= 0) util.unauthorized();
  if (field === 'battlesByCode' || field === 'chainMatchesByCode' || field === 'classroomsByCode' || field === 'assignmentsByClass') {
    int(ctx.args.limit, 1, 100, 'Số dòng', true);
    return;
  }
  if (field === 'onUpdateBattle' || field === 'onUpdateChainMatch') return needsFilter(ctx, 'id');
  if (field === 'createBattlePlayer') {
    only(input, ['id', 'battleId', 'name', 'score', 'hits', 'answeredIndex', 'expiresAt']);
    str(input.battleId, 64, 'Mã trận');
    str(input.name, 40, 'Tên');
    if (input.score !== 0 || input.hits !== 0 || input.answeredIndex !== -1) bad('Điểm ban đầu');
    return roomExpires(input.expiresAt, now);
  }
  if (field === 'updateBattlePlayer') {
    only(input, ['id', 'score', 'hits', 'answeredIndex', 'lastCorrect', 'lastPoints']);
    int(input.score, 0, MAX_SCORE, 'Điểm');
    int(input.hits, 0, 500, 'Số câu đúng');
    int(input.answeredIndex, 0, 499, 'Câu hỏi');
    int(input.lastPoints, 0, 200, 'Điểm câu vừa rồi', true);
    return;
  }
  if (field === 'createChainMatch') {
    only(input, ['id', 'code', 'nameA', 'status', 'chain', 'turn', 'turnNo', 'heartsA', 'heartsB', 'scoreA', 'scoreB', 'seconds', 'wordSetId', 'expiresAt']);
    if (!isCode(input.code)) bad('Mã phòng');
    str(input.nameA, 40, 'Tên');
    str(input.wordSetId, 64, 'Mã bài', true);
    if (input.status !== 'waiting' || input.turn !== 'A' || input.turnNo !== 0) bad('Trạng thái phòng');
    if (chainOf(input.chain).length !== 0) bad('Chuỗi từ ban đầu');
    if (input.heartsA !== HEARTS || input.heartsB !== HEARTS || input.scoreA !== 0 || input.scoreB !== 0) bad('Điểm ban đầu');
    int(input.seconds, 5, 60, 'Thời gian mỗi lượt');
    return roomExpires(input.expiresAt, now);
  }
  if (field === 'updateChainMatch') {
    only(input, ['id', 'nameB', 'status', 'deadline', 'chain', 'turn', 'turnNo', 'heartsA', 'heartsB', 'scoreA', 'scoreB', 'winner']);
    str(input.nameB, 40, 'Tên', true);
    if (input.status !== undefined && input.status !== 'playing' && input.status !== 'ended') bad('Trạng thái phòng');
    if (input.chain !== undefined) chainOf(input.chain);
    if (input.turn !== undefined && input.turn !== 'A' && input.turn !== 'B') bad('Lượt');
    if (input.winner !== undefined && input.winner !== 'A' && input.winner !== 'B') bad('Người thắng');
    int(input.turnNo, 0, 100000, 'Lượt', true);
    int(input.heartsA, 0, HEARTS, 'Tim', true);
    int(input.heartsB, 0, HEARTS, 'Tim', true);
    int(input.scoreA, 0, MAX_SCORE, 'Điểm', true);
    int(input.scoreB, 0, MAX_SCORE, 'Điểm', true);
    return deadline(input.deadline);
  }
  if (field === 'createGameResult') {
    only(input, ['id', 'wordSetId', 'classId', 'teacher', 'studentName', 'rule', 'style', 'speed', 'points', 'cleared', 'misses', 'seconds', 'completed', 'missedWordIds', 'expiresAt']);
    str(input.wordSetId, 64, 'Mã bài');
    str(input.classId, 64, 'Mã lớp', true);
    str(input.teacher, 64, 'Giáo viên', true);
    str(input.studentName, 40, 'Tên');
    str(input.rule, 20, 'Luật chơi');
    str(input.style, 20, 'Kiểu chơi');
    str(input.speed, 20, 'Tốc độ');
    int(input.points, -100000, MAX_SCORE, 'Điểm');
    int(input.cleared, 0, 5000, 'Số từ');
    int(input.misses, 0, 20000, 'Số lần trượt');
    int(input.seconds, 0, DAY, 'Thời gian');
    const missed = input.missedWordIds;
    if (missed !== null && missed !== undefined) {
      if (!Array.isArray(missed) || missed.length > 200) bad('Danh sách từ trượt');
      missed.forEach((m) => str(m, 64, 'Từ trượt'));
    }
    return expires(input.expiresAt, now + RESULT_DAYS * DAY - RESULT_SLACK, now + RESULT_DAYS * DAY + RESULT_SLACK);
  }
}

function isAdmin(ctx) {
  const id = ctx.identity || {};
  const claims = id.claims || {};
  const groups = id.groups || claims['cognito:groups'] || [];
  return groups.indexOf('admins') >= 0;
}

/**
 * The profile's UTF-8 size (AppSync hands AWSJSON over parsed; a string is
 * measured as it is). URL-encoding writes each byte outside a few ASCII
 * characters as %XX: the length minus 2 per % is the byte count. (Comparing
 * characters with '\u007f' after split('') undercounts in APPSYNC_JS: the
 * round 10 sandbox let ~108 KB through; charCodeAt and regex literals are
 * not allowed.)
 */
function profileBytes(p) {
  const json = typeof p === 'string' ? p : JSON.stringify(p);
  const encoded = util.urlEncode(json);
  return encoded.length - 2 * (encoded.split('%').length - 1);
}

/** (round 10) the account's own progress row: its id is the caller's sub, a bounded profile */
function checkUserProfile(ctx, field) {
  const input = (ctx.args && ctx.args.input) || {};
  const sub = ctx.identity && ctx.identity.sub;
  if (!sub || (ctx.identity && ctx.identity.cognitoIdentityPoolId)) util.unauthorized();
  only(input, ['id', 'profile', 'owner']);
  if (input.id !== sub) util.unauthorized();
  if (field === 'createUserProfile' || input.profile !== undefined) {
    if (input.profile === null || input.profile === undefined) bad('Profile');
    if (profileBytes(input.profile) > PROFILE_MAX_BYTES) util.error(PROFILE_TOO_BIG, 'BadRequest');
  }
}

/** (audit 1.4) every player row / every room: admins only (a teacher reads one battle's players by its id) */
const ADMIN_LIST = ['listBattlePlayers', 'listChainMatches'];

export function request(ctx) {
  const field = ctx.info.fieldName;
  // (players: checkPlayer below, which tells an older app to update)
  if (ADMIN_LIST.indexOf(field) >= 0 && !isPlayer(ctx) && !isAdmin(ctx) && !(ctx.identity && !ctx.identity.cognitoIdentityPoolId && !ctx.identity.sub)) util.unauthorized();
  // every new battle room expires within the room window, whoever makes it (teachers make them)
  if (field === 'createBattle') roomExpires(((ctx.args && ctx.args.input) || {}).expiresAt, util.time.nowEpochSeconds());
  if (field === 'createUserProfile' || field === 'updateUserProfile') checkUserProfile(ctx, field);
  if (isPlayer(ctx)) checkPlayer(ctx, field);
  return { payload: null };
}

export function response(ctx) {
  return ctx.result;
}
