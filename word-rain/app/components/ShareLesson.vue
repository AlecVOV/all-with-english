<script setup lang="ts">
/**
 * "Chia sẻ" button + dialog: the lesson's /play/<id> link, a copy button and a
 * QR code to scan from the board. The QR library loads only when the dialog
 * opens. If the Clipboard API is missing or refused (old browser, http), the
 * link is selected in its field so it can be copied by hand.
 */
import { nextTick, ref, useId } from 'vue';
import { makeQr, playLink, type QrCode } from '../utils/qr';

const props = withDefaults(defineProps<{ wordSetId: string; title: string; size?: 'sm' | 'md' }>(), { size: 'md' });

const dialog = ref<HTMLDialogElement | null>(null);
const field = ref<HTMLInputElement | null>(null);
const copyBtn = ref<{ focus: () => void } | null>(null);
const link = ref('');
const qr = ref<QrCode | null>(null);
const qrError = ref(false);
const status = ref('');
const copied = ref(false);
const id = useId();
const sound = useSound();

async function open() {
  link.value = playLink(location.origin, props.wordSetId);
  status.value = '';
  copied.value = false;
  dialog.value?.showModal();
  await nextTick();
  copyBtn.value?.focus();
  if (!qr.value) {
    try {
      qr.value = await makeQr(link.value);
    } catch {
      qrError.value = true; // e.g. the chunk failed to download: the link still works
    }
  }
}

function selectLink() {
  field.value?.focus();
  field.value?.select();
}

async function copy() {
  try {
    if (!navigator.clipboard?.writeText) throw new Error('no clipboard');
    await navigator.clipboard.writeText(link.value);
    status.value = 'Đã chép link!';
    copied.value = true;
    sound.blip();
  } catch {
    selectLink();
    copied.value = false;
    status.value = 'Không chép tự động được: link đã được bôi đen, hãy bấm Ctrl+C (hoặc giữ ngón tay để chép).';
  }
}
</script>

<template>
  <PixelButton :size="size" variant="secondary" :aria-label="`Chia sẻ bài ${title}`" @click="open">Chia sẻ</PixelButton>
  <dialog ref="dialog" class="px-dialog px-surface" :aria-labelledby="`${id}-title`">
    <div class="body">
      <h2 :id="`${id}-title`" class="heading">Chia sẻ bài “{{ title }}”</h2>
      <p class="desc">Học sinh mở link hoặc quét mã QR để vào chơi thẳng bài này.</p>

      <div class="link-row">
        <label :for="`${id}-link`" class="sr-only">Link vào bài</label>
        <input :id="`${id}-link`" ref="field" class="link px-sunken" :value="link" readonly @focus="selectLink" />
        <PixelButton ref="copyBtn" variant="primary" @click="copy">Sao chép link</PixelButton>
      </div>
      <p class="status" :class="{ ok: copied }" role="status">{{ status }}</p>

      <figure class="qr-box">
        <svg
          v-if="qr"
          class="qr"
          :viewBox="`-4 -4 ${qr.size + 8} ${qr.size + 8}`"
          shape-rendering="crispEdges"
          role="img"
          :aria-label="`Mã QR của link ${link}`"
        >
          <rect class="qr-bg" x="-4" y="-4" :width="qr.size + 8" :height="qr.size + 8" />
          <path class="qr-fg" :d="qr.path" />
        </svg>
        <p v-else-if="qrError" class="qr-msg">Không tạo được mã QR, hãy dùng link ở trên.</p>
        <p v-else class="qr-msg">Đang tạo mã QR<span class="blink">_</span></p>
      </figure>

      <div class="actions">
        <PixelButton variant="secondary" @click="dialog?.close()">Đóng</PixelButton>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.px-dialog {
  width: min(460px, calc(100vw - 2 * var(--sp-4)));
  max-height: calc(100dvh - 2 * var(--sp-4));
  padding: 0;
  background: var(--color-surface);
  color: var(--color-text);
  border: var(--border) solid var(--color-border);
  box-shadow:
    inset 0 0 0 var(--border) var(--color-shadow),
    var(--shadow-lg);
}
.px-dialog::backdrop {
  background: var(--color-scanline);
  backdrop-filter: brightness(0.5);
}
.body {
  display: flex;
  flex-direction: column;
  gap: var(--sp-3);
  padding: var(--sp-6) var(--sp-5);
}
.heading {
  font-size: var(--fs-lg);
  overflow-wrap: anywhere;
}
.desc,
.status {
  font-size: var(--fs-md);
}
.status {
  min-height: 1.2em;
  color: var(--color-text-muted);
}
.status.ok {
  color: var(--color-success);
}
.link-row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-2);
}
.link {
  flex: 1 1 200px;
  min-width: 0;
  min-height: 44px;
  padding: var(--sp-1) var(--sp-2);
  background: var(--color-surface-sunken);
  color: var(--color-text);
  border: var(--border) solid var(--color-border-dim);
  font-family: var(--font-read);
  font-size: var(--fs-read);
}
.qr-box {
  display: grid;
  place-items: center;
  margin: 0;
  min-height: 120px;
}
.qr {
  width: min(240px, 70vw);
  height: auto;
  border: var(--border) solid var(--color-shadow);
}
/* QR must stay dark-on-light to scan */
.qr-bg {
  fill: var(--px-paper);
}
.qr-fg {
  fill: var(--color-text-on-light);
}
.qr-msg {
  font-size: var(--fs-md);
  color: var(--color-text-muted);
}
.actions {
  display: flex;
  justify-content: flex-end;
}
</style>
