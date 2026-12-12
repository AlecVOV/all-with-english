/**
 * Writes the landing page's title, description and og:* tags into the
 * static HTML of /gioi-thieu when `nuxt generate` prerenders it (the app is
 * ssr: false, so the page's own useSeoMeta only runs in the browser, too
 * late for Zalo/Facebook). See app/utils/landing.ts.
 */
import { LANDING_PATH, withLandingHead } from '../../app/utils/landing';

export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('render:html', (html, { event }) => {
    const path = (event.path || '').split('?')[0]!.replace(/\/+$/, '');
    if (path !== LANDING_PATH) return;
    const siteUrl = String(useRuntimeConfig().public.siteUrl || '');
    html.head = [withLandingHead(html.head.join('\n'), siteUrl)];
  });
});
