<script setup lang="ts">
/**
 * Pixel-framed text field. `multiline` renders a textarea; `readable` switches
 * to the system font for long typing (bulk word lists), where a pixel font is
 * tiring to read. Extra attributes (placeholder, autocapitalize, aria-*, …)
 * go to the input element itself, not the wrapper.
 *
 * Not v-model on the element: Vue's v-model ignores input events while an IME
 * is composing, and Samsung Keyboard (Gboard too, with suggestions on)
 * composes plain Latin words, so the model stayed empty until a space or
 * Enter. The model follows every input event instead (inputModel.ts), and
 * submit handlers call commit() to read the field itself.
 */
import { computed, ref, useAttrs, useId } from 'vue';
import { inputValue } from '../utils/inputModel';

defineOptions({ inheritAttrs: false });

const model = defineModel<string>({ default: '' });

withDefaults(
  defineProps<{
    label?: string;
    hint?: string;
    multiline?: boolean;
    readable?: boolean;
    rows?: number;
    size?: 'md' | 'lg';
  }>(),
  { label: undefined, hint: undefined, multiline: false, readable: false, rows: 8, size: 'md' },
);

const id = useId();
// class/style size the field as a whole; everything else belongs to the control.
const attrs = useAttrs();
const rootAttrs = computed(() => ({ class: attrs.class, style: attrs.style }));
const controlAttrs = computed(() => {
  const { class: _c, style: _s, ...rest } = attrs;
  return rest;
});
const el = ref<HTMLInputElement | HTMLTextAreaElement | null>(null);

function sync(e: Event) {
  const v = inputValue(e);
  if (v !== null && v !== model.value) model.value = v;
}

/** The text in the field right now (read from the element), copied into the model. */
function commit(): string {
  const v = el.value ? el.value.value : model.value;
  if (v !== model.value) model.value = v;
  return v;
}

defineExpose({
  // preventScroll: the game keeps its own layout in view (no jump on every refocus)
  focus: () => el.value?.focus({ preventScroll: true }),
  commit,
  el,
});
</script>

<template>
  <div class="px-field" v-bind="rootAttrs">
    <label v-if="label" :for="id" class="px-label">{{ label }}</label>
    <textarea
      v-if="multiline"
      :id="id"
      ref="el"
      :value="model"
      :rows="rows"
      class="px-input px-sunken"
      :class="{ readable }"
      :aria-describedby="hint ? `${id}-hint` : undefined"
      v-bind="controlAttrs"
      @input="sync"
      @compositionend="sync"
    />
    <input
      v-else
      :id="id"
      ref="el"
      :value="model"
      class="px-input px-sunken"
      :class="[{ readable }, `s-${size}`]"
      :aria-describedby="hint ? `${id}-hint` : undefined"
      v-bind="controlAttrs"
      @input="sync"
      @compositionend="sync"
    />
    <p v-if="hint" :id="`${id}-hint`" class="px-hint">{{ hint }}</p>
  </div>
</template>

<style scoped>
.px-field {
  display: flex;
  flex-direction: column;
  gap: var(--sp-1);
  min-width: 0;
}
.px-label {
  font-size: var(--fs-md);
  color: var(--color-text);
}
.px-input {
  width: 100%;
  min-height: 48px;
  padding: var(--sp-2) var(--sp-3);
  background: var(--color-surface-sunken);
  color: var(--color-text);
  border: var(--border) solid var(--color-border-dim);
  box-shadow: inset 4px 4px 0 var(--color-shadow);
  font-family: var(--font-pixel);
  font-size: var(--fs-md);
  line-height: 1.2;
  caret-color: var(--color-accent);
}
.px-input.s-lg {
  min-height: 56px;
  font-size: var(--fs-lg);
}
.px-input.readable {
  font-family: var(--font-read);
  font-size: var(--fs-read);
  line-height: 1.5;
}
textarea.px-input {
  resize: vertical;
}
.px-input::placeholder {
  color: var(--color-text-muted);
  opacity: 1;
}
.px-input:focus {
  border-color: var(--color-accent);
  outline: none;
}
.px-input:focus-visible {
  outline: none;
}
.px-hint {
  font-size: var(--fs-sm);
  color: var(--color-text-muted);
}
</style>
