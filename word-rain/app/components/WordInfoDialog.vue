<script setup lang="ts">
/** A word from the chain: its lesson meaning (if any), pronunciation and an example. */
import { nextTick, ref, watch } from 'vue';

const props = defineProps<{ word: string | null; meaning?: string | null; pos?: string | null }>();
const emit = defineEmits<{ close: [] }>();
const dialog = ref<HTMLDialogElement | null>(null);

watch(
  () => props.word,
  async (w) => {
    await nextTick();
    if (w && !dialog.value?.open) dialog.value?.showModal();
    if (!w && dialog.value?.open) dialog.value.close();
  },
);
</script>

<template>
  <dialog ref="dialog" class="word-dialog px-surface" aria-labelledby="wd-title" @close="emit('close')">
    <template v-if="word">
      <h2 id="wd-title" v-fit-text="{ min: 12 }" class="title font-arcade">{{ word }}</h2>
      <p v-if="meaning" class="meaning">{{ meaning }}</p>
      <WordInfo :term="word" :pos="pos" />
      <PixelButton class="close" @click="emit('close')">Đóng</PixelButton>
    </template>
  </dialog>
</template>

<style scoped>
.word-dialog {
  width: min(420px, calc(100vw - 2 * var(--sp-4)));
  padding: var(--sp-5);
  background: var(--color-surface);
  border: var(--border) solid var(--color-outline);
  box-shadow: var(--shadow-lg);
  text-align: center;
}
.word-dialog::backdrop {
  background: rgb(5 6 13 / 0.7);
}
.title {
  margin-bottom: var(--sp-2);
  color: var(--color-highlight);
  font-size: var(--fs-arcade-lg);
}
.meaning {
  margin-bottom: var(--sp-3);
  font-size: var(--fs-lg);
}
.close {
  margin-top: var(--sp-4);
}
</style>
