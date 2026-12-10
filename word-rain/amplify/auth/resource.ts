import { defineAuth } from '@aws-amplify/backend';

/**
 * Students stay guests: no login screen, an anonymous Cognito Identity Pool
 * identity (free). Teachers sign in with email + password to the user pool
 * and belong to a group:
 * - teachers: manage their own classes, see their own classes' results,
 *   edit and delete any lesson;
 * - admins: everything, including every class and result.
 * Self sign-up is switched off in backend.ts: accounts are created by an
 * admin (steps in DEPLOY.md), so nobody can register on their own.
 * https://docs.amplify.aws/nuxt/build-a-backend/auth/set-up-auth/
 */
export const auth = defineAuth({
  loginWith: {
    email: true,
  },
  groups: ['admins', 'teachers'],
});
