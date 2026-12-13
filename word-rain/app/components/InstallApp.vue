<script setup lang="ts">
/**
 * "Cài app": Chrome/Edge/Android show their install prompt; iPhone/iPad have
 * none, so they get the Share → "Thêm vào MH chính" steps. Hidden once the
 * app runs installed.
 */
import { computed, onMounted, ref } from 'vue';
import { installPrompt } from '../plugins/pwa.client';
import { isOldHost, NEW_ORIGIN } from '../utils/moveHouse';

const standalone = ref(true);
const ios = ref(false);
/** round 9: on the old address, install from the new one instead (an app installed here stays on the old address) */
const oldHost = ref(false);
onMounted(() => {
  oldHost.value = isOldHost(location.hostname);
  standalone.value =
    window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
  ios.value = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
});
const show = computed(() => !standalone.value && (!!installPrompt.value || ios.value));

function goInstall() {
  location.href = `${NEW_ORIGIN}/`;
}

async function install() {
  const p = installPrompt.value;
  if (!p) return;
  await p.prompt();
  await p.userChoice.catch(() => null);
  installPrompt.value = null;
}
</script>

<template>
  <PixelButton v-if="oldHost && !standalone" variant="info" @click="goInstall">⬇ Cài app (địa chỉ mới)</PixelButton>
  <template v-else-if="show">
    <PixelButton v-if="installPrompt" variant="info" @click="install">⬇ Cài app</PixelButton>
    <template v-else>
      <button type="button" class="ios-btn" popovertarget="ios-install">⬇ Cài app</button>
      <div id="ios-install" popover class="ios-pop px-surface">
        <p class="t">Cài Word Rain lên iPhone/iPad:</p>
        <ol>
          <li>Mở trang này bằng <strong>Safari</strong>.</li>
          <li>Bấm nút <strong>Chia sẻ</strong> (ô vuông có mũi tên lên).</li>
          <li>Chọn <strong>Thêm vào MH chính</strong>.</li>
        </ol>
      </div>
    </template>
  </template>
</template>

<style scoped>
.ios-btn {
  min-height: 48px;
  padding: 0 var(--sp-4);
  background: var(--color-fill-info);
  color: var(--color-text-on-light);
  border: var(--border) solid var(--color-shadow);
  box-shadow: var(--shadow);
  font: inherit;
  cursor: pointer;
}
.ios-pop {
  margin: auto;
  width: min(360px, calc(100vw - 2 * var(--sp-4)));
  padding: var(--sp-5);
  background: var(--color-surface);
  color: var(--color-text);
  border: var(--border) solid var(--color-border);
  box-shadow: var(--shadow-lg);
}
.t {
  margin-bottom: var(--sp-2);
  font-size: var(--fs-lg);
}
ol {
  margin: 0;
  padding-left: var(--sp-6);
}
</style>
