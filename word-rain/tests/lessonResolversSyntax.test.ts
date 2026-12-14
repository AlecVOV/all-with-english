import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * AppSync's APPSYNC_JS runtime refuses some JavaScript that Node runs fine
 * (round 8's first deploy failed on `for (;;)` and `++`). Its linter runs
 * only at deploy, so this test checks the lesson resolvers for what it
 * rejects. For a full check use `aws appsync evaluate-code` (word-rain/CLAUDE.md).
 */
const DIRS = [join(__dirname, '../amplify/data/lessons'), join(__dirname, '../amplify/data/folders'), join(__dirname, '../amplify/data/guards')];
const RULES: Array<[RegExp, string]> = [
  [/\bfor\s*\((?![^)]*\bof\b)(?![^)]*\bin\b)/, 'for (;;) loop (use for…of)'],
  [/\+\+|--(?!>)/, '++ / -- (use x = x + 1)'],
  [/\bwhile\s*\(|\bdo\s*\{/, 'while / do loops'],
  [/\btry\s*\{|\bcatch\s*\(|\bfinally\s*\{/, 'try/catch (use util.error)'],
  [/\bthrow\b/, 'throw (use util.error)'],
  [/\bclass\s+\w/, 'classes'],
  [/\bcontinue\b|\bbreak\b/, 'continue / break'],
  [/\bdelete\s+\w/, 'the delete operator'],
  [/^export\s+(?!function\s+(request|response)\b)/m, 'exports other than request/response'],
  // the linter's @aws-appsync/no-regex (found by evaluate-code, audit round 3): a "/" that starts an expression
  [/(?:^|[=(,:!&|?;{}[]|\breturn)\s*\/(?![/*])[^/\n]+\/[dgimsuy]*/m, 'regex literals (use indexOf / split)'],
  // @aws-appsync/no-disallowed-methods: "Method String.charCodeAt is not implemented" (compare strings instead)
  [/\.charCodeAt\s*\(/, 'String.charCodeAt (compare with a one-character string)'],
  // a for…of body without braces: the runtime writes each statement's value in front of the request,
  // which then is not JSON ("Unable to parse the JSON document": saveLesson, found by the audit sandbox)
  [/\bfor\s*\((?:[^()]|\([^()]*\))*\)\s*(?!\{)\S/, 'a loop body without { }'],
];

describe('lesson and folder resolvers use only what APPSYNC_JS accepts', () => {
  const files = DIRS.flatMap((dir) => readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => join(dir, f)));
  for (const file of files) {
    it(file.split(/[\\/]/).slice(-2).join('/'), () => {
      const code = readFileSync(file, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '')
        .replace(/'(?:[^'\\]|\\.)*'/g, "''");
      const found = RULES.filter(([re]) => re.test(code)).map(([, what]) => what);
      expect(found).toEqual([]);
    });
  }
});
