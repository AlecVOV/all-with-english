#!/usr/bin/env node
/**
 * Screenshots of the landing page (public/landing/*.webp): real screens of the
 * app with made-up lessons. Nothing reaches AWS: every AppSync, Cognito and
 * dictionary call is answered by the mock below, mutations included (in
 * memory), and the realtime WebSocket is refused (the app then polls).
 *
 * Playwright is not a dependency of the app. Once:
 *   npm i --no-save playwright && npx playwright install chromium
 * (or install it anywhere and set PLAYWRIGHT=<path to playwright/index.mjs>)
 *
 * Then, in word-rain/:
 *   npx nuxi dev --port 3100                     # another terminal
 *   node scripts/landing-shots.mjs               # every shot
 *   node scripts/landing-shots.mjs wordform rain # only these
 *   BASE=http://localhost:3000 node scripts/landing-shots.mjs
 *   OUT_DIR=/tmp/shots node scripts/landing-shots.mjs   # look first, keep the old ones
 *
 * Phone shots are 390 × 760, desktop shots 1280 × 800, WebP quality 0.82
 * (encoded by Chromium, no image tool needed). The names are the game ids of
 * app/utils/games.ts plus battle, teacher and themes: tests/landingGames.test.ts
 * fails when a game has no screenshot.
 */
import { readFileSync, writeFileSync } from 'node:fs';

const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright');
const BASE = (process.env.BASE ?? 'http://localhost:3100').replace(/\/$/, '');
const OUT = process.env.OUT_DIR ? new URL(`file:///${process.env.OUT_DIR.replace(/\\/g, '/').replace(/\/?$/, '/').replace(/^\//, '')}`) : new URL('../public/landing/', import.meta.url);
const PHONE = { width: 390, height: 760 };
const DESKTOP = { width: 1280, height: 800 };
const ALL = ['rain', 'copy', 'listen', 'match', 'spell', 'chain', 'wordform', 'cards', 'battle', 'teacher', 'themes'];
const wanted = process.argv.slice(2).filter((a) => ALL.includes(a));
const only = wanted.length ? wanted : ALL;

// the user pool client id of the app being served (a teacher session is put into localStorage under it)
let clientId = 'landing-shots';
try {
  clientId = JSON.parse(readFileSync(new URL('../amplify_outputs.json', import.meta.url), 'utf8')).auth.user_pool_client_id ?? clientId;
} catch {
  // no outputs file: the app falls back the same way
}

// ---------------------------------------------------------------- data
const T0 = Date.now();
const iso = (msAgo = 0) => new Date(T0 - msAgo).toISOString();
const DAY = 86_400_000;
const LESSONS = {
  'set-1': ['Unit 1 – Local Environment', [
    ['responsibility', 'noun', 'trách nhiệm'], ['environmentally friendly', 'adjective', 'thân thiện với môi trường'], ['take care of somebody', 'phrase', 'chăm sóc ai đó'],
    ['apple', 'noun', 'quả táo'], ['craft village', 'noun', 'làng nghề'], ['earn', 'verb', 'kiếm (tiền)'],
  ]],
  'set-2': ['Unit 2 – City Life', [
    ['pollution', 'noun', 'sự ô nhiễm'], ['recycle', 'verb', 'tái chế'], ['habitat', 'noun', 'môi trường sống'], ['waste', 'noun', 'rác thải'], ['traffic jam', 'noun', 'tắc đường'], ['crowded', 'adjective', 'đông đúc'],
  ]],
  'set-3': ['Bài đọc: Môi trường', [['ice cream', 'noun', 'kem'], ['give up', 'phrasal verb', 'từ bỏ'], ['elephant', 'noun', 'con voi'], ['tiger', 'noun', 'con hổ'], ['rabbit', 'noun', 'con thỏ']]],
  'set-wf': ['Unit 5 – Word families', [
    ['beauty', 'noun', 'vẻ đẹp'], ['beautiful', 'adjective', 'đẹp'], ['decide', 'verb', 'quyết định'], ['happy', 'adjective', 'vui vẻ'],
    ['danger', 'noun', 'sự nguy hiểm'], ['friend', 'noun', 'bạn bè'], ['care', 'noun', 'sự cẩn thận'], ['pollute', 'verb', 'làm ô nhiễm'],
  ]],
};
const items = (id) => LESSONS[id][1].map(([term, pos, meaning], i) => ({ id: `${id}-w${i}`, term, meaning, pos }));
const meaningToTerm = Object.fromEntries(Object.keys(LESSONS).flatMap((id) => items(id).map((w) => [w.meaning, w.term])));
const lesson = (id, i) => ({
  id, title: LESSONS[id][0], wordCount: LESSONS[id][1].length, folderId: 'f-9', createdAt: iso((30 - i) * DAY), updatedAt: iso((30 - i) * DAY),
  status: null, version: 2, createdByName: 'Cô Hoa', rejectReason: null, reviewedByName: null, reviewedAt: null, suggestionId: null, suggestedByName: null, suggestedAt: null,
  __typename: 'WordSet',
});
const FOLDERS = [{ id: 'f-9', title: 'Từ vựng lớp 9', order: 0, description: 'Global Success 9', color: null, classIds: null, owner: null, createdAt: iso(40 * DAY), updatedAt: iso(40 * DAY), __typename: 'Folder' }];
const TEACHER = { sub: 'sub-teacher', email: 'co.hoa@truong.vn' };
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

