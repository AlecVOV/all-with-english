<script setup lang="ts">
/**
 * The phone's answer area for one battle question: type the word, pick one
 * of four (big buttons), or Đúng / Sai. One answer per question: the parent
 * disables it once sent. The text field itself is never disabled (that
 * closes a phone keyboard); sendTyped() ignores it while `disabled`.
 */
import { nextTick, onMounted, ref } from 'vue';
import type { BattleQuestion } from '../utils/battle';
import { isLongTerm, optionsLayout } from '../utils/fitText';

const props = defineProps<{ q: BattleQuestion; disabled?: boolean }>();
/** long options: one column, every button as tall as the tallest (round 11 long-word fix) */
const layout = optionsLayout(props.q.options);
const emit = defineEmits<{ answer: [value: string | boolean] }>();

const typed = ref('');
const inputRef = ref<{ focus: () => void; commit: () => string } | null>(null);
const typing = ['type', 'scramble', 'listen', 'wordform'].includes(props.q.kind);

function sendTyped() {
  // read the field itself: a phone keyboard may still be composing the word
  const value = inputRef.value?.commit() ?? typed.value;
  if (props.disabled || !value.trim()) return;
  emit('answer', value);
}

onMounted(() => typing && nextTick(() => inputRef.value?.focus()));
</script>

<template>
  <form v-if="typing" class="type" @submit.prevent="sendTyped">
    <PixelInput
      ref="inputRef"
      v-model="typed"
      size="lg"
      class="type-input"
      autocomplete="off"
      autocapitalize="off"
      autocorrect="off"
      spellcheck="false"
      enterkeyhint="send"
      :aria-disabled="disabled || undefined"
      aria-label="Gõ từ tiếng Anh"
      placeholder="Gõ từ tiếng Anh..."
    />
    <PixelButton type="submit" variant="primary" size="lg" :disabled="disabled" @pointerdown.prevent>Bắn!</PixelButton>
  </form>

  <div v-else-if="q.kind === 'truefalse'" class="tf" role="group" aria-label="Đúng hay sai">
    <PixelButton variant="success" size="lg" class="big-btn" :disabled="disabled" @click="emit('answer', true)">✓ Đúng</PixelButton>
    <PixelButton variant="danger" size="lg" class="big-btn" :disabled="disabled" @click="emit('answer', false)">✗ Sai</PixelButton>
  </div>

  <div v-else class="choices" :class="{ 'one-col': layout.columns === 1, small: layout.small }" role="group" aria-label="Chọn một đáp án">
    <PixelButton
      v-for="(opt, i) in q.options"
      :key="i"
      variant="secondary"
      size="lg"
      class="big-btn choice"
      :disabled="disabled"
      @click="emit('answer', opt)"
    >
      <span class="key font-arcade" aria-hidden="true">{{ 'ABCD'[i] }}</span>
      <!-- the wrapper is the width v-fit-text measures: the button minus the A/B/C/D key -->
      <span class="opt-wrap"><span v-fit-text="{ min: 12 }" class="opt" :class="{ en: q.kind === 'choice-word', long: q.kind === 'choice-word' && isLongTerm(opt) }">{{ opt }}</span></span>
    </PixelButton>
  </div>
</template>

<style scoped>
.type {
  display: flex;
  gap: var(--sp-2);
  align-self: stretch;
}
.type-input {
  flex: 1;
}
.tf,
.choices {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  grid-auto-rows: 1fr;
  gap: var(--sp-3);
  align-self: stretch;
}
.tf > *,
.choices > * {
  /* a grid item never grows past its column (a long word wraps or shrinks instead) */
  min-width: 0;
}
/* a long English option in the narrower pixel font (as in the prompt) */
.opt-wrap {
  flex: 1 1 auto;
  min-width: 0;
}
.opt.en.long {
  font-family: var(--font-pixel);
  font-size: var(--fs-xl);
}
.choices.one-col {
  grid-template-columns: minmax(0, 1fr);
}
.choices.small .opt {
  font-size: var(--fs-md);
}
.big-btn {
  min-height: 64px;
}
.choices .choice {
  justify-content: flex-start;
  gap: var(--sp-3);
  text-align: left;
}
.key {
  flex: none;
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  background: var(--color-shadow);
  color: var(--color-on-shadow);
  font-size: var(--fs-arcade-sm);
}
.opt {
  min-width: 0;
  overflow-wrap: normal;
  white-space: normal;
  line-height: 1.1;
}
@media (max-width: 420px) {
  .choices {
    grid-template-columns: 1fr;
  }
}
</style>
