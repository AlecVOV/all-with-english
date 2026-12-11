<script setup lang="ts">
/** A theme's pixel art (app/themes), drawn as crisp SVG rects with the theme's decoration colors. */
import { computed } from 'vue';
import { artRects, artSize, type PixelArt } from '../themes/types';

const props = withDefaults(defineProps<{ art: PixelArt; size?: number; label?: string }>(), { size: 32, label: undefined });

const box = computed(() => artSize(props.art));
const rects = computed(() => artRects(props.art));
</script>

<template>
  <svg
    :viewBox="`0 0 ${box.w} ${box.h}`"
    :width="size"
    :height="(size * box.h) / box.w"
    shape-rendering="crispEdges"
    :role="label ? 'img' : undefined"
    :aria-label="label"
    :aria-hidden="label ? undefined : 'true'"
    class="theme-icon"
  >
    <rect v-for="(r, i) in rects" :key="i" :x="r.x" :y="r.y" :width="r.w" height="1" :fill="r.fill" />
  </svg>
</template>

<style scoped>
.theme-icon {
  flex: none;
  image-rendering: pixelated;
}
</style>
