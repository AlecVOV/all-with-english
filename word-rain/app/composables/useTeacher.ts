import { computed, ref } from 'vue';
import { confirmSignIn, fetchAuthSession, signIn, signOut } from 'aws-amplify/auth';

/**
 * The signed-in teacher, if any. Students never sign in (they are identity
 * pool guests). A teacher signs in to the Cognito user pool; from then on
 * every data call must use authMode 'userPool', because a signed-in browser
 * gets the identity pool's *authenticated* role, which the guest rules do not
 * cover. dataAuth() gives the right option and waits for the session to load.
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

async function load(forceRefresh = false) {
  try {
    const { tokens } = await fetchAuthSession({ forceRefresh });
    session.value = sessionFromClaims(tokens?.idToken?.payload as Record<string, unknown> | undefined);
  } catch {
    session.value = null; // no user pool session, or it could not be refreshed
  }
}

/** Load the session once (later calls reuse it). */
export function ensureSession(): Promise<void> {
  if (!loading) loading = load();
  return loading;
}

/** Options to spread into every Amplify Data call. */
export async function dataAuth(): Promise<{ authMode: 'userPool' } | Record<string, never>> {
  await ensureSession();
  return session.value ? { authMode: 'userPool' } : {};
}

export type SignInStep = 'done' | 'new-password' | 'unsupported';

export function useTeacher() {
  const isTeacher = computed(() => !!session.value?.groups.some((g) => (TEACHER_GROUPS as readonly string[]).includes(g)));
  const isAdmin = computed(() => !!session.value?.groups.includes('admins'));

  async function refresh() {
    loading = load(true);
    await loading;
  }

  /**
   * Accounts created by an admin start with a temporary password, so the
   * first sign-in asks for a new one ('new-password' → completeNewPassword).
   */
  async function login(email: string, password: string): Promise<SignInStep> {
    const { nextStep } = await signIn({ username: email.trim(), password });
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

  async function logout() {
    await signOut();
    session.value = null;
    loading = Promise.resolve();
  }

  return { session, isTeacher, isAdmin, ensureSession, refresh, login, completeNewPassword, logout };
}