async function mock(ctx, { teacher = false } = {}) {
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
async function boot(p) {
  await p.waitForSelector('.boot .start', { timeout: 60_000 }).catch(() => {});
  if (!(await p.$('.boot'))) return;
  await p.waitForTimeout(250);
  await p.locator('.boot').click();
  await p.waitForFunction(() => !document.querySelector('.boot') || document.querySelector('.role'), null, { timeout: 10_000 }).catch(() => {});
  if (await p.$('.role.student')) await p.locator('.role.student').click();
  await p.waitForSelector('.boot', { state: 'detached', timeout: 10_000 }).catch(() => {});
}
async function open(p, path) {
  await p.goto(BASE + path);
  await boot(p);
  // the dev-only Nuxt DevTools button must not be in the pictures
  await p.addStyleTag({ content: '#nuxt-devtools-container, .nuxt-devtools-panel { display: none !important; }' }).catch(() => {});
}

let encoder;
/** PNG screenshot → WebP file, encoded by Chromium's canvas */
async function save(p, name) {
  await p.waitForTimeout(150);
  const vp = p.viewportSize();
  const png = await p.screenshot();
  const b64 = await encoder.evaluate(
    async ({ b64, w, h }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      c.getContext('2d').drawImage(img, 0, 0);
      const blob = await new Promise((r) => c.toBlob(r, 'image/webp', 0.82));
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let s = '';
      for (const x of bytes) s += String.fromCharCode(x);
      return btoa(s);
    },
    { b64: png.toString('base64'), w: vp.width, h: vp.height },
  );
  const buf = Buffer.from(b64, 'base64');
  writeFileSync(new URL(`${name}.webp`, OUT), buf);
  console.log(`${name}.webp  ${vp.width}×${vp.height}  ${Math.round(buf.length / 1024)} KB`);
}

/** the falling block lowest on the screen */
const lowestBlock = (p, sel) =>
  p.evaluate((sel) => {
    const blocks = [...document.querySelectorAll('.field .block')].filter((b) => !b.classList.contains('ghost'));
    const low = blocks.sort((a, b) => b.getBoundingClientRect().top - a.getBoundingClientRect().top)[0];
    return low?.querySelector(sel)?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  }, sel);

async function playWordRain(p, style) {
  await open(p, `/play/set-1${style === 'type' ? '' : `?style=${style}`}`);
  await p.getByRole('button', { name: 'Nhanh', exact: true }).click();
  await p.waitForSelector('.field .block', { timeout: 20_000 });
  await p.waitForTimeout(style === 'type' ? 8000 : 7000);
}

// ---------------------------------------------------------------- the shots
const SHOTS = {
  async rain(p) {
    await playWordRain(p, 'type');
    const term = meaningToTerm[await lowestBlock(p, '.meaning')] ?? 'a';
    await p.locator('.answer input').pressSequentially(term.slice(0, 3), { delay: 40 });
  },
  async copy(p) {
    await playWordRain(p, 'copy');
    const term = (await lowestBlock(p, '.copy-tiles')).replace(/\s+/g, '').toLowerCase();
    await p.locator('.answer input').pressSequentially(term.slice(0, 4), { delay: 40 });
  },
  async listen(p) {
    await playWordRain(p, 'listen');
  },
  async match(p) {
    await open(p, '/match/set-2');
    await p.waitForSelector('.card');
    await p.locator('.card').nth(0).click();
    await p.waitForTimeout(300);
    await p.locator('.card').nth(5).click();
    await p.waitForTimeout(250);
  },
  async spell(p) {
    await open(p, '/spell/set-1');
    await p.waitForSelector('.pattern');
    const term = meaningToTerm[(await p.locator('.quiz .meaning').innerText()).trim()] ?? 'res';
    await p.locator('.answer input').pressSequentially(term.slice(0, 3), { delay: 40 });
  },
  async chain(p) {
    await open(p, '/chain?lesson=set-3');
    await p.getByRole('button', { name: '▶ Bắt đầu' }).click();
    const input = p.locator('.match .answer input');
    await input.waitFor({ timeout: 30_000 });
    await input.pressSequentially('elephant', { delay: 20 });
    await p.keyboard.press('Enter');
    await p.waitForFunction(() => /Lượt của em|✓|✗/.test(document.querySelector('.status-line')?.textContent ?? '') && !/nghĩ/.test(document.querySelector('.status-line')?.textContent ?? ''), null, { timeout: 30_000 });
    const need = await p.evaluate(() => document.querySelector('.need .letter')?.textContent?.trim().toLowerCase());
    const PICK = { a: 'animal', b: 'bread', c: 'candle', d: 'dinner', e: 'engine', f: 'flower', g: 'garden', h: 'house', i: 'island', j: 'jacket', k: 'kitchen', l: 'lemon', m: 'monkey', n: 'number', o: 'orange', p: 'pencil', r: 'rabbit', s: 'summer', t: 'tiger', u: 'umbrella', v: 'village', w: 'window', y: 'yellow', z: 'zebra' };
    await input.pressSequentially(PICK[need] ?? 'tiger', { delay: 20 });
    await p.keyboard.press('Enter');
    await p.waitForTimeout(700);
  },
  async wordform(p) {
    // the question order is random: open again until "beauty (n) → ? (adj)" comes first
    for (let i = 0; i < 20; i++) {
      await open(p, '/wordform/set-wf');
      await p.getByRole('button', { name: /Chọn đáp án/ }).click({ timeout: 30_000 });
      await p.waitForSelector('.options button');
      const ask = await p.locator('.ask .from').innerText();
      const target = await p.locator('.target').innerText();
      if (ask.trim() === 'beauty' && /adj/.test(target)) return;
    }
    throw new Error('beauty (n) → ? (adj) never came first');
  },
  async cards(p) {
    await open(p, '/review/set-1');
    await p.waitForSelector('.card');
    await p.waitForTimeout(600);
  },
  async themes(p) {
    await p.goto(BASE + '/gioi-thieu');
    await p.evaluate(() => localStorage.setItem('wordrain:theme', 'noel'));
    await open(p, '/');
    await p.waitForTimeout(2500);
  },
  async teacher(p) {
    await open(p, '/teacher/progress');
    await p.waitForTimeout(3500);
  },
  async battle(p, browser) {
    await open(p, '/battle/host');
    const select = p.locator('.setup-form select').first();
    await select.waitFor({ timeout: 30_000 });
    await select.selectOption('set-2'); // short words: a long one overflows the projector's prompt (to fix in the app)
    await p.waitForTimeout(1500);
    await p.getByRole('button', { name: /Tạo phòng/ }).click();
    await p.waitForSelector('.room-code', { timeout: 30_000 });
    const code = (await p.locator('.room-code').innerText()).trim();
    // students join on their phones (their own context: guests, same mock data)
    const phones = [];
    for (const name of ['Minh Anh', 'Bảo', 'Lan']) {
      const ctx = await browser.newContext({ viewport: PHONE });
      await mock(ctx);
      const ph = await ctx.newPage();
      await open(ph, `/battle?code=${code}`);
      const box = ph.getByLabel('Tên của em');
      await box.waitFor();
      await ph.waitForTimeout(400);
      await box.click();
      await box.fill(''); // the profile's name is filled in already
      await box.pressSequentially(name, { delay: 20 });
      await ph.getByRole('button', { name: /Vào phòng/ }).click();
      phones.push(ctx);
    }
    await p.waitForFunction(() => /3\s*học sinh đã vào/.test(document.body.innerText), null, { timeout: 30_000 });
    await p.getByRole('button', { name: /Bắt đầu/ }).click();
    await p.waitForTimeout(2500);
    return async () => {
      for (const ctx of phones) await ctx.close();
    };
  },
};

const browser = await chromium.launch();
encoder = await (await browser.newContext()).newPage();
for (const name of only) {
  const desktop = ['battle', 'teacher', 'themes'].includes(name);
  const ctx = await browser.newContext({ viewport: desktop ? DESKTOP : PHONE, deviceScaleFactor: 1 });
  await mock(ctx, { teacher: name === 'battle' || name === 'teacher' });
  const p = await ctx.newPage();
  try {
    const after = await SHOTS[name](p, browser);
    await save(p, name);
    if (typeof after === 'function') await after();
  } catch (e) {
    console.error(`${name}: ${e.message}`);
    process.exitCode = 1;
  } finally {
    await ctx.close();
  }
}
await browser.close();
