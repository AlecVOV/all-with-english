<script setup lang="ts">
/**
 * A word or phrase as one tile per letter (boss scramble, Điền chữ, battle
 * hints, Gõ theo). Each word's tiles stay on one row; a phrase wraps only
 * between words. The tile size shrinks so the longest word fits the width
 * (fitTileSize); `width` fixes it, otherwise the element's own width is used.
 * Parents style tiles with :deep(.tile) and `tileClass`.
 */
import { computed, onBeforeUnmount, onMounted, ref, type HTMLAttributes } from 'vue';
import { fitTileSize } from '../utils/fitText';

const props = withDefaults(
  defineProps<{
    text: string;
    /** extra classes for the tile at index i (index into the whole text, spaces included) */
    tileClass?: (ch: string, i: number) => HTMLAttributes['class'];
    /** what a tile shows (default: the letter; '_' and ' ' show nothing) */
    show?: (ch: string, i: number) => string;
    width?: number;
    maxPx?: number;
    minPx?: number;
    gapPx?: number;
    /** stagger the tiles' entry animation */
    stagger?: number;
  }>(),
  { tileClass: undefined, show: undefined, width: undefined, maxPx: 36, minPx: 14, gapPx: 4, stagger: 0 },
);

const root = ref<HTMLElement | null>(null);
const measured = ref(0);
let observer: ResizeObserver | null = null;

/** words of the text, each letter with its index in the whole text */
const words = computed(() => {
  const out: Array<Array<{ ch: string; i: number }>> = [];
  let current: Array<{ ch: string; i: number }> = [];
  [...props.text].forEach((ch, i) => {
    if (ch === ' ') {
      if (current.length) out.push(current);
      current = [];
    } else current.push({ ch, i });
  });
  if (current.length) out.push(current);
  return out;
});

const size = computed(() => fitTileSize(props.text, props.width ?? measured.value, { maxPx: props.maxPx, minPx: props.minPx, gapPx: props.gapPx }));
const label = (ch: string, i: number) => (props.show ? props.show(ch, i) : ch === '_' ? '' : ch);

onMounted(() => {
  if (props.width !== undefined || !root.value || typeof ResizeObserver === 'undefined') return;
  measured.value = root.value.clientWidth;
  observer = new ResizeObserver(([e]) => {
    if (e) measured.value = e.contentRect.width;
  });
  observer.observe(root.value);
});
onBeforeUnmount(() => observer?.disconnect());
</script>

<template>
  <span ref="root" class="letter-tiles" :style="{ '--tile': `${size}px`, '--tile-gap': `${gapPx}px` }">
    <span v-for="(w, wi) in words" :key="wi" class="tile-word">
      <span
        v-for="t in w"
        :key="t.i"
        class="tile"
        :class="tileClass?.(t.ch, t.i)"
        :style="stagger ? { animationDelay: `${t.i * stagger}s` } : undefined"
        >{{ label(t.ch, t.i) }}</span
      >
    </span>
  </span>
</template>

<style scoped>
.letter-tiles {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  /* a word gap is two tile gaps plus a little */
  gap: var(--tile-gap) calc(var(--tile-gap) * 3);
  width: 100%;
}
.tile-word {
  display: inline-flex;
  flex-wrap: nowrap;
  gap: var(--tile-gap);
}
.tile {
  display: grid;
  place-items: center;
  width: var(--tile);
  height: calc(var(--tile) * 1.2);
  font-size: calc(var(--tile) * 0.55);
  text-transform: uppercase;
  line-height: 1;
}
</style>
