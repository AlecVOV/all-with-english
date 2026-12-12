<script setup lang="ts">
/**
 * The student's pixel avatar, 16×16. A sprite: palette colours only, the
 * same in every theme (like BossSprite). `--av` is the chosen colour, `--av-dark`
 * its shade, both from the 16-colour palette.
 */
import { computed } from 'vue';
import type { Avatar } from '../utils/profile';
import type { AvatarColor } from '../utils/avatars';

const props = withDefaults(defineProps<{ avatar: Avatar; size?: number }>(), { size: 48 });

/** main colour → its darker partner in the palette */
const DARK: Record<AvatarColor, AvatarColor | 'steel' | 'crimson' | 'navy'> = {
  cyan: 'blue',
  yellow: 'orange',
  red: 'crimson',
  lime: 'green',
  orange: 'crimson',
  blue: 'navy',
  mist: 'steel',
  green: 'navy',
};
const style = computed(() => ({
  '--av': `var(--px-${props.avatar.color})`,
  '--av-dark': `var(--px-${DARK[props.avatar.color]})`,
  '--ink': 'var(--px-ink)',
  '--paper': 'var(--px-paper)',
  '--pink': 'var(--px-red)',
  '--gold': 'var(--px-yellow)',
}));
</script>

<template>
  <svg class="avatar" :style="style" viewBox="0 0 16 16" :width="size" :height="size" shape-rendering="crispEdges" aria-hidden="true">
    <template v-if="avatar.kind === 'cat'">
      <path fill="var(--av)" d="M2 1h2v1h1v1h6V2h1V1h2v5h1v7h-1v1h-1v1H3v-1H2v-1H1V6h1z" />
      <path fill="var(--av-dark)" d="M1 12h1v1h1v1h10v-1h1v-1h1v1h-1v1h-1v1H3v-1H2v-1H1zM3 2h1v2H3zM12 2h1v2h-1z" />
      <path fill="var(--ink)" d="M4 7h2v2H4zM10 7h2v2h-2zM7 10h2v1H7z" />
      <path fill="var(--paper)" d="M4 7h1v1H4zM10 7h1v1h-1zM1 9h3v1H1zM12 9h3v1h-3z" />
      <path fill="var(--pink)" d="M7 9h2v1H7z" />
    </template>
    <template v-else-if="avatar.kind === 'robot'">
      <path fill="var(--gold)" d="M7 0h2v2H7z" />
      <path fill="var(--av-dark)" d="M7 2h2v1H7zM0 7h2v4H0zM14 7h2v4h-2z" />
      <path fill="var(--av)" d="M2 3h12v11H2z" />
      <path fill="var(--ink)" d="M3 5h10v4H3z" />
      <path fill="var(--paper)" d="M4 6h3v2H4zM9 6h3v2H9z" />
      <path fill="var(--av-dark)" d="M4 11h8v2H4zM2 13h12v1H2z" />
      <path fill="var(--ink)" d="M6 11h1v2H6zM9 11h1v2H9z" />
    </template>
    <template v-else-if="avatar.kind === 'ninja'">
      <path fill="var(--ink)" d="M4 1h8v1h1v1h1v10h-1v1h-1v1H4v-1H3v-1H2V3h1V2h1z" />
      <path fill="var(--av)" d="M2 6h12v2H2zM14 5h2v1h-2zM14 7h1v2h-1z" />
      <path fill="var(--paper)" d="M4 6h3v2H4zM9 6h3v2H9z" />
      <path fill="var(--ink)" d="M5 7h2v1H5zM10 7h2v1h-2z" />
      <path fill="var(--av-dark)" d="M3 13h10v1H3z" />
    </template>
    <template v-else-if="avatar.kind === 'astronaut'">
      <path fill="var(--paper)" d="M4 0h8v1h2v2h1v9h-1v2h-2v1H4v-1H2v-2H1V3h1V1h2z" />
      <path fill="var(--ink)" d="M3 4h10v6H3z" />
      <path fill="var(--av)" d="M4 5h3v1H4zM4 6h1v1H4z" />
      <path fill="var(--av-dark)" d="M1 12h1v2h2v1h8v-1h2v-2h1v3H1z" />
      <path fill="var(--av)" d="M6 12h4v2H6z" />
      <path fill="var(--gold)" d="M7 12h2v1H7z" />
    </template>
    <template v-else-if="avatar.kind === 'frog'">
      <path fill="var(--av)" d="M2 2h4v2h4V2h4v4h1v6h-1v2h-2v1H4v-1H2v-2H1V6h1z" />
      <path fill="var(--paper)" d="M3 3h2v2H3zM11 3h2v2h-2z" />
      <path fill="var(--ink)" d="M4 3h1v2H4zM12 3h1v2h-1zM4 10h8v1H4zM3 9h1v1H3zM12 9h1v1h-1z" />
      <path fill="var(--av-dark)" d="M2 13h12v1H2zM6 6h1v1H6zM9 6h1v1H9z" />
      <path fill="var(--pink)" d="M2 8h2v1H2zM12 8h2v1h-2z" />
    </template>
    <template v-else-if="avatar.kind === 'knight'">
      <path fill="var(--pink)" d="M7 0h2v1h2v1H9v1H7z" />
      <path fill="var(--av)" d="M4 2h8v1h1v9h-1v2H4v-2H3V3h1z" />
      <path fill="var(--av-dark)" d="M3 3h1v9H3zM4 12h8v2H4z" />
      <path fill="var(--ink)" d="M4 6h8v2H4zM7 9h2v3H7z" />
      <path fill="var(--gold)" d="M5 6h1v1H5zM10 6h1v1h-1z" />
      <path fill="var(--av-dark)" d="M2 14h12v2H2z" />
    </template>
    <template v-else-if="avatar.kind === 'owl'">
      <path fill="var(--av)" d="M2 1h2v1h8V1h2v3h1v8h-1v2h-2v1H4v-1H2v-2H1V4h1z" />
      <path fill="var(--paper)" d="M3 4h4v4H3zM9 4h4v4H9z" />
      <path fill="var(--ink)" d="M4 5h2v2H4zM10 5h2v2h-2z" />
      <path fill="var(--gold)" d="M7 7h2v2H7z" />
      <path fill="var(--av-dark)" d="M5 10h1v1H5zM7 11h1v1H7zM9 10h1v1H9zM11 11h1v1h-1zM3 14h10v1H3z" />
      <path fill="var(--gold)" d="M5 15h2v1H5zM9 15h2v1H9z" />
    </template>
    <template v-else>
      <!-- dino -->
      <path fill="var(--av)" d="M6 1h7v1h1v4h-4v1h3v1h-3v4H9v2H8v1H3v-1H2v-3H1V8h2v1h1V6h2z" />
      <path fill="var(--av-dark)" d="M3 14h5v1H3zM9 12h1v1H9zM7 1h1v1H7zM10 1h1v1h-1z" />
      <path fill="var(--paper)" d="M8 2h2v2H8zM10 5h1v1h-1zM12 5h1v1h-1z" />
      <path fill="var(--ink)" d="M9 3h1v1H9z" />
      <path fill="var(--pink)" d="M10 9h2v1h-2z" />
    </template>
  </svg>
</template>

<style scoped>
.avatar {
  display: block;
}
</style>
