<script setup lang="ts">
import { onMounted, onBeforeUnmount } from 'vue';

const { soundOn } = useSettings();
const sound = useSound();

// Browsers allow audio only after a user gesture: create the AudioContext on
// the first tap or key press anywhere.
function unlockAudio() {
  sound.unlock();
  window.removeEventListener('pointerdown', unlockAudio);
  window.removeEventListener('keydown', unlockAudio);
}

onMounted(() => {
  window.addEventListener('pointerdown', unlockAudio);
  window.addEventListener('keydown', unlockAudio);
});
onBeforeUnmount(unlockAudio);

function toggleSound() {
  soundOn.value = !soundOn.value;
  sound.blip();
}
</script>

<template>
  <div>
    <NuxtRouteAnnouncer />
    <button
      type="button"
      class="sound-toggle"
      :aria-pressed="soundOn"
      :title="soundOn ? 'Đang bật tiếng — bấm để tắt' : 'Đang tắt tiếng — bấm để bật'"
      @click="toggleSound"
    >
      <svg viewBox="0 0 16 16" width="24" height="24" aria-hidden="true" shape-rendering="crispEdges">
        <path fill="currentColor" d="M1 6h3v4H1zM4 5h2v6H4zM6 3h2v10H6zM8 1h2v14H8z" />
        <template v-if="soundOn">
          <path fill="currentColor" d="M12 5h1v6h-1zM14 3h1v10h-1z" />
        </template>
        <template v-else>
          <path fill="currentColor" d="M11 5h1v1h-1zM12 6h1v1h-1zM13 7h1v2h-1zM12 9h1v1h-1zM11 10h1v1h-1zM15 5h-1v1h1zM14 6h-1v1h1zM14 9h-1v1h1zM15 10h-1v1h1z" />
        </template>
      </svg>
      <span class="sr-only">Âm thanh</span>
    </button>
    <NuxtPage />
  </div>
</template>

<style scoped>
.sound-toggle {
  position: fixed;
  top: var(--sp-2);
  right: var(--sp-2);
  z-index: 50;
  display: grid;
  place-items: center;
  width: 48px;
  height: 48px;
  padding: 0;
  background: var(--color-surface-sunken);
  color: var(--color-accent);
  border: var(--border) solid var(--color-border);
  box-shadow: var(--shadow);
  cursor: pointer;
}
.sound-toggle[aria-pressed='false'] {
  color: var(--color-text-muted);
  border-color: var(--color-border-dim);
}
.sound-toggle:active {
  transform: translate(4px, 4px);
  box-shadow: none;
}
</style>
