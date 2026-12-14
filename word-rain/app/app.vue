<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref } from 'vue';
import { usingOfflineCopy } from './composables/useWordSets';
import { bootRoute, loadRole, saveRole } from './utils/role';
import { browserStore } from './utils/localStore';
import { isOldHost } from './utils/moveHouse';

const { soundOn, musicOn, volume } = useSettings();
/** The slider works in whole percent, the setting in 0–1. */
const volumePct = computed({
  get: () => Math.round(volume.value * 100),
  set: (v: number) => (volume.value = Math.min(100, Math.max(0, v)) / 100),
});
const sound = useSound();
const speech = useSpeech();
const route = useRoute();
// applies the saved theme (data-theme on <html>) as soon as the app starts
const { pickerOpen } = useTheme();

// Arcade boot screen once per page load. It asks "student or teacher?" only
// when the visit starts on the home page: a shared lesson link is a student's.
// The landing page (/gioi-thieu) is for visitors from a shared link: no boot screen there.
const booting = ref(!route.path.startsWith('/gioi-thieu'));
const askRole = ref(false);
/** round 9: a signed-in teacher who chose "Giáo viên" before goes straight to /teacher */
const straightToTeacher = ref(false);
function bootDone(role: 'student' | 'teacher' | null) {
  booting.value = false;
  if (role) saveRole(browserStore(), role);
  if (role === 'teacher' || (role === null && straightToTeacher.value)) void navigateTo('/teacher');
}
// teachers/admins: "Quản lý lớp" on every page (StaffBar); it follows the session, so signing out hides it at once
const { isTeacher, ensureSession } = useTeacher();
const showStaffBar = computed(() => isTeacher.value && !booting.value && !route.path.startsWith('/gioi-thieu'));
// round 9: the old address shows "Word Rain đã chuyển…" (MoveBanner decides by hostname)
const onOldHost = ref(false);
const moveBannerShown = ref(false);

// Browsers allow audio only after a user gesture: create the AudioContext on
// the first tap or key press anywhere.
function unlockAudio() {
  sound.unlock();
  speech.prime();
  window.removeEventListener('pointerdown', unlockAudio);
  window.removeEventListener('keydown', unlockAudio);
}

onMounted(() => {
  askRole.value = route.path === '/';
  onOldHost.value = isOldHost(location.hostname);
  if (askRole.value && loadRole(browserStore()) === 'teacher') {
    // the boot screen asks only after PRESS START and loading: the session is known by then
    void ensureSession().then(() => {
      if (bootRoute(loadRole(browserStore()), isTeacher.value) === 'teacher') {
        straightToTeacher.value = true;
        askRole.value = false;
      }
    });
  }
  window.addEventListener('pointerdown', unlockAudio);
  window.addEventListener('keydown', unlockAudio);
});
onBeforeUnmount(unlockAudio);

function toggleSound() {
  soundOn.value = !soundOn.value;
  sound.blip();
}

function toggleMusic() {
  musicOn.value = !musicOn.value;
  sound.blip();
}
</script>

