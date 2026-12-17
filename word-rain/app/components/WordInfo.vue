<script setup lang="ts">
/** IPA, recorded pronunciation and an example for a word (dictionaryapi.dev, then Wiktionary / Datamuse for a definition; cached). */
import { onBeforeUnmount, ref, watch } from 'vue';
import { lookupWord, type WordInfo } from '../utils/dictionary';
import { browserStore } from '../utils/localStore';
import { posShort } from '../utils/wordLine';

const props = defineProps<{ term: string; /** the lesson's part of speech, shown first (round 11) */ pos?: string | null }>();
const info = ref<WordInfo | null>(null);
const loading = ref(false);
const { soundOn, volume } = useSettings();
const speech = useSpeech();
let asked = 0;
let audio: HTMLAudioElement | null = null;

watch(
  () => props.term,
  async (term) => {
    const mine = ++asked;
    info.value = null;
    if (!term) return;
    loading.value = true;
    const found = await lookupWord(browserStore(), term);
    if (mine !== asked) return; // the card changed meanwhile
    info.value = found;
    loading.value = false;
  },
  { immediate: true },
);

/** Recorded voice if the dictionary has one, otherwise the device's voice. */
function listen() {
  if (!soundOn.value) return;
  if (info.value?.audio) {
    audio?.pause();
    audio = new Audio(info.value.audio);
    audio.volume = volume.value;
    void audio.play().catch(() => speech.speak(props.term, { force: true }));
  } else speech.speak(props.term, { force: true });
}

onBeforeUnmount(() => audio?.pause());
</script>

<template>
  <div class="word-info" @click.stop>
    <button type="button" class="say px-surface" :disabled="!soundOn" :title="soundOn ? 'Nghe phát âm' : 'Đang tắt âm thanh'" @click="listen">
      <svg viewBox="0 0 16 16" width="20" height="20" aria-hidden="true" shape-rendering="crispEdges">
        <path fill="currentColor" d="M1 6h3v4H1zM4 5h2v6H4zM6 3h2v10H6zM8 1h2v14H8zM12 5h1v6h-1zM14 3h1v10h-1z" />
      </svg>
      <span>Nghe</span>
    </button>
    <p v-if="pos" class="pos-tag">{{ posShort(pos) }} {{ pos }}</p>
    <p v-if="info?.ipa" class="ipa" :aria-label="`Phiên âm ${info.ipa}`">{{ info.ipa }}</p>
    <p v-else-if="loading" class="muted">…</p>
    <p v-if="info?.example" class="example"><span class="label">Ví dụ:</span> <span class="font-read">{{ info.example }}</span></p>
    <p v-else-if="info?.definition" class="example"><span class="label">Định nghĩa:</span> <span class="font-read">{{ info.definition }}</span></p>
  </div>
</template>

<style scoped>
.word-info {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: var(--sp-2) var(--sp-4);
  width: 100%;
  max-width: 440px;
  text-align: center;
}
.say {
  display: inline-flex;
  align-items: center;
  gap: var(--sp-2);
  min-height: 40px;
  padding: 0 var(--sp-3);
  background: var(--color-surface);
  color: var(--color-info);
  border: var(--border) solid var(--color-info);
  box-shadow: var(--shadow);
  font: inherit;
  cursor: pointer;
}
.say:disabled {
  color: var(--color-text-muted);
  border-color: var(--color-border-dim);
  cursor: not-allowed;
}
.say:active:not(:disabled) {
  transform: translate(4px, 4px);
  box-shadow: none;
}
.ipa {
  color: var(--color-highlight);
  font-family: var(--font-read);
  font-size: var(--fs-read);
  font-size: 20px;
}
.example {
  flex-basis: 100%;
  color: var(--color-text-muted);
  font-size: var(--fs-sm);
}
.example .font-read {
  font-size: var(--fs-read);
  color: var(--color-text);
}
.label {
  color: var(--color-text-muted);
}
.muted {
  color: var(--color-text-muted);
}
/* part of speech, round 11 */
.pos-tag {
  display: inline-block;
  margin-left: var(--sp-1);
  color: var(--color-info);
  font-family: var(--font-pixel);
  font-size: var(--fs-sm);
  letter-spacing: 0;
  text-transform: none;
  white-space: nowrap;
}
</style>
