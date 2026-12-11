import { ref, watch } from 'vue';
import { audioGraph } from './useSound';
import { useSettings } from './useSettings';

/**
 * 8-bit background music, synthesized live with the Web Audio API (pulse,
 * triangle and noise voices), so there are no audio files to license or
 * download. Three loops: a calm one for menus, a driving one while words fall
 * and a fast, tense one for the boss fight.
 *
 * A track is 4 bars of 16 steps (16th notes). Each voice is written as one
 * 16-character string per bar (or one string repeated for every bar):
 * - lead: scale degree 1–9, a (10th), b (11th); "-" holds the previous note; "." rest
 * - bass: x = chord root, o = root an octave up, f = fifth; "." rest
 * - arp: 0–2 = chord tone, 3 = root an octave up; "." rest
 * - kick / snare / hat: x = hit; "." rest
 */
export type MusicScene = 'menu' | 'game' | 'boss';

export interface Track {
  bpm: number;
  /** MIDI note of lead degree 1 */
  leadBase: number;
  /** semitones of degrees 1–7 above leadBase */
  scale: readonly number[];
  leadWave: 'pulse' | 'square' | 'triangle';
  /** per bar: MIDI root for the bass */
  bassRoots: readonly number[];
  /** per bar: three MIDI chord tones for the arpeggio */
  chords: readonly (readonly number[])[];
  lead: readonly string[];
  bass: string;
  arp: string;
  kick: string;
  snare: string;
  hat: string;
}

const MINOR = [0, 2, 3, 5, 7, 8, 10];
const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const PHRYGIAN = [0, 1, 3, 5, 7, 8, 10];

export const TRACKS: Record<MusicScene, Track> = {
  // C – Am – F – G, gentle and bouncy
  menu: {
    bpm: 100,
    leadBase: 72,
    scale: MAJOR,
    leadWave: 'triangle',
    bassRoots: [48, 45, 41, 43],
    chords: [
      [60, 64, 67],
      [57, 60, 64],
      [53, 57, 60],
      [55, 59, 62],
    ],
    lead: ['5---3---1---3---', '6---5---3-------', '4---6---8---6---', '5---7---9-----..'],
    bass: 'x.......o.......',
    arp: '0.1.2.3.2.1.0.1.',
    kick: 'x.......x.......',
    snare: '................',
    hat: '....x.......x...',
  },
  // Am – F – C – G, four on the floor
  game: {
    bpm: 138,
    leadBase: 69,
    scale: MINOR,
    leadWave: 'pulse',
    bassRoots: [45, 41, 48, 43],
    chords: [
      [57, 60, 64],
      [53, 57, 60],
      [55, 60, 64],
      [55, 59, 62],
    ],
    lead: ['1.3.5.8-7-5.3.5.', '6.6.8.6.5-3-1...', '3.5.a.9.8-5-3.5.', '7.7.9.7.5-2-7-5-'],
    bass: 'x.x.o.x.x.x.o.x.',
    arp: '0.1.2.1.0.1.2.1.',
    kick: 'x...x...x...x...',
    snare: '....x.......x...',
    hat: '..x...x...x...x.',
  },
  // E phrygian, fast 16th bass: danger
  boss: {
    bpm: 168,
    leadBase: 76,
    scale: PHRYGIAN,
    leadWave: 'square',
    bassRoots: [40, 41, 40, 39],
    chords: [
      [64, 67, 71],
      [65, 69, 72],
      [64, 67, 71],
      [63, 66, 69],
    ],
    lead: ['1.1.2.1.5.4.3.2.', '2.2.3.2.6.5.4.3.', '1.8.7.5.6.5.3.2.', '1-1-7-7-5-5-2---'],
    bass: 'xxoxxxoxxxoxxxox',
    arp: '................',
    kick: 'x..x..x.x..x..x.',
    snare: '....x.......x..x',
    hat: 'x.x.x.x.x.x.x.x.',
  },
};

export const BARS = 4;
export const STEPS_PER_BAR = 16;
export const LOOP_STEPS = BARS * STEPS_PER_BAR;

export type Voice = 'lead' | 'bass' | 'arp' | 'kick' | 'snare' | 'hat';

export interface MusicEvent {
  voice: Voice;
  /** MIDI note (drums: 0) */
  note: number;
  /** length in steps */
  steps: number;
}

const DEGREES = '123456789ab';

function patternChar(pattern: string, step: number): string {
  return pattern[step % STEPS_PER_BAR] ?? '.';
}

/** Every note that starts on a step (0 … LOOP_STEPS-1) of a track. */
export function eventsAt(track: Track, step: number): MusicEvent[] {
  const bar = Math.floor(step / STEPS_PER_BAR) % BARS;
  const i = step % STEPS_PER_BAR;
  const out: MusicEvent[] = [];

  const line = track.lead[bar] ?? '';
  const deg = DEGREES.indexOf(line[i] ?? '.');
  if (deg >= 0) {
    let steps = 1;
    while (line[i + steps] === '-') steps++;
    const note = track.leadBase + track.scale[deg % 7]! + 12 * Math.floor(deg / 7);
    out.push({ voice: 'lead', note, steps });
  }

  const root = track.bassRoots[bar]!;
  const b = patternChar(track.bass, i);
  if (b === 'x' || b === 'o' || b === 'f') out.push({ voice: 'bass', note: root + (b === 'o' ? 12 : b === 'f' ? 7 : 0), steps: 1 });

  const a = patternChar(track.arp, i);
  const chord = track.chords[bar]!;
  if (a >= '0' && a <= '3') out.push({ voice: 'arp', note: a === '3' ? chord[0]! + 12 : chord[Number(a)]!, steps: 1 });

  for (const voice of ['kick', 'snare', 'hat'] as const) {
    if (patternChar(track[voice], i) === 'x') out.push({ voice, note: 0, steps: 1 });
  }
  return out;
}

