import { watch } from 'vue';
import { useSettings } from './useSettings';

/**
 * 8-bit sound effects synthesized with the Web Audio API (square/triangle
 * oscillators) — no audio files to license or download.
 *
 * Browsers only let an AudioContext start after a user gesture, so the
 * context is created lazily by unlock(), which app.vue calls on the first
 * pointerdown/keydown. Until then every effect is a silent no-op.
 */

// Classroom-friendly: quiet master volume, scaled by the player's volume slider.
const MASTER_VOLUME = 0.12;

let ctx: AudioContext | null = null;
let master: GainNode | null = null;

function unlock() {
  if (typeof window === 'undefined') return;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return;
  if (!ctx) {
    ctx = new Ctor();
    master = ctx.createGain();
    master.gain.value = MASTER_VOLUME * useSettings().volume.value;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') void ctx.resume();
}

/** The shared audio graph for the background music (null until unlock()). */
export function audioGraph(): { ctx: AudioContext; master: GainNode } | null {
  return ctx && master ? { ctx, master } : null;
}

interface Note {
  freq: number;
  /** seconds after the effect starts */
  at: number;
  dur: number;
  type?: OscillatorType;
  vol?: number;
  /** glide to this frequency over the note */
  slideTo?: number;
}

function play(notes: Note[]) {
  const { soundOn } = useSettings();
  if (!soundOn.value || !ctx || !master || ctx.state !== 'running') return;
  const now = ctx.currentTime + 0.01;
  for (const n of notes) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const start = now + n.at;
    const end = start + n.dur;
    osc.type = n.type ?? 'square';
    osc.frequency.setValueAtTime(n.freq, start);
    if (n.slideTo) osc.frequency.linearRampToValueAtTime(n.slideTo, end);
    // short attack/release so notes don't click
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(n.vol ?? 1, start + 0.005);
    gain.gain.setValueAtTime(n.vol ?? 1, Math.max(start + 0.005, end - 0.02));
    gain.gain.linearRampToValueAtTime(0, end);
    osc.connect(gain).connect(master);
    osc.start(start);
    osc.stop(end + 0.02);
  }
}

watch(useSettings().volume, (v) => {
  if (master) master.gain.value = MASTER_VOLUME * v;
});

