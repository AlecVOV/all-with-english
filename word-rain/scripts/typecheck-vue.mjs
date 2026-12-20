#!/usr/bin/env node
/**
 * Typecheck the whole Nuxt app, .vue files included, without touching the
 * project's own TypeScript (7.x, which vue-tsc does not support yet).
 *
 *   npm run typecheck:vue
 *
 * vue-tsc and a TypeScript 5 it can drive are installed once into
 * node_modules/.cache/vue-typecheck/ (its own package.json, so the project's
 * package-lock.json is never changed), at the exact versions below. Then
 * vue-tsc runs on each of Nuxt's generated configs (.nuxt/tsconfig.*.json:
 * app = app/**, .vue included; server; shared; node = nuxt.config).
 *
 * Needs .nuxt/ (written by `nuxt prepare`, which runs on npm install/ci) and
 * an amplify_outputs.json (the real one, or CI's stub).
 * tests/ and amplify/ are not checked here: see word-rain/CLAUDE.md.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const TYPESCRIPT = '5.9.3';
const VUE_TSC = '3.4.3';
const CONFIGS = ['app', 'server', 'shared', 'node'];

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tools = join(root, 'node_modules', '.cache', 'vue-typecheck');
const vueTsc = join(tools, 'node_modules', 'vue-tsc', 'bin', 'vue-tsc.js');

function installedVersion(pkg) {
  try {
    return JSON.parse(readFileSync(join(tools, 'node_modules', pkg, 'package.json'), 'utf8')).version;
  } catch {
    return null;
  }
}

if (installedVersion('typescript') !== TYPESCRIPT || installedVersion('vue-tsc') !== VUE_TSC) {
  console.log(`installing typescript@${TYPESCRIPT} + vue-tsc@${VUE_TSC} into node_modules/.cache/vue-typecheck …`);
  mkdirSync(tools, { recursive: true });
  writeFileSync(join(tools, 'package.json'), JSON.stringify({ name: 'vue-typecheck-tools', private: true }, null, 2));
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  execFileSync(npm, ['install', '--no-audit', '--no-fund', '--no-save', `typescript@${TYPESCRIPT}`, `vue-tsc@${VUE_TSC}`], {
    cwd: tools,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
}

if (!existsSync(join(root, '.nuxt', 'tsconfig.app.json'))) {
  console.error('.nuxt/ is missing: run `npx nuxi prepare` (or npm install) first.');
  process.exit(2);
}

let failed = false;
for (const name of CONFIGS) {
  const config = join('.nuxt', `tsconfig.${name}.json`);
  process.stdout.write(`vue-tsc ${config} … `);
  const r = spawnSync(process.execPath, [vueTsc, '--noEmit', '-p', config], { cwd: root, encoding: 'utf8' });
  if (r.status === 0) {
    console.log('ok');
  } else {
    failed = true;
    console.log('ERRORS');
    process.stdout.write(r.stdout ?? '');
    process.stderr.write(r.stderr ?? '');
  }
}
process.exit(failed ? 1 : 0);
