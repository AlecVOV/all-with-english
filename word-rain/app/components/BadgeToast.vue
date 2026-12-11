<script setup lang="ts">
/** "HUY HIỆU MỚI!" pop-up, one badge at a time, from useAchievements().queue. */
import { onBeforeUnmount, watch } from 'vue';
import { badgeTitle, loadStats } from '../utils/achievements';
import { browserStore } from '../utils/localStore';

const { queue, shift } = useAchievements();
const sound = useSound();
const SHOW_MS = 3800;
let timer: ReturnType<typeof setTimeout> | null = null;

watch(
  () => queue.value[0]?.id,
  (id) => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (!id) return;
    sound.bossWin();
    timer = setTimeout(shift, SHOW_MS);
  },
  { immediate: true },
);
onBeforeUnmount(() => timer && clearTimeout(timer));
</script>

<template>
  <div class="toast-wrap" aria-live="polite">
    <NuxtLink v-if="queue[0]" :key="queue[0].id" to="/badges" class="toast px-surface" @click="shift">
      <PixelMedal :tone="queue[0].tone" :symbol="queue[0].symbol" :size="44" />
      <span class="text">
        <span class="head font-arcade">NEW BADGE!</span>
        <span class="name">Huy hiệu mới: {{ badgeTitle(queue[0], loadStats(browserStore())) }}</span>
        <span class="desc">{{ queue[0].desc }}</span>
      </span>
    </NuxtLink>
  </div>
</template>

<style scoped>
.toast-wrap {
  position: fixed;
  left: 50%;
  bottom: var(--sp-4);
  z-index: 900;
  transform: translateX(-50%);
  width: min(calc(100vw - 2 * var(--sp-4)), 420px);
  pointer-events: none;
}
.toast {
  display: flex;
  align-items: center;
  gap: var(--sp-3);
  padding: var(--sp-3) var(--sp-4);
  background: var(--color-surface);
  color: var(--color-text);
  border: var(--border) solid var(--color-accent);
  box-shadow: var(--shadow-lg);
  text-decoration: none;
  pointer-events: auto;
}
.text {
  display: flex;
  flex-direction: column;
}
.head {
  color: var(--color-highlight);
  font-size: var(--fs-arcade-sm);
}
.name {
  font-size: var(--fs-md);
}
.desc {
  font-size: var(--fs-sm);
  color: var(--color-text-muted);
}
@keyframes toast-in {
  from {
    transform: translateY(140%);
  }
}
@media (prefers-reduced-motion: no-preference) {
  .toast {
    animation: toast-in 0.35s steps(5);
  }
}
</style>
