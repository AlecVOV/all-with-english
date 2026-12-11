// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  ssr: false,
  // Fonts are self-hosted from @fontsource (no Google Fonts CDN at runtime).
  // VT323 ships latin + latin-ext + vietnamese faces split by unicode-range,
  // so a browser only downloads the subsets a page actually uses.
  css: [
    '@fontsource/vt323/400.css',
    '@fontsource/press-start-2p/latin-400.css',
    '~/assets/css/pixel.css',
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
