/**
 * The app with made-up data, for scripts that drive it in a real browser
 * (landing-shots.mjs, overflow-check.mjs). mock(ctx) answers every AppSync,
 * Cognito and dictionary call in memory: nothing reaches AWS, whatever
 * amplify_outputs.json the dev server was started with. The realtime
 * WebSocket is refused (the app then polls).
 */
import { readFileSync } from 'node:fs';

export const BASE = (process.env.BASE ?? 'http://localhost:3100').replace(/\/$/, '');

// the user pool client id of the app being served (a teacher session is put into localStorage under it)
let clientId = 'app-mock';
try {
  clientId = JSON.parse(readFileSync(new URL('../../amplify_outputs.json', import.meta.url), 'utf8')).auth.user_pool_client_id ?? clientId;
} catch {
  // no outputs file: the app falls back the same way
}

// ---------------------------------------------------------------- data
const T0 = Date.now();
const iso = (msAgo = 0) => new Date(T0 - msAgo).toISOString();
const DAY = 86_400_000;
export const LESSONS = {
  'set-1': ['Unit 1 – Local Environment', [
    ['responsibility', 'noun', 'trách nhiệm'], ['environmentally friendly', 'adjective', 'thân thiện với môi trường'], ['take care of somebody', 'phrase', 'chăm sóc ai đó'],
    ['apple', 'noun', 'quả táo'], ['craft village', 'noun', 'làng nghề'], ['earn', 'verb', 'kiếm (tiền)'],
  ]],
  'set-2': ['Unit 2 – City Life', [
    ['pollution', 'noun', 'sự ô nhiễm'], ['recycle', 'verb', 'tái chế'], ['habitat', 'noun', 'môi trường sống'], ['waste', 'noun', 'rác thải'], ['traffic jam', 'noun', 'tắc đường'], ['crowded', 'adjective', 'đông đúc'],
  ]],
  'set-3': ['Bài đọc: Môi trường', [['ice cream', 'noun', 'kem'], ['give up', 'phrasal verb', 'từ bỏ'], ['elephant', 'noun', 'con voi'], ['tiger', 'noun', 'con hổ'], ['rabbit', 'noun', 'con thỏ']]],
  // hard words for overflow-check.mjs: long words, a long phrase, long meanings
  'set-long': ['Long words', [
    ['environmentally friendly', 'adjective', 'thân thiện với môi trường'],
    ['responsibility', 'noun', 'trách nhiệm, nghĩa vụ phải làm một việc gì đó cho đến nơi đến chốn'],
    ['internationalization', 'noun', 'quốc tế hoá'],
    ['take care of somebody', 'phrase', 'chăm sóc, trông nom một người nào đó khi họ cần được giúp đỡ trong cuộc sống hằng ngày, nhất là lúc ốm đau'],
    ['environment', 'noun', 'môi trường'],
    ['environmental', 'adjective', 'thuộc về môi trường'],
    ['unbelievably', 'adverb', 'không thể tin được'],
  ]],
  'set-wf': ['Unit 5 – Word families', [
    ['beauty', 'noun', 'vẻ đẹp'], ['beautiful', 'adjective', 'đẹp'], ['decide', 'verb', 'quyết định'], ['happy', 'adjective', 'vui vẻ'],
    ['danger', 'noun', 'sự nguy hiểm'], ['friend', 'noun', 'bạn bè'], ['care', 'noun', 'sự cẩn thận'], ['pollute', 'verb', 'làm ô nhiễm'],
  ]],
};
export const items = (id) => LESSONS[id][1].map(([term, pos, meaning], i) => ({ id: `${id}-w${i}`, term, meaning, pos }));
export const meaningToTerm = Object.fromEntries(Object.keys(LESSONS).flatMap((id) => items(id).map((w) => [w.meaning, w.term])));
const lesson = (id, i) => ({
  id, title: LESSONS[id][0], wordCount: LESSONS[id][1].length, folderId: 'f-9', createdAt: iso((30 - i) * DAY), updatedAt: iso((30 - i) * DAY),
  status: null, version: 2, createdByName: 'Cô Hoa', rejectReason: null, reviewedByName: null, reviewedAt: null, suggestionId: null, suggestedByName: null, suggestedAt: null,
  __typename: 'WordSet',
});
const FOLDERS = [{ id: 'f-9', title: 'Từ vựng lớp 9', order: 0, description: 'Global Success 9', color: null, classIds: null, owner: null, createdAt: iso(40 * DAY), updatedAt: iso(40 * DAY), __typename: 'Folder' }];
export const TEACHER = { sub: 'sub-teacher', email: 'co.hoa@truong.vn' };
const CLASSES = [{ id: 'c-1', name: '9A1', code: 'K7B2QX', owner: TEACHER.sub, ownerEmail: TEACHER.email, showLeaderboard: false, leaderboard: null, leaderboardAt: null, createdAt: iso(20 * DAY), __typename: 'Classroom' }];
const NAMES = ['Minh Anh', 'Bảo', 'Lan', 'Khoa', 'Thảo', 'Huy'];
const RESULTS = Array.from({ length: 42 }, (_, i) => {
  const set = i % 3 === 0 ? 'set-2' : 'set-1';
  const n = LESSONS[set][1].length;
  const missed = i % 4 === 0 ? [`${set}-w2`, `${set}-w0`] : i % 3 === 0 ? [`${set}-w2`] : [];
  return {
    id: `r${i}`, wordSetId: set, classId: 'c-1', teacher: TEACHER.sub, studentName: NAMES[i % NAMES.length], rule: i % 2 ? 'lives' : 'practice', style: 'type', speed: 'medium',
    points: 60 + ((i * 37) % 90), cleared: n - missed.length, misses: missed.length, seconds: 60 + (i % 5) * 9, completed: missed.length < 2, missedWordIds: missed,
    // an uneven week, like a real class
    createdAt: iso([0, 0, 1, 1, 1, 2, 3, 3, 3, 3, 4, 5, 5, 6, 8, 9, 9, 10, 11, 12, 12][i % 21] * DAY + (i % 5) * 3_600_000), expiresAt: Math.floor(T0 / 1000) + 80 * 86400, __typename: 'GameResult',
  };
});
const ASSIGNMENTS = [{ id: 'a1', classId: 'c-1', wordSetId: 'set-1', title: 'Unit 1 – Local Environment', dueDate: iso(-2 * DAY).slice(0, 10), note: 'Chơi chế độ 3 mạng', owner: TEACHER.sub, createdAt: iso(3 * DAY), __typename: 'Assignment' }];

