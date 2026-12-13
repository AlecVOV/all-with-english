// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  ssr: false,
  runtimeConfig: {
    public: {
      // absolute links in the landing page's share tags (og:url, og:image);
      // NUXT_PUBLIC_SITE_URL overrides it. Share tags always use this domain,
      // even when the page is opened on the old main.d2eu1mn2ux8xtn.amplifyapp.com
      siteUrl: 'https://word-rain.chilonthon.com',
    },
  },
  nitro: {
    // /gioi-thieu gets its own static HTML with the share tags
    // (server/plugins/landing-meta.ts); Amplify must serve it (custom-rules.json)
    prerender: { routes: ['/gioi-thieu'] },
  },
  // Fonts are self-hosted from @fontsource (no Google Fonts CDN at runtime).
  // VT323 ships latin + latin-ext + vietnamese faces split by unicode-range,
  // so a browser only downloads the subsets a page actually uses.
  css: [
    '@fontsource/vt323/400.css',
    '@fontsource/press-start-2p/latin-400.css',
    '~/assets/css/pixel.css',
    // themes: token sets + decoration (Arcade is the default)
    '~/assets/css/themes/arcade.css',
    '~/assets/css/themes/noel.css',
    '~/assets/css/themes/tet.css',
    '~/assets/css/themes/halloween.css',
    '~/assets/css/themes/valentine.css',
    '~/assets/css/themes/trungthu.css',
    '~/assets/css/themes/sakura.css',
    '~/assets/css/themes/summer.css',
    '~/assets/css/themes/school.css',
    '~/assets/css/themes/music.css',
    '~/assets/css/themes/sports.css',
    '~/assets/css/themes/myth.css',
    '~/assets/css/theme-deco/noel.css',
    '~/assets/css/theme-deco/tet.css',
    '~/assets/css/theme-deco/halloween.css',
    '~/assets/css/theme-deco/valentine.css',
    '~/assets/css/theme-deco/trungthu.css',
    '~/assets/css/theme-deco/sakura.css',
    '~/assets/css/theme-deco/summer.css',
    '~/assets/css/theme-deco/school.css',
    '~/assets/css/theme-deco/music.css',
    '~/assets/css/theme-deco/sports.css',
    '~/assets/css/theme-deco/myth.css',
  ],
  app: {
    head: {
      title: 'Word Rain',
      htmlAttrs: { lang: 'vi' },
      meta: [
        // resizes-content: on Android the on-screen keyboard shrinks the
        // layout, so the game field (sized in dvh) stays above the keyboard.
        { name: 'viewport', content: 'width=device-width, initial-scale=1, interactive-widget=resizes-content' },
        { name: 'theme-color', content: '#171b36' },
        { name: 'description', content: 'Game từ vựng tiếng Anh: từ rơi, đánh boss, ghép cặp, điền chữ, flashcard.' },
        // installed on iPhone/iPad: full screen, dark status bar
        { name: 'apple-mobile-web-app-capable', content: 'yes' },
        { name: 'mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-status-bar-style', content: 'black-translucent' },
        { name: 'apple-mobile-web-app-title', content: 'Word Rain' },
      ],
      link: [
        { rel: 'manifest', href: '/manifest.json' },
        { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
        { rel: 'icon', type: 'image/png', sizes: '192x192', href: '/icon-192.png' },
      ],
    },
  },
})
