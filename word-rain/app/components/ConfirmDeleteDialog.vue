<script setup lang="ts">
/**
 * "Type the lesson's name to delete it" — a native <dialog> opened with
 * showModal(), so the browser traps focus and closes it on Esc. The delete
 * button stays disabled until the typed name matches (see titleMatches).
 * Open it by passing the lesson's title; null closes it.
 */
import { computed, nextTick, ref, useId, watch } from 'vue';
import { titleMatches } from '../utils/titleMatch';

const props = withDefaults(
  defineProps<{
    title: string | null;
    /** what is deleted, lower case: "bài học", "lớp" */
    noun?: string;
    /** what else goes with it / what stays */
    detail?: string;
  }>(),
  { noun: 'bài học', detail: 'và toàn bộ từ của nó sẽ bị xoá vĩnh viễn, không khôi phục được.' },
);
const nounCap = computed(() => props.noun.charAt(0).toUpperCase() + props.noun.slice(1));
const emit = defineEmits<{ confirm: []; cancel: [] }>();

const dialog = ref<HTMLDialogElement | null>(null);
const input = ref<{ focus: () => void } | null>(null);
const typed = ref('');
const id = useId();
const ok = computed(() => props.title !== null && titleMatches(typed.value, props.title));

watch(
  () => props.title,
  async (title) => {
    const el = dialog.value;
    if (!el) return;
    if (title !== null && !el.open) {
      typed.value = '';
      el.showModal();
      await nextTick();
      input.value?.focus();
    } else if (title === null && el.open) {
      el.close();
    }
  },
  { flush: 'post' },
);

// Esc, the Huỷ button and a successful confirm all end in the native close event.
let confirmed = false;
function onClose() {
  if (confirmed) {
    confirmed = false;
    return;
  }
  emit('cancel');
}

function submit() {
  if (!ok.value) return;
  confirmed = true;
  dialog.value?.close();
  emit('confirm');
}
</script>

<template>
  <dialog
    ref="dialog"
    class="px-dialog px-surface"
    :aria-labelledby="`${id}-title`"
    :aria-describedby="`${id}-desc`"
    @close="onClose"
  >
    <form class="body" @submit.prevent="submit">
      <h2 :id="`${id}-title`" class="heading">Xoá {{ noun }}?</h2>
      <p :id="`${id}-desc`" class="desc">
        {{ nounCap }} <strong class="name">“{{ title }}”</strong> {{ detail }} Gõ lại đúng tên {{ noun }} để xác nhận.
      </p>
      <PixelInput
        ref="input"
        v-model="typed"
        :label="`Tên ${noun}`"
        autocomplete="off"
        autocapitalize="off"
        spellcheck="false"
        :placeholder="title ?? ''"
      />
      <div class="actions">
        <PixelButton variant="secondary" @click="dialog?.close()">Huỷ</PixelButton>
        <PixelButton type="submit" variant="danger" :disabled="!ok">Xoá vĩnh viễn</PixelButton>
      </div>
    </form>
  </dialog>
</template>

<style scoped>
.px-dialog {
  width: min(520px, calc(100vw - 2 * var(--sp-4)));
  max-height: calc(100dvh - 2 * var(--sp-4));
  padding: 0;
  background: var(--color-surface);
  color: var(--color-text);
  border: var(--border) solid var(--color-danger);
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
  gap: var(--sp-4);
  padding: var(--sp-6) var(--sp-5);
}
.heading {
  font-size: var(--fs-lg);
  color: var(--color-danger);
}
.desc {
  font-size: var(--fs-md);
}
.name {
  font-weight: 400;
  color: var(--color-highlight);
  overflow-wrap: anywhere;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--sp-3);
}
</style>
