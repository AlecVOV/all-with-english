#!/usr/bin/env node
/**
 * Does any text run out of its box? Plays a battle and the lesson games with
 * hard words ("environmentally friendly", "internationalization", a
 * 100-character meaning…, lesson set-long of lib/app-mock.mjs) and checks
 * every screen:
 *   - battle: the projector at 1280 × 800 and 1024 × 768, a phone at
 *     360 × 740, every question kind, during the question and at the reveal;
 *   - Word Form, Ghép cặp, Điền chữ, Flashcard at 360 × 740 and 1280 × 800.
 * Nothing reaches AWS (lib/app-mock.mjs). Exits with 1 and lists what
 * overflows when something does.
 *
 * Same setup as landing-shots.mjs (Playwright is not a dependency):
 *   npm i --no-save playwright && npx playwright install chromium
 *   npx nuxi dev --port 3100                     # another terminal
 *   node scripts/overflow-check.mjs
 *   SHOTS=<folder> node scripts/overflow-check.mjs   # also a PNG of every screen checked
 */
import { mock, open } from './lib/app-mock.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright');
const PHONE = { width: 360, height: 740 };
const problems = [];

/**
 * Elements of `rootSel` that stick out of it, or whose text is wider than
 * themselves (a word that cannot wrap). Returns short descriptions.
 */
function overflowIn(p, rootSel) {
  return p.evaluate((rootSel) => {
    const root = document.querySelector(rootSel);
    if (!root) return [`${rootSel} not found`];
    const box = root.getBoundingClientRect();
    const out = [];
    const name = (el) => `${el.tagName.toLowerCase()}.${[...el.classList].join('.')} "${(el.textContent ?? '').trim().slice(0, 40)}"`;
    for (const el of root.querySelectorAll('*')) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden') continue;
      if (r.left < box.left - 1 || r.right > box.right + 1) out.push(`sticks out by ${Math.round(Math.max(box.left - r.left, r.right - box.right))} px: ${name(el)}`);
      else if (el.childElementCount === 0 && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX === 'visible')
        out.push(`text wider than its box by ${el.scrollWidth - el.clientWidth} px: ${name(el)}`);
    }
    if (document.documentElement.scrollWidth > innerWidth + 1) out.push(`the page scrolls sideways (${document.documentElement.scrollWidth} > ${innerWidth})`);
    return out;
  }, rootSel);
}

const SHOTS = process.env.SHOTS?.replace(/\\/g, '/').replace(/\/$/, '');
async function check(p, where, rootSel) {
  const found = await overflowIn(p, rootSel);
  if (SHOTS) await p.locator(rootSel).first().screenshot({ path: `${SHOTS}/${where.replace(/[^\p{L}\d]+/gu, '-')}.png` });
  for (const f of found) problems.push(`${where}: ${f}`);
  console.log(`${found.length ? '✗' : '✓'} ${where}${found.length ? `  (${found.length})` : ''}`);
}

const browser = await chromium.launch();

