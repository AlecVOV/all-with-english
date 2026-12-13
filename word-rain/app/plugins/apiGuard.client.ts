import { ref } from 'vue';
import { blockedResponse, createApiGuard, isAppSyncUrl } from '../utils/apiGuard';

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
  const original = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!isAppSyncUrl(url)) return original(input, init);
    if (guard.tripped) return blockedResponse();
    const res = await original(input, init);
    guard.record(res.status);
    return res;
  };
});
