import { ref } from 'vue';
import { useSettings } from './useSettings';

/**
 * Says a word aloud with the browser's own text-to-speech (speechSynthesis):
 * free, offline on most devices, no AWS. Only an English voice is used; if
 * the device has none the word is not spoken and voiceStatus says so, for
 * the page to explain. Follows the sound
 * toggle and its own "VOICE" toggle, and stays quiet in a hidden tab.
 */

interface VoiceLike {
  lang: string;
  name: string;
  default?: boolean;
  localService?: boolean;
}

/** Best English voice: en-US, then en-GB, then any en-*; local voices first. Null if none. */
export function pickEnglishVoice<V extends VoiceLike>(voices: readonly V[]): V | null {
  const english = voices.filter((v) => /^en([-_]|$)/i.test(v.lang));
  if (!english.length) return null;
  const rank = (v: V) => {
    const lang = v.lang.replace('_', '-').toLowerCase();
    const region = lang === 'en-us' ? 0 : lang === 'en-gb' ? 1 : 2;
    return region * 2 + (v.localService === false ? 1 : 0);
  };
  return [...english].sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

function synth(): SpeechSynthesis | null {
  return typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;
}

/**
 * unsupported: no speechSynthesis at all. loading: the voice list is still
 * empty (Android Chrome fills it late, after a `voiceschanged` event).
 * ready: an English voice exists. no-english: voices loaded, none English.
 */
export type VoiceStatus = 'unsupported' | 'loading' | 'ready' | 'no-english';

export function voiceStatusOf(supported: boolean, voices: readonly VoiceLike[]): VoiceStatus {
  if (!supported) return 'unsupported';
  if (!voices.length) return 'loading';
  return pickEnglishVoice(voices) ? 'ready' : 'no-english';
}

const voiceStatus = ref<VoiceStatus>('unsupported');
/** Set when the device tried to speak and failed (no voice, blocked, engine error). */
const speakFailed = ref(false);

function refreshVoices() {
  const s = synth();
  voiceStatus.value = voiceStatusOf(!!s, s?.getVoices() ?? []);
}

// Chrome loads voices asynchronously: asking once early fills the list by the
// time the first word is typed; voiceschanged tells us when it has.
{
  const s = synth();
  if (s) {
    refreshVoices();
    s.addEventListener?.('voiceschanged', refreshVoices);
  }
}

let primed = false;

export function useSpeech() {
  const { soundOn, speakOn, volume } = useSettings();

  /**
   * `force`: speak even with the VOICE toggle off; the listening game needs
   * the words read out. Sound off still means silence.
   */
  function speak(text: string, { force = false, rate = 0.9 }: { force?: boolean; /** 0.7 for "đọc chậm" */ rate?: number } = {}) {
    const s = synth();
    if (!s || !soundOn.value || (!speakOn.value && !force) || volume.value === 0 || document.hidden || !text.trim()) return;
    refreshVoices();
    const voices = s.getVoices();
    const voice = pickEnglishVoice(voices);
    // voices loaded and none is English: say nothing rather than read the
    // word with a Vietnamese voice (the page explains why it is silent)
    if (!voice && voices.length) return;
    const u = new SpeechSynthesisUtterance(text);
    // Android often has an empty list until voiceschanged: asking for en-US
    // still gets its English voice when there is one
    if (voice) u.voice = voice;
    u.lang = voice?.lang.replace('_', '-') ?? 'en-US';
    u.rate = rate;
    u.volume = volume.value;
    u.onerror = (ev) => {
      // 'interrupted'/'canceled' are our own cancel() calls, not failures
      const err = (ev as SpeechSynthesisErrorEvent).error;
      if (err !== 'interrupted' && err !== 'canceled') speakFailed.value = true;
    };
    u.onstart = () => (speakFailed.value = false);
    s.cancel(); // never queue up behind the previous word
    s.speak(u);
  }

  /**
   * Call from a tap or key press: Chrome on Android (and iOS) refuses speech
   * that does not start inside a user gesture until one has. A silent
   * utterance there unlocks it for words spoken later from timers.
   */
  function prime() {
    const s = synth();
    if (!s || primed) return;
    primed = true;
    refreshVoices();
    try {
      const u = new SpeechSynthesisUtterance(' ');
      u.volume = 0;
      u.lang = 'en-US';
      s.speak(u);
    } catch {
      // nothing to unlock
    }
  }

  /** Stop talking (pause, quit, leaving the page). */
  function stop() {
    synth()?.cancel();
  }

  /** Whether the device can speak at all (some browsers fill getVoices() late). */
  function supported() {
    return synth() !== null;
  }

  /** Whether an English voice is available right now (the list can fill in late). */
  function hasEnglishVoice() {
    const s = synth();
    return !!s && pickEnglishVoice(s.getVoices()) !== null;
  }

  return { speak, stop, prime, supported, hasEnglishVoice, voiceStatus, speakFailed };
}
