<script setup lang="ts">
/**
 * A pixel medal (badges) or a flame (streak). Locked medals are grey. The
 * small glyph on the face tells badge groups apart. Fixed palette colors on
 * purpose: a medal looks the same in every theme.
 */
import type { BadgeSymbol } from '../utils/achievements';

withDefaults(
  defineProps<{
    tone?: 'yellow' | 'cyan' | 'lime' | 'orange' | 'red';
    locked?: boolean;
    flame?: boolean;
    size?: number;
    symbol?: BadgeSymbol;
  }>(),
  { tone: 'yellow', locked: false, flame: false, size: 48, symbol: 'star' },
);

/** 4×4-ish glyphs drawn on the medal face (x 4–8, y 7–11) */
const GLYPHS: Record<BadgeSymbol, string> = {
  star: 'M6 8h1v1h1v1H7v1H5v-1H4V9h1V8z',
  book: 'M4 8h1v3H4zM6 8h2v3H6z',
  flame: 'M6 7h1v1h1v3H4V9h1V8h1z',
  sword: 'M7 7h1v1H7zM6 8h1v1H6zM5 9h1v1H5zM4 10h2v1H4z',
  chain: 'M4 8h2v1H4zM4 10h2v1H4zM4 8h1v3H4zM6 9h2v1H6zM7 9h1v2H7z',
  crown: 'M4 8h1v1h1V8h1v1h1V8v3H4z',
  heart: 'M4 8h1v1h1V8h1v1h1v1H7v1H5v-1H4z',
  note: 'M6 7h2v1H7v3H5v-1h1z',
  leaf: 'M6 7h2v2H7v1H6v1H5v-1H4V9h1V8h1z',
  check: 'M7 8h1v1H7v1H6v1H5v-1H4V9h1v1h1V9h1z',
  bolt: 'M6 7h2v1H7v1h1v1H6v1H5v-1h1V9H5V8h1z',
  cards: 'M4 8h3v3H4zM5 7h3v1H5zM7 8h1v2H7z',
  moon: 'M5 7h2v1H6v2h1v1H5v-1H4V8h1z',
  gift: 'M4 8h4v3H4zM5 7h1v1H5zM7 7h1v1H7z',
  skull: 'M5 7h2v1h1v2H7v1H5v-1H4V8h1zM5 8v1h1V8zM7 8H6v1h1z',
  palette: 'M4 8h4v2H6v1H4z',
};
</script>

<template>
  <svg
    v-if="flame"
    viewBox="0 0 12 14"
    :width="size"
    :height="(size * 14) / 12"
    aria-hidden="true"
    shape-rendering="crispEdges"
    :class="{ locked }"
  >
    <path fill="var(--px-red)" d="M5 0h2v2h1v2h1v1h1v2h1v4h-1v2H9v1H3v-1H2v-2H1V7h1V5h1V3h1V1h1z" />
    <path fill="var(--px-orange)" d="M5 4h2v2h1v2h1v3H8v2H4v-2H3V8h1V6h1z" />
    <path fill="var(--px-yellow)" d="M5 8h2v2h1v2H4v-2h1z" />
  </svg>
  <svg v-else viewBox="0 0 12 14" :width="size" :height="(size * 14) / 12" aria-hidden="true" shape-rendering="crispEdges" :class="['medal', tone, { locked }]">
    <path class="ribbon-a" d="M2 0h3v4H4v1H3V4H2z" />
    <path class="ribbon-b" d="M7 0h3v4H9v1H8V4H7z" />
    <path class="rim" d="M4 5h4v1h1v1h1v4H9v1H8v1H4v-1H3v-1H2V7h1V6h1z" />
    <path class="face" d="M4 6h4v1h1v4H8v1H4v-1H3V7h1z" />
    <path class="shine" d="M4 7h1v2H4zM5 6h1v1H5z" />
    <path class="star" fill-rule="evenodd" :d="GLYPHS[symbol]" />
  </svg>
</template>

<style scoped>
svg {
  image-rendering: pixelated;
  flex: none;
}
.ribbon-a {
  fill: var(--px-blue);
}
.ribbon-b {
  fill: var(--px-red);
}
.rim {
  fill: var(--px-black);
}
.shine {
  fill: var(--px-paper);
}
.star {
  fill: var(--px-ink);
  opacity: 0.35;
}
.yellow .face {
  fill: var(--px-yellow);
}
.cyan .face {
  fill: var(--px-cyan);
}
.lime .face {
  fill: var(--px-lime);
}
.orange .face {
  fill: var(--px-orange);
}
.red .face {
  fill: var(--px-red);
}
.locked {
  filter: grayscale(1) brightness(0.55);
}
</style>