// ---------- battle: projector + phone, every kind ----------
for (const host of [{ width: 1280, height: 800 }, { width: 1024, height: 768 }]) {
  const hostCtx = await browser.newContext({ viewport: host });
  await mock(hostCtx, { teacher: true });
  const hp = await hostCtx.newPage();
  await open(hp, '/battle/host');
  const select = hp.locator('.setup-form select').first();
  await select.waitFor({ timeout: 30_000 });
  await select.selectOption('set-long');
  // every kind, word forms included (they load with the lesson)
  await hp.waitForFunction(() => ![...document.querySelectorAll('.kind-list input')].find((i) => i.parentElement?.textContent?.includes('Biến đổi từ'))?.disabled || document.querySelector('.kind-list.off'), null, { timeout: 20_000 }).catch(() => {});
  await hp.waitForTimeout(2500);
  await hp.getByRole('button', { name: '10', exact: true }).click();
  await hp.getByRole('button', { name: /Tạo phòng/ }).click();
  await hp.waitForSelector('.room-code', { timeout: 30_000 });
  const code = (await hp.locator('.room-code').innerText()).trim();
  const phoneCtx = await browser.newContext({ viewport: PHONE });
  await mock(phoneCtx);
  const pp = await phoneCtx.newPage();
  await open(pp, `/battle?code=${code}`);
  const box = pp.getByLabel('Tên của em');
  await box.waitFor();
  await pp.waitForTimeout(400);
  await box.click();
  await box.fill('');
  await box.pressSequentially('Nguyễn Thị Minh Anh', { delay: 10 });
  await pp.getByRole('button', { name: /Vào phòng/ }).click();
  await hp.waitForFunction(() => /1\s*học sinh đã vào/.test(document.body.innerText), null, { timeout: 30_000 });
  await hp.getByRole('button', { name: /Bắt đầu/ }).click();
  const seen = new Set();
  for (let q = 1; q <= 10; q++) {
    await hp.waitForFunction((q) => document.querySelector('.q-count')?.textContent?.includes(`Q${q}/`), q, { timeout: 30_000 });
    await pp.waitForFunction((q) => document.querySelector('.q-top')?.textContent?.includes(`Q${q}/`) && document.querySelector('.timer'), q, { timeout: 30_000 });
    await hp.waitForTimeout(600); // fitted sizes settle after the fonts
    const kind = (await hp.locator('.q .kind').innerText().catch(() => '?')).trim();
    seen.add(kind);
    await check(hp, `projector ${host.width}px Q${q} ${kind}`, '.q');
    if (host.width === 1280) await check(pp, `phone 360px Q${q} ${kind}`, '.card.q');
    await hp.getByRole('button', { name: 'Hiện đáp án' }).click();
    await hp.waitForTimeout(500);
    await check(hp, `projector ${host.width}px Q${q} ${kind} (reveal)`, '.q');
    const next = hp.getByRole('button', { name: /Qua luôn|Kết thúc luôn/ });
    await next.click();
  }
  console.log(`  kinds seen: ${[...seen].join(', ')}`);
  await phoneCtx.close();
  await hostCtx.close();
}

// ---------- lesson games ----------
for (const vp of [PHONE, { width: 1280, height: 800 }]) {
  const ctx = await browser.newContext({ viewport: vp });
  await mock(ctx);
  const p = await ctx.newPage();
  const w = `${vp.width}px`;

  // every question (the order is random): answer with the first option, then next
  await open(p, '/wordform/set-long');
  await p.getByRole('button', { name: /Chọn đáp án/ }).click({ timeout: 30_000 });
  for (let i = 1; i <= 12 && (await p.$('.quiz .options')); i++) {
    await p.waitForTimeout(300);
    await check(p, `Word Form ${w} Q${i}`, 'main');
    await p.locator('.options button').first().click();
    await p.waitForTimeout(300);
    await check(p, `Word Form ${w} Q${i} (answer)`, 'main');
    await p.getByRole('button', { name: /Tiếp|Xem kết quả/ }).click();
  }

  await open(p, '/match/set-long');
  await p.waitForSelector('.card');
  for (let i = 0; i < 2; i++) await p.locator('.card').nth(i).click();
  await p.waitForTimeout(300);
  await check(p, `Ghép cặp ${w}`, 'main');

  await open(p, '/spell/set-long');
  for (let i = 1; i <= 10 && (await p.waitForSelector('.pattern', { timeout: 5000 }).catch(() => null)); i++) {
    await p.waitForTimeout(400);
    await check(p, `Điền chữ ${w} Q${i}`, 'main');
    await p.locator('.answer input').pressSequentially('x', { delay: 10 });
    await p.keyboard.press('Enter');
    await p.waitForTimeout(250);
    await check(p, `Điền chữ ${w} Q${i} (answer)`, 'main');
    await p.getByRole('button', { name: /Tiếp|Xem kết quả/ }).click();
  }

  await open(p, '/review/set-long');
  await p.waitForSelector('.card');
  for (let i = 0; i < 4; i++) {
    await p.waitForTimeout(400);
    await check(p, `Flashcard ${w} card ${i + 1}`, 'main');
    await p.locator('.card').click();
    await p.waitForTimeout(700);
    await check(p, `Flashcard ${w} card ${i + 1} (back)`, 'main');
    await p.keyboard.press('ArrowRight');
    await p.getByRole('button', { name: /Tiếp|►/ }).first().click().catch(() => {});
  }
  await ctx.close();
}

await browser.close();
if (problems.length) {
  console.log(`\n${problems.length} overflow(s):\n${problems.map((x) => `  - ${x}`).join('\n')}`);
  process.exitCode = 1;
} else console.log('\nNo text runs out of its box.');
