import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({
  claims: null as Record<string, unknown> | null,
  fetchAuthSession: vi.fn(),
}));
vi.mock('aws-amplify/auth', () => ({
  fetchAuthSession: auth.fetchAuthSession,
  signIn: vi.fn(),
  confirmSignIn: vi.fn(),
  signOut: vi.fn(),
}));

beforeEach(() => {
  vi.resetModules(); // the session is module state: start every test signed out
  auth.fetchAuthSession.mockReset();
  auth.fetchAuthSession.mockImplementation(async () => ({
    tokens: auth.claims ? { idToken: { payload: auth.claims } } : undefined,
  }));
});

describe('sessionFromClaims', () => {
  it('reads sub, email and groups from the ID token', async () => {
    const { sessionFromClaims } = await import('../app/composables/useTeacher');
    expect(sessionFromClaims({ sub: 'abc', email: 'co.lan@school.vn', 'cognito:groups': ['teachers'] })).toEqual({
      sub: 'abc',
      email: 'co.lan@school.vn',
      groups: ['teachers'],
    });
  });

  it('copes with a user in no group and with no token at all', async () => {
    const { sessionFromClaims } = await import('../app/composables/useTeacher');
    expect(sessionFromClaims({ sub: 'abc' })).toEqual({ sub: 'abc', email: '', groups: [] });
    expect(sessionFromClaims(undefined)).toBeNull();
    expect(sessionFromClaims({ email: 'x' })).toBeNull();
  });
});

describe('dataAuth', () => {
  it('lets guests use the default identity pool mode', async () => {
    auth.claims = null;
    const { dataAuth } = await import('../app/composables/useTeacher');
    expect(await dataAuth()).toEqual({});
  });

  it('switches every call to the user pool once a teacher is signed in', async () => {
    auth.claims = { sub: 't-1', 'cognito:groups': ['teachers'] };
    const { dataAuth, useTeacher } = await import('../app/composables/useTeacher');
    expect(await dataAuth()).toEqual({ authMode: 'userPool' });
    const t = useTeacher();
    expect(t.isTeacher.value).toBe(true);
    expect(t.isAdmin.value).toBe(false);
  });

  it('loads the session only once for many calls', async () => {
    auth.claims = null;
    const { dataAuth } = await import('../app/composables/useTeacher');
    await Promise.all([dataAuth(), dataAuth(), dataAuth()]);
    expect(auth.fetchAuthSession).toHaveBeenCalledTimes(1);
  });

  it('treats a failed session load as signed out', async () => {
    auth.fetchAuthSession.mockRejectedValueOnce(new Error('network'));
    const { dataAuth } = await import('../app/composables/useTeacher');
    expect(await dataAuth()).toEqual({});
  });

  it('knows admins, and that a user in no group is not a teacher', async () => {
    auth.claims = { sub: 'a-1', 'cognito:groups': ['admins'] };
    let mod = await import('../app/composables/useTeacher');
    await mod.ensureSession();
    expect([mod.useTeacher().isTeacher.value, mod.useTeacher().isAdmin.value]).toEqual([true, true]);

    vi.resetModules();
    auth.claims = { sub: 'u-1' };
    mod = await import('../app/composables/useTeacher');
    await mod.ensureSession();
    expect(mod.useTeacher().isTeacher.value).toBe(false);
  });
});

describe('expireSession (the user pool session ran out)', () => {
  it('a teacher goes back to /teacher, signed out, with a notice', async () => {
    auth.claims = { sub: 't1', email: 'co.lan@school.vn', 'cognito:groups': ['teachers'] };
    const { expireSession, useTeacher, dataAuth } = await import('../app/composables/useTeacher');
    const t = useTeacher();
    expect(await dataAuth()).toEqual({ authMode: 'userPool' });
    expect(await expireSession()).toBe('/teacher');
    expect(t.session.value).toBeNull();
    expect(t.sessionExpired.value).toBe(true);
    expect(await dataAuth()).toEqual({}); // no longer calls as a teacher
    auth.claims = null;
  });

  it('an editor goes to the email-code sign-in; nobody signed in: nothing to do', async () => {
    auth.claims = { sub: 'e1', email: 'hs@x.vn' };
    const m = await import('../app/composables/useTeacher');
    expect(await m.expireSession()).toBe('/profile');
    vi.resetModules();
    auth.claims = null;
    const n = await import('../app/composables/useTeacher');
    expect(await n.expireSession()).toBeNull();
    expect(n.sessionExpired.value).toBe(false);
  });

  it('signing in again clears the notice', async () => {
    auth.claims = { sub: 't1', 'cognito:groups': ['teachers'] };
    const { expireSession, useTeacher } = await import('../app/composables/useTeacher');
    const t = useTeacher();
    await expireSession();
    await t.refresh();
    expect(t.sessionExpired.value).toBe(false);
    auth.claims = null;
  });
});