const midiToFreq = (m: number) => 440 * 2 ** ((m - 69) / 12);

// ---------- playback ----------

/** Music level under the master gain (the sound effects play at 1). */
const MUSIC_LEVEL = 0.55;
const LOOKAHEAD_S = 0.15;
const TIMER_MS = 25;

const scene = ref<MusicScene>('menu');
let started = false;
let timer: ReturnType<typeof setInterval> | null = null;
let musicGain: GainNode | null = null;
let pulseWave: PeriodicWave | null = null;
let noise: AudioBuffer | null = null;
let step = 0;
let nextTime = 0;
let playing: MusicScene | null = null;

/** 25% duty pulse: the thin NES lead sound. */
function makePulse(ctx: AudioContext): PeriodicWave {
  const n = 32;
  const real = new Float32Array(n);
  const imag = new Float32Array(n);
  for (let k = 1; k < n; k++) imag[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * 0.25);
  return ctx.createPeriodicWave(real, imag);
}

function makeNoise(ctx: AudioContext): AudioBuffer {
  const buf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

function envelope(ctx: AudioContext, start: number, end: number, vol: number): GainNode {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, start);
  g.gain.linearRampToValueAtTime(vol, start + 0.005);
  g.gain.setValueAtTime(vol, Math.max(start + 0.005, end - 0.03));
  g.gain.linearRampToValueAtTime(0, end);
  return g;
}

function tone(ctx: AudioContext, out: AudioNode, wave: Track['leadWave'], freq: number, start: number, dur: number, vol: number) {
  const osc = ctx.createOscillator();
  if (wave === 'pulse' && pulseWave) osc.setPeriodicWave(pulseWave);
  else osc.type = wave === 'pulse' ? 'square' : wave;
  osc.frequency.setValueAtTime(freq, start);
  osc.connect(envelope(ctx, start, start + dur, vol)).connect(out);
  osc.start(start);
  osc.stop(start + dur + 0.02);
}

function drum(ctx: AudioContext, out: AudioNode, voice: 'kick' | 'snare' | 'hat', start: number) {
  if (voice === 'kick') {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(150, start);
    osc.frequency.exponentialRampToValueAtTime(40, start + 0.12);
    osc.connect(envelope(ctx, start, start + 0.14, 0.9)).connect(out);
    osc.start(start);
    osc.stop(start + 0.16);
    return;
  }
  if (!noise) return;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const filter = ctx.createBiquadFilter();
  filter.type = 'highpass';
  filter.frequency.value = voice === 'snare' ? 1200 : 7000;
  const dur = voice === 'snare' ? 0.11 : 0.03;
  src.connect(filter).connect(envelope(ctx, start, start + dur, voice === 'snare' ? 0.45 : 0.22)).connect(out);
  src.start(start, Math.random() * 0.3);
  src.stop(start + dur + 0.02);
}

function schedule() {
  const graph = audioGraph();
  if (!graph || !musicGain || graph.ctx.state !== 'running') return;
  const { ctx } = graph;
  const track = TRACKS[scene.value];
  const stepDur = 60 / track.bpm / 4;

  // new scene (or first start, or back from a pause): start its loop now
  if (playing !== scene.value || nextTime < ctx.currentTime) {
    playing = scene.value;
    step = 0;
    nextTime = ctx.currentTime + 0.05;
  }

  while (nextTime < ctx.currentTime + LOOKAHEAD_S) {
    for (const ev of eventsAt(track, step)) {
      if (ev.voice === 'kick' || ev.voice === 'snare' || ev.voice === 'hat') drum(ctx, musicGain, ev.voice, nextTime);
      else if (ev.voice === 'lead') tone(ctx, musicGain, track.leadWave, midiToFreq(ev.note), nextTime, ev.steps * stepDur * 0.92, 0.24);
      else if (ev.voice === 'bass') tone(ctx, musicGain, 'triangle', midiToFreq(ev.note), nextTime, stepDur * 0.9, 0.55);
      else tone(ctx, musicGain, 'pulse', midiToFreq(ev.note), nextTime, stepDur * 0.6, 0.09);
    }
    step = (step + 1) % LOOP_STEPS;
    nextTime += stepDur;
  }
}

function shouldPlay() {
  const { soundOn, musicOn } = useSettings();
  return started && soundOn.value && musicOn.value && !(typeof document !== 'undefined' && document.hidden);
}

/** Start or stop the scheduler to match the settings and the tab's visibility. */
function update() {
  const graph = audioGraph();
  if (!graph) return;
  if (!musicGain) {
    musicGain = graph.ctx.createGain();
    musicGain.gain.value = MUSIC_LEVEL;
    musicGain.connect(graph.master);
    pulseWave = makePulse(graph.ctx);
    noise = makeNoise(graph.ctx);
  }
  if (shouldPlay()) {
    if (!timer) {
      playing = null; // restart the loop cleanly
      timer = setInterval(schedule, TIMER_MS);
      schedule();
    }
  } else if (timer) {
    clearInterval(timer);
    timer = null;
  }
}

if (typeof window !== 'undefined') {
  const { soundOn, musicOn } = useSettings();
  watch([soundOn, musicOn], update);
  document.addEventListener('visibilitychange', update);
}

export function useMusic() {
  return {
    scene,
    /** Call after the audio is unlocked (a user gesture): starts the loop. */
    start() {
      started = true;
      update();
    },
    /** Switch loops; the new one starts at its beginning. */
    setScene(s: MusicScene) {
      scene.value = s;
    },
  };
}
