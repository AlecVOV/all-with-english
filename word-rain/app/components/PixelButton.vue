<script setup lang="ts">
/**
 * Chunky pixel button with a bevel and a hard drop shadow that "presses in"
 * when clicked. Renders a NuxtLink when `to` is given, otherwise a <button>.
 */
import { ref } from 'vue';

withDefaults(
  defineProps<{
    variant?: 'primary' | 'secondary' | 'danger' | 'success' | 'info';
    size?: 'sm' | 'md' | 'lg';
    to?: string;
    type?: 'button' | 'submit';
    disabled?: boolean;
    block?: boolean;
  }>(),
  { variant: 'secondary', size: 'md', to: undefined, type: 'button', disabled: false, block: false },
);

const el = ref<HTMLElement | { $el: HTMLElement } | null>(null);
defineExpose({
  focus: () => {
    const target = el.value && '$el' in el.value ? el.value.$el : el.value;
    target?.focus();
  },
});
</script>

<template>
  <NuxtLink v-if="to" ref="el" :to="to" class="px-btn" :class="[`v-${variant}`, `s-${size}`, { block }]">
    <slot />
  </NuxtLink>
  <button v-else ref="el" :type="type" :disabled="disabled" class="px-btn" :class="[`v-${variant}`, `s-${size}`, { block }]">
    <slot />
  </button>
</template>

<style scoped>
.px-btn {
  --btn-bg: var(--color-fill-neutral);
  --btn-fg: var(--color-text-on-neutral);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--sp-2);
  min-height: 44px; /* touch target */
  padding: var(--sp-1) var(--sp-4);
  border: var(--border) solid var(--color-shadow);
  background: var(--btn-bg);
  color: var(--btn-fg);
  box-shadow: var(--bevel), var(--shadow);
  font-family: var(--font-pixel);
  font-size: var(--fs-md);
  line-height: 1;
  text-decoration: none;
  text-align: center;
  cursor: pointer;
  user-select: none;
  -webkit-tap-highlight-color: transparent;
  transition: filter 0.1s;
}
.px-btn:hover {
  filter: brightness(1.12);
}
.px-btn:active:not(:disabled) {
  transform: translate(4px, 4px);
  box-shadow: var(--bevel);
}
.px-btn:disabled {
  --btn-bg: var(--color-fill-neutral);
  --btn-fg: var(--color-text-on-neutral);
  opacity: 0.6;
  cursor: not-allowed;
  filter: none;
}

.v-primary {
  --btn-bg: var(--color-accent);
  --btn-fg: var(--color-text-on-light);
}
.v-success {
  --btn-bg: var(--color-fill-success);
  --btn-fg: var(--color-text-on-light);
}
.v-info {
  --btn-bg: var(--color-fill-info);
  --btn-fg: var(--color-text-on-light);
}
.v-danger {
  --btn-bg: var(--color-fill-danger);
  --btn-fg: var(--color-text-on-danger);
}
.v-secondary {
  --btn-bg: var(--color-fill-neutral);
  --btn-fg: var(--color-text-on-neutral);
}

.s-sm {
  min-height: 40px;
  padding: var(--sp-1) var(--sp-3);
  font-size: var(--fs-sm);
}
.s-lg {
  min-height: 56px;
  padding: var(--sp-2) var(--sp-6);
  font-size: var(--fs-lg);
}
.block {
  display: flex;
  width: 100%;
}
</style>
