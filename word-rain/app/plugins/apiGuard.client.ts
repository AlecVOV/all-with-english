import { ref } from 'vue';
import { Hub } from 'aws-amplify/utils';
import { blockedResponse, createApiGuard, isAppSyncUrl, isSessionExpiredEvent, requestAuthKind, watchApi } from '../utils/apiGuard';
import { expireSession } from '../composables/useTeacher';

/** true once the API refuses this device across the board (kill switch on): see utils/apiGuard.ts */
export const apiDown = ref(false);
const guard = createApiGuard(() => (apiDown.value = true));

/** "Thử lại": let requests through again, from a fresh page */
export function retryApi() {
  guard.reset();
  apiDown.value = false;
  location.reload();
}

export default defineNuxtPlugin(() => {
  // a teacher's (or editor's) session ran out: back to their sign-in page, once
  let expiring = false;
  async function onSessionExpired() {
    if (expiring) return;
    expiring = true;
    try {
      const to = await expireSession();
      if (to && useRoute().path !== to) await navigateTo(to);
    } finally {
      expiring = false;
    }
  }
  const observe = watchApi(guard, () => void onSessionExpired());
  Hub.listen('auth', ({ payload }) => {
    if (isSessionExpiredEvent(payload as { event?: string; data?: unknown })) void onSessionExpired();
  });

  const original = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!isAppSyncUrl(url)) return original(input, init);
    const kind = requestAuthKind(input, init);
    // the kill switch only blocks the identity pool: teachers' calls still go out
    if (guard.tripped && kind !== 'userPool') return blockedResponse();
    const res = await original(input, init);
    observe(kind, res.status);
    return res;
  };
});
