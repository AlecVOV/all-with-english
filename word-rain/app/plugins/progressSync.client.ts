/**
 * Round 10: keep a signed-in student's progress on their account
 * (useProgressSync). Runs after amplify.client.ts (plugins load in name
 * order). Signed out, it only watches: nothing is sent.
 */
import { startProgressSync } from '../composables/useProgressSync';

export default defineNuxtPlugin(() => {
  startProgressSync();
});
