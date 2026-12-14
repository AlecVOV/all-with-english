import { computed, ref } from 'vue';
import { autoSignIn, confirmSignIn, confirmSignUp, fetchAuthSession, resendSignUpCode, signIn, signOut, signUp } from 'aws-amplify/auth';

/**
 * Who is signed in to the user pool, if anyone.
 * - Students play as identity pool guests, no sign-in.
 * - Editors (round 8): anyone signed in with an email code, in no group.
 *   They may make and edit lessons (lessonAuth); for everything else their
 *   device calls as the identity pool's authenticated role, which the schema
 *   gives a guest's rights (dataAuth returns {}).
 * - Teachers/admins (groups) sign in with a password or a code; every data
 *   call they make uses authMode 'userPool' (dataAuth).
 * dataAuth() waits for the session to load.
 */
export interface TeacherSession {
  email: string;
  /** Cognito sub: what Classroom.owner and GameResult.teacher hold */
  sub: string;
  groups: string[];
}

export const TEACHER_GROUPS = ['teachers', 'admins'] as const;

/** Read the session from the ID token's claims; null if there is no usable user. */
export function sessionFromClaims(claims: Record<string, unknown> | undefined | null): TeacherSession | null {
  if (!claims || typeof claims.sub !== 'string') return null;
  const raw = claims['cognito:groups'];
  const groups = Array.isArray(raw) ? raw.filter((g): g is string => typeof g === 'string') : [];
  return { sub: claims.sub, email: typeof claims.email === 'string' ? claims.email : '', groups };
}

const session = ref<TeacherSession | null>(null);
let loading: Promise<void> | null = null;

async function load() {
  try {
    const { tokens } = await fetchAuthSession();
    session.value = sessionFromClaims(tokens?.idToken?.payload as Record<string, unknown> | undefined);
    if (session.value) sessionExpired.value = false;
  } catch {
    session.value = null; // no user pool session, or it could not be refreshed
  }
}

/**
 * Set when the user pool session ran out while the app was open (a 401 on a
 * userPool call, or Amplify could not refresh the tokens): the sign-in forms
 * say so. Cleared by the next sign-in.
 */
export const sessionExpired = ref(false);

/**
 * The session is gone: forget it here and drop the stored tokens. Returns
 * where to sign in again: '/teacher' (password) for teachers/admins,
 * '/profile' (email code) for editors; null if nobody was signed in.
 */
export async function expireSession(): Promise<'/teacher' | '/profile' | null> {
  await ensureSession();
  const was = session.value;
  if (!was) return null;
  session.value = null;
  loading = Promise.resolve();
  sessionExpired.value = true;
  try {
    await signOut();
  } catch {
    // the tokens are refused anyway; nothing more to do
  }
  return inTeacherGroup(was) ? '/teacher' : '/profile';
}

/** Load the session once (later calls reuse it). */
export function ensureSession(): Promise<void> {
  if (!loading) loading = load();
  return loading;
}

const inTeacherGroup = (s: TeacherSession | null) => !!s?.groups.some((g) => (TEACHER_GROUPS as readonly string[]).includes(g));

/** Options to spread into every Amplify Data call: user pool for teachers/admins, the identity pool otherwise. */
export async function dataAuth(): Promise<{ authMode: 'userPool' } | Record<string, never>> {
  await ensureSession();
  return inTeacherGroup(session.value) ? { authMode: 'userPool' } : {};
}

/** For the lesson mutations (createLesson, saveLesson…): any signed-in user, as a user pool caller. Null when signed out. */
export async function lessonAuth(): Promise<{ authMode: 'userPool' } | null> {
  await ensureSession();
  return session.value ? { authMode: 'userPool' } : null;
}

/** Where the email-code sign-in stands: a code is on its way to the inbox, or signed in. */
export type CodeStep = 'code' | 'done';

let pendingSignUp: string | null = null;

export type SignInStep = 'done' | 'new-password' | 'unsupported';

