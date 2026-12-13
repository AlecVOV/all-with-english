import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Audit F3: response headers (customHttp.yml at the repo root, monorepo
 * format). A wrong header can take the live app down, so this checks the
 * safety rules of that file as text (no YAML parser in the dependencies).
 */
const file = readFileSync(join(__dirname, '../../customHttp.yml'), 'utf8');
const wordRain = file.slice(file.indexOf('appRoot: word-rain'), file.indexOf('appRoot: reading-iellts'));
const csp = /key: Content-Security-Policy-Report-Only\s+value: "([^"]+)"/.exec(wordRain)?.[1] ?? '';

describe('customHttp.yml (audit F3)', () => {
  it('has an entry per app root of amplify.yml', () => {
    expect(file).toMatch(/^applications:/m);
    expect(file).toContain('appRoot: word-rain');
    expect(file).toContain('appRoot: reading-iellts');
  });

  it('sets the basic headers for word-rain', () => {
    for (const key of ['Strict-Transport-Security', 'X-Content-Type-Options', 'Referrer-Policy', 'X-Frame-Options']) expect(wordRain).toContain(`key: ${key}`);
    // HSTS only for this host: includeSubDomains would bind every *.chilonthon.com site
    expect(wordRain).not.toMatch(/includeSubDomains/);
  });

  it('only REPORTS content-security violations for now (nothing is blocked)', () => {
    expect(file).not.toMatch(/key: Content-Security-Policy\s*$/m);
    expect(csp).not.toBe('');
  });

  it('the policy allows everything the app talks to', () => {
    const connect = /connect-src ([^;]+)/.exec(csp)?.[1] ?? '';
    for (const origin of [
      "'self'",
      'https://*.appsync-api.ap-southeast-1.amazonaws.com',
      'wss://*.appsync-realtime-api.ap-southeast-1.amazonaws.com',
      'https://cognito-idp.ap-southeast-1.amazonaws.com',
      'https://cognito-identity.ap-southeast-1.amazonaws.com',
      'https://api.dictionaryapi.dev',
    ])
      expect(connect.split(' ')).toContain(origin);
    // Nuxt's generated index.html has inline scripts (window.__NUXT__ config, the import map)
    expect(/script-src ([^;]+)/.exec(csp)?.[1]).toContain("'unsafe-inline'");
    expect(csp).toMatch(/worker-src 'self'/);
  });
});
