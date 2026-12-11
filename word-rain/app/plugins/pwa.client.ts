/**
 * Install support: register the service worker (production builds only, so
 * `npm run dev` never serves stale files) and keep the browser's install
 * prompt for the "Cài app" button.
 */
import { ref } from 'vue';

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export const installPrompt = ref<InstallPromptEvent | null>(null);

export default defineNuxtPlugin(() => {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installPrompt.value = e as InstallPromptEvent;
  });
  window.addEventListener('appinstalled', () => (installPrompt.value = null));
  if (!import.meta.dev && 'serviceWorker' in navigator) {
    const register = () =>
      navigator.serviceWorker.register('/sw.js').catch(() => {
        // no offline support; the app still works online
      });
    if (document.readyState === 'complete') void register();
    else window.addEventListener('load', () => void register());
  }
});
