<script setup lang="ts">
/**
 * `?debug=keys`: a small log of what the keyboard sends (keydown key/keyCode,
 * beforeinput, input, composition events) and the field's value after each,
 * plus the visible viewport height. For checking a phone keyboard (Samsung)
 * on the device itself: open any page with ?debug=keys and take a screenshot.
 * Mounted only with that query (app.vue), so it costs nothing otherwise.
 */
import { onBeforeUnmount, onMounted, ref } from 'vue';

interface Line {
  n: number;
  t: string;
  type: string;
  detail: string;
  value: string;
}

const lines = ref<Line[]>([]);
const vvh = ref('');
const open = ref(true);
let n = 0;
const MAX = 40;

const TYPES = ['keydown', 'keyup', 'beforeinput', 'input', 'compositionstart', 'compositionupdate', 'compositionend', 'focusin', 'focusout'] as const;

function fieldValue(target: EventTarget | null): string {
  const el = target as HTMLInputElement | null;
  return el && typeof el.value === 'string' ? el.value : '';
}

function describe(e: Event): string {
  if (e instanceof KeyboardEvent) return `key=${JSON.stringify(e.key)} code=${e.code || '-'} keyCode=${e.keyCode}${e.isComposing ? ' composing' : ''}`;
  if (typeof InputEvent !== 'undefined' && e instanceof InputEvent) return `${e.inputType || '-'} data=${JSON.stringify(e.data)}${e.isComposing ? ' composing' : ''}`;
  if (typeof CompositionEvent !== 'undefined' && e instanceof CompositionEvent) return `data=${JSON.stringify(e.data)}`;
  return (e.target as HTMLElement | null)?.tagName?.toLowerCase() ?? '';
}

function log(e: Event) {
  const d = new Date();
  const t = `${String(d.getSeconds()).padStart(2, '0')}.${String(d.getMilliseconds()).padStart(3, '0')}`;
  lines.value = [{ n: ++n, t, type: e.type, detail: describe(e), value: fieldValue(e.target) }, ...lines.value].slice(0, MAX);
}

function viewport() {
  const v = window.visualViewport;
  vvh.value = v ? `${Math.round(v.height)}px (top ${Math.round(v.offsetTop)})` : `${window.innerHeight}px`;
}

onMounted(() => {
  for (const type of TYPES) document.addEventListener(type, log, true);
  viewport();
  window.visualViewport?.addEventListener('resize', viewport);
  window.addEventListener('resize', viewport);
});
onBeforeUnmount(() => {
  for (const type of TYPES) document.removeEventListener(type, log, true);
  window.visualViewport?.removeEventListener('resize', viewport);
  window.removeEventListener('resize', viewport);
});
</script>

<template>
  <aside class="key-debug" :class="{ closed: !open }" aria-label="Nhật ký bàn phím (debug)">
    <div class="bar">
      <strong>debug=keys</strong>
      <span>vv {{ vvh }}</span>
      <button type="button" @pointerdown.prevent @click="lines = []">xoá</button>
      <button type="button" @pointerdown.prevent @click="open = !open">{{ open ? 'ẩn' : 'hiện' }}</button>
    </div>
    <ol v-if="open" class="log">
      <li v-for="l in lines" :key="l.n">
        <span class="t">{{ l.t }}</span> <b>{{ l.type }}</b> {{ l.detail }} <span class="v">“{{ l.value }}”</span>
      </li>
    </ol>
  </aside>
</template>

<style scoped>
/* debug tool: plain and small on purpose, theme roles only */
.key-debug {
  position: fixed;
  left: 4px;
  top: 4px;
  z-index: 100;
  width: min(360px, calc(100vw - 8px));
  max-height: 40vh;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  background: var(--color-surface-sunken);
  color: var(--color-text);
  border: 2px solid var(--color-accent);
  font: 12px/1.3 ui-monospace, monospace;
  opacity: 0.92;
  pointer-events: none;
}
.bar {
  display: flex;
  gap: 6px;
  align-items: center;
  padding: 2px 4px;
  background: var(--color-surface);
}
.bar button {
  pointer-events: auto;
  font: inherit;
  padding: 2px 6px;
  background: var(--color-surface-sunken);
  color: var(--color-text);
  border: 1px solid var(--color-border-dim);
}
.log {
  margin: 0;
  padding: 2px 4px;
  list-style: none;
  overflow: hidden;
}
.log li {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.t {
  color: var(--color-text-muted);
}
.v {
  color: var(--color-highlight);
}
</style>
