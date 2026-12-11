<script setup lang="ts">
/**
 * Theme picker: one small preview card per theme (its colors, an icon, its
 * name). Picking applies at once. Opened from the home page and from the
 * settings popover through useTheme().pickerOpen.
 */
import { nextTick, ref, watch } from 'vue';
import { THEME_IDS, THEMES } from '../themes';

const { theme, pickerOpen, setTheme } = useTheme();
const sound = useSound();
const dialog = ref<HTMLDialogElement | null>(null);

watch(pickerOpen, async (open) => {
  await nextTick();
  if (open && !dialog.value?.open) dialog.value?.showModal();
  if (!open && dialog.value?.open) dialog.value.close();
});

function pick(id: (typeof THEME_IDS)[number]) {
  setTheme(id);
  sound.blip();
}

/** the theme's own colors on its preview card, whatever the current theme is */
function swatch(id: (typeof THEME_IDS)[number]) {
  const t = THEMES[id];
  return {
    '--pv-bg': t.preview[0],
    '--pv-card': t.preview[1],
    '--pv-accent': t.preview[2],
    '--t-d1': t.deco[0],
    '--t-d2': t.deco[1],
    '--t-d3': t.deco[2],
    '--t-d4': t.deco[3],
  };
}
</script>

<template>
  <dialog ref="dialog" class="theme-dialog px-surface" aria-labelledby="theme-title" @close="pickerOpen = false">
    <div class="head">
      <h2 id="theme-title" class="title">Chọn theme</h2>
      <PixelButton size="sm" @click="pickerOpen = false">Đóng</PixelButton>
    </div>
    <p class="note">Áp dụng ngay, chỉ lưu trên máy này.</p>
    <ul class="grid" role="radiogroup" aria-labelledby="theme-title">
      <li v-for="id in THEME_IDS" :key="id">
        <button
          type="button"
          class="theme-card"
          role="radio"
          :aria-checked="theme === id"
          :style="swatch(id)"
          @click="pick(id)"
        >
          <span class="preview" aria-hidden="true">
            <span class="pv-card" />
            <span class="pv-accent" />
            <PixelMedal v-if="id === 'arcade'" flame :size="22" class="pv-icon" />
            <ThemeIcon v-else :art="THEMES[id].icons[0]?.art ?? THEMES[id].streak" :size="24" class="pv-icon" />
          </span>
          <span class="name">{{ THEMES[id].name }}</span>
          <span v-if="theme === id" class="check" aria-hidden="true">✓</span>
        </button>
      </li>
    </ul>
  </dialog>
</template>

<style scoped>
.theme-dialog {
  width: min(680px, calc(100vw - 2 * var(--sp-4)));
  max-height: calc(100dvh - 2 * var(--sp-4));
  padding: var(--sp-5);
  background: var(--color-surface);
  border: var(--border) solid var(--color-outline);
  box-shadow: var(--shadow-lg);
}
.theme-dialog::backdrop {
  background: rgb(5 6 13 / 0.7);
}
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-3);
}
.title {
  font-size: var(--fs-lg);
}
.note {
  margin: var(--sp-1) 0 var(--sp-4);
  font-size: var(--fs-sm);
  color: var(--color-text-muted);
}
.grid {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
  gap: var(--sp-3);
}
.theme-card {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
  width: 100%;
  min-height: 48px;
  padding: var(--sp-2);
  background: var(--color-surface);
  color: var(--color-text);
  border: var(--border) solid var(--color-border-dim);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.theme-card[aria-checked='true'] {
  border-color: var(--color-outline);
  box-shadow: 0 0 0 2px var(--color-focus);
}
.preview {
  position: relative;
  display: block;
  height: 56px;
  background: var(--pv-bg);
  border: 2px solid var(--color-shadow);
}
.pv-card {
  position: absolute;
  left: 8px;
  top: 8px;
  width: 56px;
  height: 36px;
  background: var(--pv-card);
  border: 2px solid var(--color-shadow);
}
.pv-accent {
  position: absolute;
  left: 16px;
  top: 30px;
  width: 30px;
  height: 10px;
  background: var(--pv-accent);
}
.pv-icon {
  position: absolute;
  right: 8px;
  top: 12px;
}
.name {
  font-size: var(--fs-md);
  line-height: 1.1;
}
.check {
  position: absolute;
  top: 4px;
  right: 6px;
  padding: 0 4px;
  background: var(--color-accent);
  color: var(--color-text-on-accent);
  font-size: var(--fs-sm);
}
</style>
