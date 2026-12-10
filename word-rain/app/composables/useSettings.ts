import { ref, watch } from 'vue';

/**
 * Player preferences kept in localStorage (client-only app, no AWS writes).
 * Module-level refs so every component shares the same state.
 */
const SOUND_KEY = 'wordrain:sound';
const FX_KEY = 'wordrain:fx';
const SPEAK_KEY = 'wordrain:speak';

function load(key: string, fallback: boolean): boolean {
  try {
    const v = localStorage.getItem(key);
    if (v === 'on') return true;
    if (v === 'off') return false;
  } catch {
    // storage unavailable (private mode) — use the default
  }
  return fallback;
}

function save(key: string, value: boolean) {
  try {
    localStorage.setItem(key, value ? 'on' : 'off');
  } catch {
    // ignore — persistence is a convenience
  }
}

const hasWindow = typeof window !== 'undefined';

/** 8-bit sound effects, on by default. */
const soundOn = ref(hasWindow ? load(SOUND_KEY, true) : true);
/** CRT scanlines, moving pixel-rain background and blinking text. */
const fxOn = ref(hasWindow ? load(FX_KEY, true) : true);
/** Say each correctly typed word aloud (only while sound is on too). */
const speakOn = ref(hasWindow ? load(SPEAK_KEY, true) : true);

function applyFxClass(on: boolean) {
  if (typeof document !== 'undefined') document.documentElement.classList.toggle('fx-off', !on);
}

if (hasWindow) {
  applyFxClass(fxOn.value);
  watch(soundOn, (v) => save(SOUND_KEY, v));
  watch(speakOn, (v) => save(SPEAK_KEY, v));
  watch(fxOn, (v) => {
    save(FX_KEY, v);
    applyFxClass(v);
  });
}

export function useSettings() {
  return { soundOn, fxOn, speakOn };
}
