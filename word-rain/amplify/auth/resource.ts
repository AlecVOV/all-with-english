import { defineAuth } from '@aws-amplify/backend';

/**
 * Students stay guests: no login screen, an anonymous Cognito Identity Pool
 * identity (free). Round 8: anyone may sign in with an email code (no
 * password) to edit lessons; such "editors" belong to no group and get only
 * the rights listed for them in data/resource.ts. Teachers keep signing in
 * with email + password (both factors are on) and belong to a group that an
 * admin gives them (DEPLOY.md):
 * - teachers: own classes and results, review and restore lessons;
 * - admins: everything, including every class and result.
 * Codes are sent through Amazon SES from the verified chilonthon.com domain
 * (set in backend.ts: Amplify's `senders` option would point at the address,
 * not the verified domain). Self sign-up is open (backend.ts).
 * https://docs.amplify.aws/nuxt/build-a-backend/auth/concepts/passwordless/
 */
export const auth = defineAuth({
  loginWith: {
    email: { otpLogin: true },
  },
  groups: ['admins', 'teachers'],
});
