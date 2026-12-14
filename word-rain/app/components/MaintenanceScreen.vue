<script setup lang="ts">
/** Shown when the API refuses every request from this device (kill switch, utils/apiGuard.ts). No automatic retry. */
import { apiDown, retryApi } from '../plugins/apiGuard.client';
</script>

<template>
  <div v-if="apiDown" class="maintenance" role="alertdialog" aria-labelledby="maint-title">
    <div class="box px-surface">
      <h2 id="maint-title" class="font-arcade">TẠM NGHỈ</h2>
      <p>Word Rain đang tạm bảo trì, em quay lại sau nhé.</p>
      <p class="muted">Các trò chơi trên máy (bài đã mở, huy hiệu, chuỗi ngày) vẫn được giữ nguyên.</p>
      <PixelButton variant="primary" @click="retryApi">Thử lại</PixelButton>
    </div>
  </div>
</template>

<style scoped>
.maintenance {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: grid;
  place-items: center;
  padding: var(--sp-4);
  background: color-mix(in srgb, var(--color-bg) 85%, transparent);
}
.box {
  max-width: 28rem;
  padding: var(--sp-5);
  display: flex;
  flex-direction: column;
  gap: var(--sp-3);
  text-align: center;
  border: var(--border-w, 4px) solid var(--color-border);
  background: var(--color-surface);
}
.muted {
  color: var(--color-text-muted);
}
</style>
