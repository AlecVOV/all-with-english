<script setup lang="ts">
/**
 * RPG dialog-box frame: light outer border, dark inner line, hard shadow.
 * `label` is a small arcade tab on the top edge (English/numbers only —
 * the arcade font has no Vietnamese glyphs).
 */
withDefaults(
  defineProps<{
    as?: string;
    label?: string;
    /** plain: no frame at all (a game screen that was inside a setup panel), page colors */
    tone?: 'default' | 'sunken' | 'accent' | 'plain';
  }>(),
  { as: 'section', label: undefined, tone: 'default' },
);
</script>

<template>
  <component :is="as" class="px-panel" :class="[`t-${tone}`, tone === 'sunken' ? 'px-sunken' : tone === 'plain' ? '' : 'px-surface', { labelled: label }]">
    <span v-if="label" class="px-panel-label font-arcade" aria-hidden="true">{{ label }}</span>
    <slot />
  </component>
</template>

<style scoped>
.px-panel {
  position: relative;
  padding: var(--sp-5);
  background: var(--color-surface);
  border: var(--border) solid var(--color-border);
  box-shadow:
    inset 0 0 0 var(--border) var(--color-shadow),
    var(--shadow-lg);
}
.px-panel.labelled {
  margin-top: var(--sp-3);
  padding-top: var(--sp-8);
}
.t-sunken {
  background: var(--color-surface-sunken);
  border-color: var(--color-border-dim);
}
.t-accent {
  border-color: var(--color-accent);
}
.t-plain {
  padding: 0;
  background: none;
  border: 0;
  box-shadow: none;
}
.px-panel-label {
  position: absolute;
  top: calc(-1 * var(--sp-3) - var(--border));
  left: var(--sp-4);
  padding: var(--sp-1) var(--sp-2);
  background: var(--color-shadow);
  border: var(--border) solid var(--color-border);
  color: var(--color-on-shadow);
  font-size: var(--fs-arcade-sm);
  line-height: 1;
}
.t-accent .px-panel-label {
  border-color: var(--color-accent);
}
</style>
