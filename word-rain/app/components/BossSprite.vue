<script setup lang="ts">
/** Pixel-art boss, 24×18 grid. Colors are palette variables only. */
import type { BossKind } from '../composables/useBoss';

defineProps<{ kind: BossKind }>();
</script>

<template>
  <svg viewBox="0 0 24 18" shape-rendering="crispEdges" aria-hidden="true">
    <!-- storm cloud with lightning -->
    <template v-if="kind === 'storm'">
      <path fill="var(--px-slate)" d="M7 0h10v1H7zM4 1h16v1H4zM2 2h20v8H2zM0 4h2v5H0zM22 4h2v5h-2zM3 10h18v1H3z" />
      <path fill="var(--px-mist)" d="M8 1h6v1H8zM5 2h3v1H5z" />
      <path fill="var(--px-steel)" d="M2 9h20v1H2zM3 10h18v1H3z" />
      <path fill="var(--px-ink)" d="M5 3h2v1H5zM7 4h2v1H7zM17 3h2v1h-2zM15 4h2v1h-2zM8 7h8v3H8z" />
      <path fill="var(--px-red)" d="M6 5h3v2H6zM15 5h3v2h-3z" />
      <path fill="var(--px-yellow)" d="M8 5h1v1H8zM15 5h1v1h-1z" />
      <path fill="var(--px-paper)" d="M9 7h1v1H9zM11 7h1v1h-1zM13 7h1v1h-1zM10 9h1v1h-1zM12 9h1v1h-1zM14 9h1v1h-1z" />
      <path class="flash" fill="var(--px-yellow)" d="M5 11h2v2H6v2H5v3H4v-4h1zM18 11h2v2h-1v2h-1v3h-1v-4h1z" />
      <path fill="var(--px-cyan)" d="M11 12h1v2h-1zM13 14h1v2h-1zM9 15h1v2H9z" />
    </template>

    <!-- crowned slime -->
    <template v-else-if="kind === 'slime'">
      <path fill="var(--px-yellow)" d="M8 0h2v1h1V0h2v1h1V0h2v3H8z" />
      <path fill="var(--px-red)" d="M11 1h2v1h-2z" />
      <path fill="var(--px-lime)" d="M7 3h10v1h2v2h2v4h1v6H2v-6h1V6h2V4h2z" />
      <path fill="var(--px-green)" d="M2 14h20v2H2zM20 9h1v5h-1z" />
      <path fill="var(--px-paper)" d="M6 5h2v1H6zM5 6h1v2H5z" />
      <path fill="var(--px-ink)" d="M7 8h2v3H7zM15 8h2v3h-2zM10 12h4v1h-4z" />
      <path fill="var(--px-paper)" d="M7 8h1v1H7zM15 8h1v1h-1z" />
      <path class="flash" fill="var(--px-cyan)" d="M3 16h2v1H3zM19 16h2v1h-2z" />
    </template>

    <!-- robot -->
    <template v-else-if="kind === 'robot'">
      <path class="flash" fill="var(--px-red)" d="M11 0h2v2h-2z" />
      <path fill="var(--px-steel)" d="M11 2h2v2h-2zM1 8h2v4H1zM21 8h2v4h-2z" />
      <path fill="var(--px-slate)" d="M4 4h16v12H4z" />
      <path fill="var(--px-mist)" d="M4 4h16v1H4zM4 5h1v11H4z" />
      <path fill="var(--px-ink)" d="M6 6h12v4H6z" />
      <path fill="var(--px-cyan)" d="M7 7h3v2H7zM14 7h3v2h-3z" />
      <path fill="var(--px-red)" d="M7 12h10v2H7z" />
      <path fill="var(--px-ink)" d="M9 12h1v2H9zM12 12h1v2h-1zM15 12h1v2h-1z" />
      <path fill="var(--px-yellow)" d="M5 15h1v1H5zM18 15h1v1h-1z" />
      <path fill="var(--px-steel)" d="M7 16h3v2H7zM14 16h3v2h-3z" />
    </template>

    <!-- ghost -->
    <template v-else-if="kind === 'ghost'">
      <path
        fill="var(--px-paper)"
        d="M8 1h8v1h2v1h1v2h1v11h-2v1h-2v-1h-2v1h-2v-1h-2v1h-2v-1H8v1H6v-1H4V5h1V3h1V2h2z"
      />
      <path fill="var(--px-mist)" d="M18 5h2v11h-2zM4 15h16v1H4z" />
      <path fill="var(--px-ink)" d="M8 6h2v3H8zM14 6h2v3h-2zM11 11h2v2h-2z" />
      <path class="flash" fill="var(--px-cyan)" d="M8 6h1v1H8zM14 6h1v1h-1z" />
      <path fill="var(--px-red)" d="M6 9h2v1H6zM16 9h2v1h-2z" />
    </template>

    <!-- dragon -->
    <template v-else>
      <path fill="var(--px-paper)" d="M3 0h2v1h1v2H5V2H4V1H3zM19 0h2v1h-1v1h-1v1h-1V1h1z" />
      <path fill="var(--px-orange)" d="M0 4h3v6H1V8H0zM21 4h3v4h-1v2h-2z" />
      <path fill="var(--color-danger-bg)" d="M5 3h14v2h2v6h-2v3h-2v2H7v-2H5v-3H3V5h2z" />
      <path fill="var(--px-red)" d="M6 3h12v1H6zM5 4h2v1H5z" />
      <path fill="var(--px-yellow)" d="M7 6h3v2H7zM14 6h3v2h-3z" />
      <path fill="var(--px-ink)" d="M9 6h1v2H9zM14 6h1v2h-1zM9 11h1v1H9zM14 11h1v1h-1z" />
      <path fill="var(--px-red)" d="M8 10h8v4H8z" />
      <path fill="var(--px-ink)" d="M9 11h1v1H9zM14 11h1v1h-1z" />
      <path fill="var(--px-paper)" d="M9 14h1v1H9zM14 14h1v1h-1z" />
      <path class="flash" fill="var(--px-orange)" d="M11 15h2v1h-2zM10 16h4v1h-4zM11 17h2v1h-2z" />
    </template>
  </svg>
</template>

<style scoped>
svg {
  display: block;
  width: 100%;
  height: 100%;
}
@keyframes flash {
  50% {
    opacity: 0;
  }
}
@media (prefers-reduced-motion: no-preference) {
  .flash {
    animation: flash 0.6s steps(1) infinite;
  }
}
</style>
