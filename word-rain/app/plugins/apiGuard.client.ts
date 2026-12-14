import { ref } from 'vue';
import { Hub } from 'aws-amplify/utils';
import { blockedResponse, createApiGuard, inspectApiErrors, isAppSyncUrl, isSessionExpiredEvent, requestAuthKind, watchApi } from '../utils/apiGuard';
import { noteServerTime } from '../utils/serverClock';
import { expireSession } from '../composables/useTeacher';

/** true once the API refuses this device across the board (kill switch on): see utils/apiGuard.ts */
export const apiDown = ref(false);
/** the server answered AppOutdated: this app is older than its checks (ApiNotice.vue) */
export const appOutdated = ref(false);
/** the server answered ClockSkew: this device's clock is off (ApiNotice.vue) */
export const clockSkewSeen = ref(false);
const guard = createApiGuard(() => (apiDown.value = true));

/** "Thử lại": let requests through again, from a fresh page */
export function retryApi() {
  guard.reset();
  apiDown.value = false;
  location.reload();
}

/** error answers are small; a long list of lessons is not read twice */
const INSPECT_MAX_BYTES = 32_768;

/** Look into an AppSync answer for ClockSkew / AppOutdated (the guards' errorType). */
async function inspect(res: Response) {
  const len = Number(res.headers.get('content-length') ?? '0');
  if (len > INSPECT_MAX_BYTES) return;
  try {
    const text = await res.clone().text();
    if (!text.includes('"errorType"')) return;
    const seen = inspectApiErrors(JSON.parse(text));
    if (seen.clockSkew) {
      clockSkewSeen.value = true;
      // the caller sends once more with corrected times (serverClock.ts)
      noteServerTime(seen.serverNow, true);
    }
    if (seen.outdated) appOutdated.value = true;
  } catch {
    // not JSON: nothing to learn
  }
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
    // before the caller sees the answer, so a retry already has the server's time
    if (res.ok) await inspect(res);
    return res;
  };
});
