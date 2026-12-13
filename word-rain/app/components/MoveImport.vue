<script setup lang="ts">
/**
 * The new address, opened from the old one's "Chuyển sang" button: the
 * #wr-move=… fragment carries the old browser's backup (utils/moveHouse.ts).
 * Ask first, write only after "Nhập dữ liệu", then take the fragment out of
 * the address (history.replaceState) whatever the answer.
 */
import { nextTick, onMounted, ref, watch } from 'vue';
import { hasMovePackage, moveSummary, startMoveImport } from '../utils/moveHouse';

const props = defineProps<{
  /** the boot screen is gone: the question may show */
  active: boolean;
}>();

type Step = 'reading' | 'ask' | 'error' | 'done';
const step = ref<Step | null>(null);
const error = ref('');
const summary = ref<ReturnType<typeof moveSummary> | null>(null);
const existing = ref(0);
const dialogRef = ref<HTMLDialogElement | null>(null);
let job: ReturnType<typeof startMoveImport> | null = null;

function dropFragment() {
  history.replaceState(history.state, '', location.pathname + location.search);
}

onMounted(async () => {
  if (!hasMovePackage(location.hash)) return;
  step.value = 'reading';
  job = startMoveImport(localStorage, location.hash);
  const r = await job.preview;
  if (r.ok) {
    summary.value = moveSummary(r.backup);
    existing.value = job.existing();
    step.value = 'ask';
  } else {
    error.value = r.error;
    step.value = 'error';
    dropFragment();
  }
  open();
});

function open() {
  if (!props.active || !step.value || step.value === 'reading') return;
  void nextTick(() => {
    if (dialogRef.value && !dialogRef.value.open) dialogRef.value.showModal();
  });
}
watch(() => props.active, open);

function confirm() {
  if (!job?.confirm()) return;
  dropFragment();
  step.value = 'done';
}

function cancel() {
  dropFragment();
  close();
}

function close() {
  dialogRef.value?.close();
  const reload = step.value === 'done';
  step.value = null;
  // the profile, theme and settings are read when the app starts: start again with the imported data
  if (reload) location.reload();
}

const when = (iso: string) => (iso ? new Date(iso).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : 'không rõ lúc nào');
</script>

<template>
  <dialog v-if="step && step !== 'reading'" ref="dialogRef" class="move-dialog px-surface" aria-labelledby="move-q" @cancel.prevent="step === 'ask' ? cancel() : close()">
    <template v-if="step === 'ask' && summary">
      <h2 id="move-q" class="q">Nhập dữ liệu từ địa chỉ cũ?</h2>
      <p>
        Dữ liệu Word Rain mang từ địa chỉ cũ (lúc {{ when(summary.exportedAt) }}):
        <template v-if="summary.name"> bạn <strong>{{ summary.name }}</strong>,</template>
        <template v-if="summary.classes.length"> lớp {{ summary.classes.join(', ') }},</template>
        {{ summary.entries }} mục (chuỗi ngày, huy hiệu, theme, ôn tập…).
      </p>
      <p v-if="existing" class="warn">Máy này đã có {{ existing }} mục Word Rain ở địa chỉ mới: chúng sẽ được thay bằng dữ liệu mang sang.</p>
      <div class="acts">
        <PixelButton variant="success" @click="confirm">Nhập dữ liệu</PixelButton>
        <PixelButton @click="cancel">Không, bỏ qua</PixelButton>
      </div>
    </template>
    <template v-else-if="step === 'done'">
      <h2 id="move-q" class="q">✓ Đã nhập xong</h2>
      <p>Từ giờ dùng địa chỉ <strong>word-rain.chilonthon.com</strong>. Nếu đã cài app từ địa chỉ cũ, hãy bấm “Cài app” ở đây rồi gỡ app cũ.</p>
      <div class="acts"><PixelButton variant="primary" @click="close">Vào chơi</PixelButton></div>
    </template>
    <template v-else>
      <h2 id="move-q" class="q">Không nhập được dữ liệu</h2>
      <p class="warn">{{ error }}</p>
      <p>Chưa có gì bị ghi. Có thể tải file sao lưu ở địa chỉ cũ (trang Profile) rồi “Khôi phục từ file” ở đây.</p>
      <div class="acts"><PixelButton @click="close">Đóng</PixelButton></div>
    </template>
  </dialog>
</template>

<style scoped>
.move-dialog {
  width: min(440px, calc(100vw - 2 * var(--sp-4)));
  padding: var(--sp-5);
  background: var(--color-surface);
  color: var(--color-text);
  border: var(--border) solid var(--color-border);
  box-shadow: var(--shadow-lg);
}
.move-dialog::backdrop {
  background: rgb(0 0 0 / 0.6);
}
.move-dialog p + p,
.acts {
  margin-top: var(--sp-3);
}
.q {
  margin-bottom: var(--sp-3);
  font-size: var(--fs-lg);
}
.warn {
  color: var(--color-danger);
}
.acts {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-2);
}
</style>
