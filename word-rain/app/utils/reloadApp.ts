/**
 * Reload past the offline cache (service worker + Cache Storage), so the
 * newest build is what opens. Used when the app is older than a battle
 * (battleNeedsUpdate) or than the server's checks (AppOutdated).
 */
export async function reloadFresh() {
  try {
    const regs = (await navigator.serviceWorker?.getRegistrations()) ?? [];
    await Promise.all(regs.map((r) => r.update().catch(() => {})));
    const names = (await caches?.keys()) ?? [];
    await Promise.all(names.map((n) => caches.delete(n)));
  } catch {
    // reload anyway
  }
  location.reload();
}
