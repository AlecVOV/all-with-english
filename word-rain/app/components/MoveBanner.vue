<script setup lang="ts">
/**
 * Only on the old address (main.d2eu1mn2ux8xtn.amplifyapp.com, told by
 * hostname): Word Rain moved to word-rain.chilonthon.com. "Chuyển sang,
 * mang theo dữ liệu" packs this browser's backup into the new address's
 * #fragment (utils/moveHouse.ts). When that cannot work (no compression in
 * this browser, or too much data), the backup file + restore on /profile.
 */
import { onMounted, ref, watch } from 'vue';
import { makeBackup, backupFileName } from '../utils/backup';
import { isOldHost, moveUrl, NEW_HOST, NEW_ORIGIN, packForMove } from '../utils/moveHouse';

defineProps<{
  /** first thing on the page: start below the corner buttons (sound, music, volume) */
  belowCorner?: boolean;
}>();

const emit = defineEmits<{ shown: [boolean] }>();

const DISMISS_KEY = 'wordrain-move-later';
const show = ref(false);
watch(show, (v) => emit('shown', v));
const standalone = ref(false);
const busy = ref(false);
/** the link way failed: offer the file */
const fallback = ref<'' | 'unsupported' | 'too-big'>('');

onMounted(() => {
  if (!isOldHost(location.hostname)) return;
  standalone.value = window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
  show.value = sessionStorage.getItem(DISMISS_KEY) !== '1';
});

async function move() {
  if (busy.value) return;
  busy.value = true;
  try {
    const packed = await packForMove(makeBackup(localStorage));
    if (packed.ok) {
      location.href = moveUrl(packed.fragment);
      return;
    }
    fallback.value = packed.reason;
  } catch {
    fallback.value = 'unsupported';
  } finally {
    busy.value = false;
  }
}

function downloadBackup() {
  const text = JSON.stringify(makeBackup(localStorage), null, 1);
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = backupFileName();
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function later() {
  sessionStorage.setItem(DISMISS_KEY, '1');
  show.value = false;
}
</script>

<template>
  <aside v-if="show" class="move px-surface" :class="{ 'below-corner': belowCorner }" aria-labelledby="move-title">
    <p id="move-title" class="title">🏠 Word Rain đã chuyển sang <strong class="host">{{ NEW_HOST }}</strong></p>
    <p class="text">Địa chỉ này vẫn chạy, nhưng dữ liệu trên máy (profile, lớp, chuỗi ngày, huy hiệu, theme, ôn tập…) không tự sang địa chỉ mới. Bấm nút dưới để mang theo.</p>
    <div class="acts">
      <PixelButton variant="success" :disabled="busy" @click="move">{{ busy ? 'Đang đóng gói…' : 'Chuyển sang, mang theo dữ liệu' }}</PixelButton>
      <PixelButton size="sm" @click="later">Để sau</PixelButton>
    </div>
    <div v-if="fallback" class="fallback px-sunken" role="status">
      <p>
        {{ fallback === 'too-big' ? 'Dữ liệu nhiều quá, không gửi qua đường link được.' : 'Trình duyệt này không đóng gói được dữ liệu.' }}
        Làm theo 2 bước:
      </p>
      <ol>
        <li><PixelButton size="sm" variant="info" @click="downloadBackup">⬇ Tải file sao lưu</PixelButton></li>
        <li>
          Mở <a :href="`${NEW_ORIGIN}/profile`">{{ NEW_HOST }}/profile</a>, bấm <strong>Khôi phục từ file</strong> và chọn file vừa tải.
        </li>
      </ol>
    </div>
    <p class="note">Đã đăng nhập tài khoản email? Chỉ cần đăng nhập lại ở địa chỉ mới để kéo profile về.</p>
    <p v-if="standalone" class="note">Bạn đang mở <strong>app đã cài</strong> từ địa chỉ cũ: sau khi chuyển, bấm “Cài app” ở địa chỉ mới rồi gỡ app cũ.</p>
  </aside>
</template>

<style scoped>
.move {
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
  max-width: 800px;
  margin: var(--sp-2) auto 0;
  padding: var(--sp-3) var(--sp-4);
  background: var(--color-surface);
  color: var(--color-text);
  border: var(--border) solid var(--color-accent);
  box-shadow: var(--shadow);
}
.move.below-corner {
  margin-top: calc(48px + 2 * var(--sp-2));
}
.title {
  font-size: var(--fs-lg);
}
.host {
  color: var(--color-highlight);
  overflow-wrap: anywhere;
}
.text,
.note {
  font-size: var(--fs-sm);
  color: var(--color-text-muted);
}
.acts {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-2);
}
.fallback {
  padding: var(--sp-2) var(--sp-3);
  background: var(--color-surface-sunken);
  color: var(--color-text);
  border: 2px solid var(--color-border-dim);
}
.fallback ol {
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
  margin: var(--sp-2) 0 0;
  padding-left: var(--sp-6);
}
.fallback a {
  color: var(--color-info);
  overflow-wrap: anywhere;
}
</style>