// ---------------------------------------------------------------- the mock
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (payload) => `${b64u({ alg: 'RS256', kid: 'k' })}.${b64u(payload)}.c2ln`;
function teacherTokens() {
  const now = Math.floor(Date.now() / 1000);
  const base = { sub: TEACHER.sub, iss: 'https://cognito-idp.ap-southeast-1.amazonaws.com/landing', iat: now, exp: now + 3600, 'cognito:groups': ['teachers'] };
  return {
    idToken: jwt({ ...base, token_use: 'id', email: TEACHER.email, aud: clientId, 'cognito:username': TEACHER.sub }),
    accessToken: jwt({ ...base, token_use: 'access', username: TEACHER.sub, client_id: clientId }),
  };
}

/** rooms and players, shared by every context: the projector and the phones see the same battle */
const battles = [];
const players = [];

export async function mock(ctx, { teacher = false } = {}) {
  if (ctx.routeWebSocket) await ctx.routeWebSocket(/appsync/, (ws) => ws.close({ code: 1008, reason: 'landing shots' }));
  await ctx.route(/cognito-identity\..*amazonaws\.com/, (route) => {
    const target = route.request().headers()['x-amz-target'] ?? '';
    const id = 'ap-southeast-1:00000000-0000-0000-0000-000000000000';
    const body = target.endsWith('GetId') ? { IdentityId: id } : { IdentityId: id, Credentials: { AccessKeyId: 'AKIAFAKE', SecretKey: 'fake', SessionToken: 'fake', Expiration: Date.now() / 1000 + 3600 } };
    return route.fulfill({ status: 200, contentType: 'application/x-amz-json-1.1', body: JSON.stringify(body) });
  });
  await ctx.route(/cognito-idp\..*amazonaws\.com/, (route) => {
    const target = route.request().headers()['x-amz-target'] ?? '';
    if (target.endsWith('InitiateAuth') && teacher) {
      const t = teacherTokens();
      return route.fulfill({ status: 200, contentType: 'application/x-amz-json-1.1', body: JSON.stringify({ AuthenticationResult: { IdToken: t.idToken, AccessToken: t.accessToken, ExpiresIn: 3600, TokenType: 'Bearer' } }) });
    }
    if (target.endsWith('InitiateAuth')) return route.fulfill({ status: 400, contentType: 'application/x-amz-json-1.1', body: JSON.stringify({ __type: 'NotAuthorizedException', message: 'no session' }) });
    return route.fulfill({ status: 200, contentType: 'application/x-amz-json-1.1', body: '{}' });
  });
  // dictionaries: nothing found (the shots never wait on them)
  await ctx.route(/api\.dictionaryapi\.dev|wiktionary\.org|api\.datamuse\.com/, (route) =>
    route.fulfill({ status: 404, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' }),
  );
  await ctx.route('**/graphql', async (route) => {
    const req = route.request();
    const { query = '', variables: v = {} } = JSON.parse(req.postData() || '{}');
    const field = query.match(/(?:query|mutation|subscription)[^{]*\{\s*(\w+)/)?.[1] ?? '';
    const auth = req.headers().authorization ?? '';
    const claims = auth.includes('.') ? JSON.parse(Buffer.from(auth.split('.')[1], 'base64url').toString()) : null;
    const ok = (data) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
    const page = (list) => ({ items: list, nextToken: null });
    const now = () => new Date().toISOString();
    switch (field) {
      case 'listWordSets':
        return ok({ listWordSets: page(Object.keys(LESSONS).map(lesson)) });
      case 'getWordSet': {
        const i = Object.keys(LESSONS).indexOf(v.id);
        return ok({ getWordSet: i < 0 ? null : { ...lesson(v.id, i), items: JSON.stringify(items(v.id)), words: page([]) } });
      }
      case 'listFolders':
        return ok({ listFolders: page(FOLDERS) });
      case 'getFolder':
        return ok({ getFolder: FOLDERS.find((f) => f.id === v.id) ? { ...FOLDERS[0], wordSets: page(Object.keys(LESSONS).map(lesson)) } : null });
      case 'listClassrooms':
        return ok({ listClassrooms: page(CLASSES) });
      case 'classroomsByCode':
        return ok({ classroomsByCode: page(CLASSES.filter((c) => c.code === v.code)) });
      case 'getClassroom':
        return ok({ getClassroom: CLASSES.find((c) => c.id === v.id) ?? null });
      case 'updateClassroom':
        return ok({ updateClassroom: { ...CLASSES[0], ...v.input } });
      case 'listAssignments':
      case 'assignmentsByClass':
        return ok({ [field]: page(ASSIGNMENTS) });
      case 'resultsByTeacher':
      case 'listGameResults':
        return ok({ [field]: page(claims ? RESULTS : []) });
      case 'getUserProfile':
        return ok({ getUserProfile: null });
      case 'createBattle': {
        const b = { ...v.input, bossHp: v.input.bossHp ?? null, owner: claims?.sub ?? null, createdAt: now(), updatedAt: now(), __typename: 'Battle' };
        battles.push(b);
        return ok({ createBattle: b });
      }
      case 'updateBattle': {
        const b = battles.find((x) => x.id === v.input.id);
        Object.assign(b, v.input, { updatedAt: now() });
        return ok({ updateBattle: b });
      }
      case 'getBattle':
        return ok({ getBattle: battles.find((x) => x.id === v.id) ?? null });
      case 'battlesByCode':
        return ok({ battlesByCode: page(battles.filter((x) => x.code === v.code)) });
      case 'createBattlePlayer': {
        const p = { ...v.input, lastCorrect: null, lastPoints: null, createdAt: now(), updatedAt: now(), __typename: 'BattlePlayer' };
        players.push(p);
        return ok({ createBattlePlayer: p });
      }
      case 'updateBattlePlayer': {
        const p = players.find((x) => x.id === v.input.id);
        Object.assign(p, v.input, { updatedAt: now() });
        return ok({ updateBattlePlayer: p });
      }
      case 'playersByBattle':
      case 'listBattlePlayers':
        return ok({ [field]: page(players.filter((p) => p.battleId === (v.battleId ?? v.filter?.battleId?.eq))) });
      default:
        if (/^\s*mutation/.test(query)) return route.abort();
        if (/^list|By[A-Z]/.test(field)) return ok({ [field]: page([]) });
        return ok({ [field]: null });
    }
  });
  // the same visitor every time: Arcade theme, a student with a class, no sound
  const seed = {
    'wordrain:theme': 'arcade',
    'wordrain:sound': 'off',
    'wordrain:music': 'off',
    'wordrain:student': JSON.stringify({ v: 2, name: 'Minh Anh', avatar: { kind: 'cat', color: 'cyan' }, classes: [{ code: 'K7B2QX', classId: 'c-1', className: '9A1', teacher: TEACHER.sub, joinedAt: iso(10 * DAY) }], activeClassId: 'c-1' }),
  };
  if (teacher) {
    const t = teacherTokens();
    const p = `CognitoIdentityServiceProvider.${clientId}`;
    Object.assign(seed, {
      'wordrain:role': 'teacher',
      [`${p}.LastAuthUser`]: TEACHER.sub,
      [`${p}.${TEACHER.sub}.idToken`]: t.idToken,
      [`${p}.${TEACHER.sub}.accessToken`]: t.accessToken,
      [`${p}.${TEACHER.sub}.refreshToken`]: 'refresh',
      [`${p}.${TEACHER.sub}.clockDrift`]: '0',
    });
  }
  await ctx.addInitScript((kv) => {
    if (sessionStorage.getItem('landing-seeded')) return;
    for (const [k, val] of Object.entries(kv)) localStorage.setItem(k, val);
    sessionStorage.setItem('landing-seeded', '1');
  }, seed);
}

// ---------------------------------------------------------------- helpers
export async function boot(p) {
  await p.waitForSelector('.boot .start', { timeout: 60_000 }).catch(() => {});
  if (!(await p.$('.boot'))) return;
  await p.waitForTimeout(250);
  await p.locator('.boot').click();
  await p.waitForFunction(() => !document.querySelector('.boot') || document.querySelector('.role'), null, { timeout: 10_000 }).catch(() => {});
  if (await p.$('.role.student')) await p.locator('.role.student').click();
  await p.waitForSelector('.boot', { state: 'detached', timeout: 10_000 }).catch(() => {});
}
export async function open(p, path) {
  await p.goto(BASE + path);
  await boot(p);
  // the dev-only Nuxt DevTools button must not be in the pictures
  await p.addStyleTag({ content: '#nuxt-devtools-container, .nuxt-devtools-panel { display: none !important; }' }).catch(() => {});
}
