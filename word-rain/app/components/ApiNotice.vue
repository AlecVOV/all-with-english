<script setup lang="ts">
/**
 * What the server's checks said about this device (plugins/apiGuard.client.ts):
 * - AppOutdated: the app is older than the server; reload past the offline cache.
 * - ClockSkew: the device's clock is off. The app corrects its own times and
 *   sends again, but other things (streaks, review dates) still follow this
 *   clock, so the student is told how to fix it. Can be hidden.
 */
import { ref } from 'vue';
import { appOutdated, clockSkewSeen } from '../plugins/apiGuard.client';
import { APP_OUTDATED_TEXT, CLOCK_SKEW_TEXT } from '../utils/apiGuard';
import { reloadFresh } from '../utils/reloadApp';

const reloading = ref(false);
function hideClockNote() {
  clockSkewSeen.value = false;
}
function reload() {
  reloading.value = true;
  void reloadFresh();
}
</script>

<template>
  <div v-if="appOutdated || clockSkewSeen" class="api-notice" role="status">
    <div v-if="appOutdated" class="note px-surface">
      <p>🔄 {{ APP_OUTDATED_TEXT }}</p>
      <PixelButton variant="primary" size="sm" :disabled="reloading" @click="reload">{{ reloading ? 'Đang tải lại…' : 'Tải lại' }}</PixelButton>
    </div>
    <div v-else-if="clockSkewSeen" class="note px-surface">
      <p>🕑 {{ CLOCK_SKEW_TEXT }}</p>
      <PixelButton size="sm" @click="hideClockNote">Đóng</PixelButton>
    </div>
  </div>
</template>

<style scoped>
.api-notice {
  position: fixed;
  left: 0;
  right: 0;
  bottom: var(--sp-2);
  z-index: 70;
  display: flex;
  justify-content: center;
  padding: 0 var(--sp-2);
  pointer-events: none;
}
.note {
  pointer-events: auto;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-2) var(--sp-3);
  max-width: 640px;
  padding: var(--sp-2) var(--sp-3);
  background: var(--color-surface);
  color: var(--color-text);
  border: var(--border) solid var(--color-accent);
  box-shadow: var(--shadow);
}
</style>
