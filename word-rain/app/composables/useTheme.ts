import { computed, ref, watch } from 'vue';
import { DEFAULT_THEME, isThemeId, THEME_IDS, THEMES, type ThemeId } from '../themes';
import { browserStore, readJson, writeJson, type Store } from '../utils/localStore';

/**
 * The chosen theme, kept in this browser only (localStorage, no AWS) like
 * useSettings. Applied as data-theme on <html>, which switches the CSS token
 * set, and as <meta name="theme-color">. Arcade is the default: someone who
 * never picked a theme sees the app as before.
 */
const THEME_KEY = 'wordrain:theme';
const TRIED_KEY = 'wordrain:themes-tried';

export function loadTheme(store: Store | null): ThemeId {
  try {
    const v = store?.getItem(THEME_KEY);
    return isThemeId(v) ? v : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

/** Themes this browser has used at least once (for the "try every theme" badge). */
export function loadTried(store: Store | null): ThemeId[] {
  const v = readJson<unknown>(store, TRIED_KEY, []);
  return Array.isArray(v) ? v.filter(isThemeId) : [];
}

export function rememberTried(store: Store | null, id: ThemeId): ThemeId[] {
  const tried = loadTried(store);
  if (tried.includes(id)) return tried;
  const next = THEME_IDS.filter((t) => t === id || tried.includes(t));
  writeJson(store, TRIED_KEY, next);
  return next;
}

const hasWindow = typeof window !== 'undefined';
const theme = ref<ThemeId>(hasWindow ? loadTheme(browserStore()) : DEFAULT_THEME);
const tried = ref<ThemeId[]>(hasWindow ? loadTried(browserStore()) : []);
/** the theme picker dialog (app.vue renders it once) */
const pickerOpen = ref(false);

function apply(id: ThemeId) {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = id;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', THEMES[id].themeColor);
}

if (hasWindow) {
  apply(theme.value);
  tried.value = rememberTried(browserStore(), theme.value);
  watch(theme, (id) => {
    apply(id);
    try {
      localStorage.setItem(THEME_KEY, id);
    } catch {
      // storage unavailable: the theme lasts until the tab closes
    }
    tried.value = rememberTried(browserStore(), id);
  });
}

export function useTheme() {
  return {
    theme,
    def: computed(() => THEMES[theme.value]),
    tried,
    pickerOpen,
    setTheme(id: ThemeId) {
      theme.value = id;
    },
    /**
     * Show a theme without saving it (the landing page's "try a theme");
     * null goes back to the saved one.
     */
    preview(id: ThemeId | null) {
      apply(id ?? theme.value);
    },
  };
}
