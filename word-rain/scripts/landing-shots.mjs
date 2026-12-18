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
import { writeFileSync } from 'node:fs';
import { BASE, meaningToTerm, mock, open } from './lib/app-mock.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright');
const OUT = process.env.OUT_DIR ? new URL(`file:///${process.env.OUT_DIR.replace(/\\/g, '/').replace(/\/?$/, '/').replace(/^\//, '')}`) : new URL('../public/landing/', import.meta.url);
const PHONE = { width: 390, height: 760 };
const DESKTOP = { width: 1280, height: 800 };
const ALL = ['rain', 'copy', 'listen', 'match', 'spell', 'chain', 'wordform', 'cards', 'battle', 'teacher', 'themes'];
const wanted = process.argv.slice(2).filter((a) => ALL.includes(a));
const only = wanted.length ? wanted : ALL;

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
    await select.selectOption('set-2'); // a lesson that reads well on the landing page (long words: scripts/overflow-check.mjs)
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