export function useTeacher() {
  const isTeacher = computed(() => inTeacherGroup(session.value));
  /** signed in at all (an editor, or a teacher/admin) */
  const signedIn = computed(() => !!session.value);
  const isAdmin = computed(() => !!session.value?.groups.includes('admins'));

  /** Re-read the session (after signing in; the tokens just received are fresh). */
  async function refresh() {
    loading = load();
    await loading;
  }

  /**
   * Accounts created by an admin start with a temporary password, so the
   * first sign-in asks for a new one ('new-password' → completeNewPassword).
   */
  async function login(email: string, password: string): Promise<SignInStep> {
    let nextStep: Awaited<ReturnType<typeof signIn>>['nextStep'];
    try {
      ({ nextStep } = await signIn({ username: email.trim(), password }));
    } catch (e) {
      // tokens from an earlier sign-in are still stored: use that session
      if ((e as { name?: string })?.name !== 'UserAlreadyAuthenticatedException') throw e;
      await refresh();
      if (session.value) return 'done';
      await signOut();
      ({ nextStep } = await signIn({ username: email.trim(), password }));
    }
    if (nextStep.signInStep === 'DONE') {
      await refresh();
      return 'done';
    }
    if (nextStep.signInStep === 'CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED') return 'new-password';
    return 'unsupported';
  }

  async function completeNewPassword(newPassword: string): Promise<SignInStep> {
    const { nextStep } = await confirmSignIn({ challengeResponse: newPassword });
    if (nextStep.signInStep === 'DONE') {
      await refresh();
      return 'done';
    }
    return 'unsupported';
  }

  /**
   * Email-code sign-in, no password. A new email gets an account first
   * (sign-up is open; the account is in no group). Sign-up is tried first:
   * with "prevent user existence errors" on, a sign-in for an unknown email
   * would pretend to send a code that can never work.
   */
  async function startEmailSignIn(email: string): Promise<CodeStep> {
    const username = email.trim().toLowerCase();
    pendingSignUp = null;
    try {
      const r = await signUp({ username, options: { userAttributes: { email: username }, autoSignIn: { authFlowType: 'USER_AUTH' } } });
      if (r.nextStep.signUpStep === 'CONFIRM_SIGN_UP') {
        pendingSignUp = username;
        return 'code';
      }
    } catch (e) {
      const name = (e as { name?: string })?.name;
      if (name !== 'UsernameExistsException') throw e;
    }
    return signInWithCode(username);
  }

  async function signInWithCode(username: string): Promise<CodeStep> {
    try {
      const { nextStep } = await signIn({ username, options: { authFlowType: 'USER_AUTH', preferredChallenge: 'EMAIL_OTP' } });
      if (nextStep.signInStep === 'DONE') {
        await refresh();
        return 'done';
      }
      return 'code';
    } catch (e) {
      const name = (e as { name?: string })?.name;
      if (name === 'UserAlreadyAuthenticatedException') {
        await refresh();
        return 'done';
      }
      if (name === 'UserNotConfirmedException') {
        // signed up earlier but never typed the code: send a new one
        await resendSignUpCode({ username });
        pendingSignUp = username;
        return 'code';
      }
      throw e;
    }
  }

  /** The 6–8 digit code from the email. */
  async function confirmEmailCode(code: string): Promise<CodeStep> {
    const value = code.replace(/\s+/g, '');
    if (pendingSignUp) {
      const username = pendingSignUp;
      const r = await confirmSignUp({ username, confirmationCode: value });
      pendingSignUp = null;
      if (r.nextStep.signUpStep === 'COMPLETE_AUTO_SIGN_IN') {
        const { nextStep } = await autoSignIn();
        if (nextStep.signInStep === 'DONE') {
          await refresh();
          return 'done';
        }
      }
      // the account exists now: an ordinary sign-in sends a new code
      return signInWithCode(username);
    }
    const { nextStep } = await confirmSignIn({ challengeResponse: value });
    if (nextStep.signInStep === 'DONE') {
      await refresh();
      return 'done';
    }
    return 'code';
  }

  async function logout() {
    await signOut();
    session.value = null;
    loading = Promise.resolve();
  }

  return { session, isTeacher, isAdmin, signedIn, sessionExpired, ensureSession, refresh, login, completeNewPassword, startEmailSignIn, confirmEmailCode, logout };
}
