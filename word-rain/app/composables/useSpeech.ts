import { useSettings } from './useSettings';

/**
 * Says a word aloud with the browser's own text-to-speech (speechSynthesis):
 * free, offline on most devices, no AWS. Only an English voice is used; if
 * the device has none the word is simply not spoken. Follows the sound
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

// Chrome loads voices asynchronously: asking once early fills the list by the
// time the first word is typed.
synth()?.getVoices();

export function useSpeech() {
  const { soundOn, speakOn, volume } = useSettings();

  /**
   * `force`: speak even with the VOICE toggle off; the listening game needs
   * the words read out. Sound off still means silence.
   */
  function speak(text: string, { force = false }: { force?: boolean } = {}) {
    const s = synth();
    if (!s || !soundOn.value || (!speakOn.value && !force) || volume.value === 0 || document.hidden || !text.trim()) return;
    const voice = pickEnglishVoice(s.getVoices());
    if (!voice) return;
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = 0.9;
    u.volume = volume.value;
    s.cancel(); // never queue up behind the previous word
    s.speak(u);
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

  return { speak, stop, supported, hasEnglishVoice };
}
