import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * AppSync's APPSYNC_JS runtime refuses some JavaScript that Node runs fine
 * (round 8's first deploy failed on `for (;;)` and `++`). Its linter runs
 * only at deploy, so this test checks the lesson resolvers for what it
 * rejects. For a full check use `aws appsync evaluate-code` (word-rain/CLAUDE.md).
 */
const DIR = join(__dirname, '../amplify/data/lessons');
const RULES: Array<[RegExp, string]> = [
  [/\bfor\s*\((?![^)]*\bof\b)(?![^)]*\bin\b)/, 'for (;;) loop (use for…of)'],
  [/\+\+|--(?!>)/, '++ / -- (use x = x + 1)'],
  [/\bwhile\s*\(|\bdo\s*\{/, 'while / do loops'],
  [/\btry\s*\{|\bcatch\s*\(|\bfinally\s*\{/, 'try/catch (use util.error)'],
  [/\bthrow\b/, 'throw (use util.error)'],
  [/\bclass\s+\w/, 'classes'],
  [/\bcontinue\b|\bbreak\b/, 'continue / break'],
];

describe('lesson resolvers use only what APPSYNC_JS accepts', () => {
  for (const file of readdirSync(DIR).filter((f) => f.endsWith('.js'))) {
    it(file, () => {
      const code = readFileSync(join(DIR, file), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '')
        .replace(/'(?:[^'\\]|\\.)*'/g, "''");
      const found = RULES.filter(([re]) => re.test(code)).map(([, what]) => what);
      expect(found).toEqual([]);
    });
  }
});