<template>
  <div :class="{ 'has-staff-bar': showStaffBar, 'has-move-banner': moveBannerShown && !showStaffBar }">
    <NuxtRouteAnnouncer />
    <BootScreen v-if="booting" :ask-role="askRole" @done="bootDone" />
    <div class="audio-controls" :inert="booting">
      <!-- native popover: Esc and a click outside close it, focus returns to the button -->
      <button type="button" class="corner-btn px-sunken" popovertarget="volume-popover" title="Âm lượng">
        <svg viewBox="0 0 16 16" width="24" height="24" aria-hidden="true" shape-rendering="crispEdges">
          <path fill="currentColor" d="M1 3h14v2H1zM1 11h14v2H1zM4 1h3v6H4zM9 9h3v6H9z" />
        </svg>
        <span class="sr-only">Âm lượng</span>
      </button>
      <button
        type="button"
        class="corner-btn sound-toggle px-sunken"
        :aria-pressed="musicOn"
        :title="musicOn ? 'Đang bật nhạc nền — bấm để tắt' : 'Đang tắt nhạc nền — bấm để bật'"
        @click="toggleMusic"
      >
        <svg viewBox="0 0 16 16" width="24" height="24" aria-hidden="true" shape-rendering="crispEdges">
          <path fill="currentColor" d="M6 1h9v2H8v9H7v2H6v1H2v-1H1v-3h1v-1h4V3zM13 3h2v8h-1v2h-1v1H9v-1H8v-3h1V9h4z" />
          <path v-if="!musicOn" fill="currentColor" d="M1 1h2v2h2v2h2v2h2v2h2v2h2v2h2v2h-2v-2h-2v-2H9V9H7V7H5V5H3V3H1z" />
        </svg>
        <span class="sr-only">Nhạc nền</span>
      </button>
      <button
        type="button"
        class="corner-btn sound-toggle px-sunken"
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
    </div>
    <div id="volume-popover" popover class="volume-popover px-surface">
      <label for="volume-range" class="volume-label">
        Âm lượng <span class="font-arcade pct">{{ volumePct }}%</span>
      </label>
      <input
        id="volume-range"
        v-model.number="volumePct"
        type="range"
        min="0"
        max="100"
        step="5"
        class="volume-range"
        @change="sound.blip()"
      />
      <p v-if="!soundOn" class="volume-off">Đang tắt tiếng — bấm nút loa để bật.</p>
      <PixelButton class="theme-btn" variant="info" size="sm" block @click="pickerOpen = true">🎨 Đổi theme</PixelButton>
    </div>
    <div :inert="booting">
      <StaffBar v-if="showStaffBar" />
      <MoveBanner v-if="onOldHost" :below-corner="!showStaffBar" @shown="(v: boolean) => (moveBannerShown = v)" />
      <NuxtPage />
    </div>
    <KeyDebug v-if="route.query.debug === 'keys'" />
    <BadgeToast />
    <ThemeParticles />
    <ThemeDialog />
    <MoveImport :active="!booting" />
    <MaintenanceScreen />
    <ApiNotice />
    <p v-if="usingOfflineCopy" class="offline-bar" role="status">Đang offline: dùng bài đã lưu trên máy. Kết quả chưa gửi được cho giáo viên.</p>
  </div>
</template>

<style scoped>
.offline-bar {
  position: fixed;
  left: 0;
  right: 0;
  top: 0;
  z-index: 60;
  padding: var(--sp-1) var(--sp-4);
  background: var(--color-accent);
  color: var(--color-text-on-light);
  font-size: var(--fs-sm);
  text-align: center;
}
/* absolute, not fixed: scrolls away with the page header instead of
   covering the game HUD ("Kết thúc") when the page is scrolled */
.audio-controls {
  position: absolute;
  top: var(--sp-2);
  right: var(--sp-2);
  z-index: 50;
  display: flex;
  gap: var(--sp-2);
}
.corner-btn {
  display: grid;
  place-items: center;
  width: 48px;
  height: 48px;
  padding: 0;
  background: var(--color-surface-sunken);
  color: var(--color-highlight);
  border: var(--border) solid var(--color-border);
  box-shadow: var(--shadow);
  cursor: pointer;
}
.corner-btn:active {
  transform: translate(4px, 4px);
  box-shadow: none;
}
.sound-toggle[aria-pressed='false'] {
  color: var(--color-text-muted);
  border-color: var(--color-border-dim);
}
.volume-popover {
  /* the popover sits in the top layer: place it under the corner buttons */
  position: absolute;
  inset: auto;
  top: calc(var(--sp-2) + 48px + var(--sp-2));
  right: var(--sp-2);
  margin: 0;
  width: min(280px, calc(100vw - 2 * var(--sp-2)));
  padding: var(--sp-4);
  background: var(--color-surface);
  color: var(--color-text);
  border: var(--border) solid var(--color-border);
  box-shadow:
    inset 0 0 0 var(--border) var(--color-shadow),
    var(--shadow-lg);
}
.volume-label {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  font-size: var(--fs-md);
}
.pct {
  color: var(--color-highlight);
  font-size: var(--fs-arcade-sm);
}
.volume-range {
  width: 100%;
  height: 32px;
  margin: var(--sp-2) 0 0;
  accent-color: var(--color-accent);
  cursor: pointer;
}
.theme-btn {
  margin-top: var(--sp-3);
}
.volume-off {
  margin-top: var(--sp-2);
  font-size: var(--fs-sm);
  color: var(--color-text-muted);
}
</style>