const sounds = {
  /** a key typed in the answer box */
  key: () => play([{ freq: 1200, at: 0, dur: 0.018, vol: 0.18 }]),
  /** correct word */
  hit: () =>
    play([
      { freq: 660, at: 0, dur: 0.05, vol: 0.5 },
      { freq: 880, at: 0.05, dur: 0.05, vol: 0.5 },
      { freq: 1320, at: 0.1, dur: 0.08, vol: 0.45 },
    ]),
  /** the cannon fires at the word just typed */
  shoot: () =>
    play([
      { freq: 1500, at: 0, dur: 0.1, vol: 0.35, slideTo: 300 },
      { freq: 90, at: 0, dur: 0.06, type: 'triangle', vol: 0.9 },
    ]),
  /** submitted text matched nothing */
  wrong: () => play([{ freq: 180, at: 0, dur: 0.16, vol: 0.45, slideTo: 120 }]),
  /** a word reached the ground */
  miss: () => play([{ freq: 440, at: 0, dur: 0.28, type: 'triangle', vol: 0.9, slideTo: 90 }]),
  /** round starts */
  start: () =>
    play([
      { freq: 392, at: 0, dur: 0.08, vol: 0.45 },
      { freq: 523, at: 0.09, dur: 0.08, vol: 0.45 },
      { freq: 659, at: 0.18, dur: 0.08, vol: 0.45 },
      { freq: 784, at: 0.27, dur: 0.16, vol: 0.45 },
    ]),
  /** every word cleared */
  clear: () =>
    play([
      { freq: 523, at: 0, dur: 0.1, vol: 0.45 },
      { freq: 659, at: 0.1, dur: 0.1, vol: 0.45 },
      { freq: 784, at: 0.2, dur: 0.1, vol: 0.45 },
      { freq: 1047, at: 0.3, dur: 0.12, vol: 0.45 },
      { freq: 784, at: 0.44, dur: 0.08, vol: 0.4 },
      { freq: 1047, at: 0.54, dur: 0.35, vol: 0.45 },
      { freq: 262, at: 0.54, dur: 0.35, type: 'triangle', vol: 0.8 },
    ]),
  /** combo multiplier went up (x2, x3) */
  combo: () =>
    play([
      { freq: 784, at: 0, dur: 0.06, vol: 0.4 },
      { freq: 1047, at: 0.06, dur: 0.06, vol: 0.4 },
      { freq: 1568, at: 0.12, dur: 0.1, vol: 0.35 },
    ]),
  /** small UI blip (toggles, flips) */
  blip: () => play([{ freq: 990, at: 0, dur: 0.04, vol: 0.3 }]),
  /** PRESS START on the loading screen: arcade coin */
  coin: () =>
    play([
      { freq: 988, at: 0, dur: 0.07, vol: 0.45 },
      { freq: 1319, at: 0.07, dur: 0.3, vol: 0.45 },
    ]),
  /** one cell of the loading bar; the pitch climbs with the cell number */
  load: (cell = 0) => play([{ freq: 330 + cell * 33, at: 0, dur: 0.03, vol: 0.22 }]),
  /** loading done */
  ready: () =>
    play([
      { freq: 784, at: 0, dur: 0.07, vol: 0.4 },
      { freq: 988, at: 0.07, dur: 0.07, vol: 0.4 },
      { freq: 1175, at: 0.14, dur: 0.07, vol: 0.4 },
      { freq: 1568, at: 0.21, dur: 0.25, vol: 0.4 },
      { freq: 392, at: 0.21, dur: 0.25, type: 'triangle', vol: 0.8 },
    ]),
  /** the boss drops in: low growl sliding down, then a warning siren */
  bossAppear: () =>
    play([
      { freq: 220, at: 0, dur: 0.5, type: 'triangle', vol: 0.9, slideTo: 55 },
      { freq: 110, at: 0, dur: 0.5, vol: 0.25, slideTo: 40 },
      { freq: 880, at: 0.55, dur: 0.12, vol: 0.3 },
      { freq: 660, at: 0.68, dur: 0.12, vol: 0.3 },
      { freq: 880, at: 0.81, dur: 0.12, vol: 0.3 },
      { freq: 660, at: 0.94, dur: 0.12, vol: 0.3 },
    ]),
  /** the boss takes a hit */
  bossHit: () =>
    play([
      { freq: 150, at: 0, dur: 0.12, type: 'triangle', vol: 0.9, slideTo: 60 },
      { freq: 1800, at: 0, dur: 0.08, vol: 0.25, slideTo: 400 },
    ]),
  /** a golden word's power-up went off */
  power: (type: 'freeze' | 'double' | 'life' | 'bomb') =>
    play(
      type === 'freeze'
        ? [
            { freq: 2093, at: 0, dur: 0.06, vol: 0.3 },
            { freq: 1568, at: 0.06, dur: 0.06, vol: 0.3 },
            { freq: 1175, at: 0.12, dur: 0.06, vol: 0.3 },
            { freq: 784, at: 0.18, dur: 0.3, type: 'triangle', vol: 0.7 },
          ]
        : type === 'double'
          ? [
              { freq: 523, at: 0, dur: 0.06, vol: 0.4 },
              { freq: 1047, at: 0.06, dur: 0.06, vol: 0.4 },
              { freq: 523, at: 0.12, dur: 0.06, vol: 0.4 },
              { freq: 1047, at: 0.18, dur: 0.18, vol: 0.4 },
            ]
          : type === 'life'
            ? [
                { freq: 659, at: 0, dur: 0.08, vol: 0.4 },
                { freq: 784, at: 0.08, dur: 0.08, vol: 0.4 },
                { freq: 1319, at: 0.16, dur: 0.08, vol: 0.4 },
                { freq: 1047, at: 0.24, dur: 0.08, vol: 0.4 },
                { freq: 1175, at: 0.32, dur: 0.08, vol: 0.4 },
                { freq: 1568, at: 0.4, dur: 0.2, vol: 0.4 },
              ]
            : [
                { freq: 120, at: 0, dur: 0.5, type: 'triangle', vol: 1, slideTo: 30 },
                { freq: 600, at: 0, dur: 0.25, vol: 0.3, slideTo: 60 },
              ],
    ),
  /** last seconds on the boss clock */
  tick: () => play([{ freq: 1760, at: 0, dur: 0.03, vol: 0.25 }]),
  /** time ran out: the boss strikes back and escapes */
  bossLose: () =>
    play([
      { freq: 392, at: 0, dur: 0.18, vol: 0.4 },
      { freq: 330, at: 0.2, dur: 0.18, vol: 0.4 },
      { freq: 262, at: 0.4, dur: 0.18, vol: 0.4 },
      { freq: 196, at: 0.6, dur: 0.5, type: 'triangle', vol: 0.9, slideTo: 80 },
    ]),
  /** boss defeated */
  bossWin: () =>
    play([
      { freq: 523, at: 0, dur: 0.08, vol: 0.45 },
      { freq: 523, at: 0.09, dur: 0.08, vol: 0.45 },
      { freq: 523, at: 0.18, dur: 0.08, vol: 0.45 },
      { freq: 784, at: 0.28, dur: 0.24, vol: 0.45 },
      { freq: 698, at: 0.54, dur: 0.1, vol: 0.45 },
      { freq: 784, at: 0.66, dur: 0.1, vol: 0.45 },
      { freq: 1047, at: 0.78, dur: 0.5, vol: 0.45 },
      { freq: 262, at: 0.78, dur: 0.5, type: 'triangle', vol: 0.8 },
    ]),
};

export type SoundName = keyof typeof sounds;

/** A theme's short tune ([Hz, seconds] pairs, played back to back), e.g. Noel's bell on a correct word. */
function motif(notes: Array<[number, number]>) {
  let at = 0;
  play(
    notes.map(([freq, dur]) => {
      const n = { freq, at, dur, type: 'triangle' as OscillatorType, vol: 0.5 };
      at += dur;
      return n;
    }),
  );
}

export function useSound() {
  return { unlock, motif, ...sounds };
}
