import { ref, watch } from 'vue';

/**
 * Player preferences kept in localStorage (client-only app, no AWS writes).
 * Module-level refs so every component shares the same state.
 */
const SOUND_KEY = 'wordrain:sound';
const FX_KEY = 'wordrain:fx';
const SPEAK_KEY = 'wordrain:speak';
const VOLUME_KEY = 'wordrain:volume';
const MUSIC_KEY = 'wordrain:music';

/** Stored volume → 0–1, rounded to 0.05; anything unreadable → 1 (full, i.e. the quiet built-in level). */
export function parseVolume(raw: string | null): number {
  const n = raw === null || raw.trim() === '' ? NaN : Number(raw);
  if (!Number.isFinite(n)) return 1;
  return Math.round(Math.min(1, Math.max(0, n)) * 20) / 20;
}

function loadVolume(): number {
  try {
    return parseVolume(localStorage.getItem(VOLUME_KEY));
  } catch {
    return 1;
  }
}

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
/** 8-bit background music, on by default (still silent while soundOn is off). */
const musicOn = ref(hasWindow ? load(MUSIC_KEY, true) : true);
/** 0–1, scales every sound effect and the spoken words. */
const volume = ref(hasWindow ? loadVolume() : 1);

function applyFxClass(on: boolean) {
  if (typeof document !== 'undefined') document.documentElement.classList.toggle('fx-off', !on);
}

if (hasWindow) {
  applyFxClass(fxOn.value);
  watch(soundOn, (v) => save(SOUND_KEY, v));
  watch(speakOn, (v) => save(SPEAK_KEY, v));
  watch(musicOn, (v) => save(MUSIC_KEY, v));
  watch(volume, (v) => {
    try {
      localStorage.setItem(VOLUME_KEY, String(v));
    } catch {
      // ignore — persistence is a convenience
    }
  });
  watch(fxOn, (v) => {
    save(FX_KEY, v);
    applyFxClass(v);
  });
}

export function useSettings() {
  return { soundOn, fxOn, speakOn, musicOn, volume };
}

/** Read the settings again (the account sync just wrote other values on this device). */
export function reloadSettings() {
  if (!hasWindow) return;
  soundOn.value = load(SOUND_KEY, true);
  fxOn.value = load(FX_KEY, true);
  speakOn.value = load(SPEAK_KEY, true);
  musicOn.value = load(MUSIC_KEY, true);
  volume.value = loadVolume();
}
