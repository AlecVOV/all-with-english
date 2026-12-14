import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findCycles } from './helpers/cfnCycles';

/**
 * The audit sandbox's first deploy failed: "Circular dependency between
 * resources" in the data stack (a guard's data source took the BattlePlayer
 * table from its nested stack, while that stack's resolvers took the guard
 * from the parent). A local synth passes; CloudFormation refuses. So the
 * synthesized templates are checked here.
 */
describe('CloudFormation dependency cycles', () => {
  it('finds a loop through a nested stack, and none in a chain', () => {
    const loop = {
      Resources: {
        Guard: { Properties: { DataSourceName: { 'Fn::GetAtt': ['GuardSource', 'Name'] } } },
        GuardSource: { Properties: { Table: { 'Fn::GetAtt': ['PlayerStack', 'Outputs.Table'] } } },
        PlayerStack: { Properties: { Parameters: { guard: { 'Fn::GetAtt': ['Guard', 'FunctionId'] } } } },
        Other: { DependsOn: 'Guard', Properties: {} },
      },
    };
    expect(findCycles(loop).map((c) => c.sort())).toEqual([['Guard', 'GuardSource', 'PlayerStack']]);
    const chain = { Resources: { A: { Properties: { x: { Ref: 'B' } } }, B: { DependsOn: ['C'] }, C: {} } };
    expect(findCycles(chain)).toEqual([]);
  });

  it(
    'amplify/backend.ts synthesizes without any (main branch context), and grants the indexes resolvers query',
    () => {
      const out = mkdtempSync(join(tmpdir(), 'wr-synth-'));
      try {
        execFileSync(process.execPath, [join('node_modules', 'tsx', 'dist', 'cli.mjs'), 'amplify/backend.ts'], {
          env: {
            ...process.env,
            CDK_OUTDIR: out,
            CDK_CONTEXT_JSON: JSON.stringify({ 'amplify-backend-namespace': 'd2eu1mn2ux8xtn', 'amplify-backend-name': 'main', 'amplify-backend-type': 'branch' }),
          },
          stdio: 'ignore',
        });
        const files = readdirSync(out).filter((f) => f.endsWith('.template.json'));
        expect(files.length).toBeGreaterThan(5);
        const cycles = files.flatMap((f) => findCycles(JSON.parse(readFileSync(join(out, f), 'utf8'))).map((c) => `${f}: ${c.join(', ')}`));
        expect(cycles).toEqual([]);
        // every index a custom resolver queries is granted to the role of the lesson data source
        // (the audit sandbox: createLesson refused, "not authorized … /index/wordSetsByCreatedBySub")
        const all = files.map((f) => readFileSync(join(out, f), 'utf8')).join('\n');
        const dataDir = join('amplify', 'data');
        const used = readdirSync(dataDir, { recursive: true })
          .map(String)
          .filter((f) => f.endsWith('.js'))
          .flatMap((f) => [...readFileSync(join(dataDir, f), 'utf8').matchAll(/index: '([A-Za-z0-9.-]+)'/g)].map((m) => m[1]!));
        expect(used.length).toBeGreaterThan(0);
        for (const index of used) expect(all, `no IAM grant for index ${index}`).toContain(`/index/${index}`);
      } finally {
        rmSync(out, { recursive: true, force: true });
      }
    },
    300_000,
  );
});
