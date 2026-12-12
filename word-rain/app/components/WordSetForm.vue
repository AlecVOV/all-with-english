<script setup lang="ts">
import { ref, computed } from 'vue';
import type { WordInput } from '../composables/useWordSets';
import { sortFolders, UNFILED_LABEL, type FolderLike } from '../utils/folders';

const props = withDefaults(
  defineProps<{
    initialTitle?: string;
    initialWords?: WordInput[];
    submitLabel?: string;
    /** folders to file the lesson in; the picker is hidden when there are none */
    folders?: FolderLike[];
    initialFolderId?: string | null;
  }>(),
  {
    initialTitle: '',
    initialWords: () => [],
    submitLabel: 'Lưu bài học',
    folders: () => [],
    initialFolderId: null,
  }
);

const emit = defineEmits<{
  /** folderId: '' = no folder; undefined when there was no picker (keep what the lesson has) */
  submit: [title: string, words: WordInput[], folderId: string | null | undefined];
}>();

const sortedFolders = computed(() => sortFolders(props.folders));
const folderId = ref(props.initialFolderId ?? '');

const title = ref(props.initialTitle);
const bulkText = ref(
  props.initialWords.map((w) => `${w.term} - ${w.meaning}`).join('\n')
);
// Each manual row carries its own key so v-for keeps inputs attached to the
// right row when one in the middle is removed (an index key would shift them).
interface ManualRow extends WordInput {
  key: number;
}
let nextRowKey = 0;
function makeRow(w: WordInput = { term: '', meaning: '' }): ManualRow {
  return { key: nextRowKey++, term: w.term, meaning: w.meaning };
}

const manualWords = ref<ManualRow[]>(
  props.initialWords.length ? props.initialWords.map((w) => makeRow(w)) : [makeRow()]
);
const mode = ref<'bulk' | 'manual'>('bulk');
const error = ref('');
const submitting = ref(false);

// Only treat "-"/"|" as the term/meaning separator when it has whitespace on
// both sides ("term - meaning"), so a hyphenated word like "hand-craft" (no
// surrounding spaces) stays intact instead of being split mid-word. Splits at
// just the first such separator so the meaning can itself contain " - ".
const SEPARATOR = /\s+[-|]\s+/;

function parseBulkText(text: string): WordInput[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const match = line.match(SEPARATOR);
      if (!match || match.index === undefined) {
        return { term: line, meaning: '' };
      }
      const term = line.slice(0, match.index).trim();
      const meaning = line.slice(match.index + match[0].length).trim();
      return { term, meaning };
    });
}

const bulkPreview = computed(() => parseBulkText(bulkText.value));

function addManualRow() {
  manualWords.value.push(makeRow());
}

function removeManualRow(index: number) {
  manualWords.value.splice(index, 1);
}

function validate(words: WordInput[]): string | null {
  if (!title.value.trim()) return 'Vui lòng nhập tên bài học';
  const cleaned = words.filter((w) => w.term.trim());
  if (cleaned.length === 0) return 'Vui lòng nhập ít nhất 1 từ vựng';
  for (const w of cleaned) {
    if (!w.meaning.trim()) return `Từ "${w.term}" chưa có nghĩa`;
  }
  const terms = cleaned.map((w) => w.term.trim().toLowerCase());
  const dup = terms.find((t, i) => terms.indexOf(t) !== i);
  if (dup) return `Từ "${dup}" bị trùng trong bài`;
  return null;
}

function handleSubmit() {
  error.value = '';
  const words = (mode.value === 'bulk' ? bulkPreview.value : manualWords.value).map((w) => ({
    term: w.term.trim(),
    meaning: w.meaning.trim(),
  }));

  const validationError = validate(words);
  if (validationError) {
    error.value = validationError;
    return;
  }

  submitting.value = true;
  emit('submit', title.value.trim(), words.filter((w) => w.term), props.folders.length ? folderId.value || null : undefined);
}

defineExpose({ setSubmitting: (v: boolean) => (submitting.value = v), setError: (msg: string) => (error.value = msg) });
</script>

<template>
  <form class="word-set-form" novalidate @submit.prevent="handleSubmit">
    <PixelPanel label="STAGE NAME">
      <PixelInput v-model="title" label="Tên bài học" placeholder="Ví dụ: Unit 1 - Family" required />
      <label v-if="sortedFolders.length" class="folder-field">
        <span>Thư mục</span>
        <select v-model="folderId" class="px-select px-sunken">
          <option value="">{{ UNFILED_LABEL }}</option>
          <option v-for="f in sortedFolders" :key="f.id" :value="f.id">📁 {{ f.title }}</option>
        </select>
      </label>
    </PixelPanel>

    <PixelPanel label="WORDS">
      <div class="mode-tabs" role="group" aria-label="Cách nhập từ">
        <button type="button" class="tab px-sunken" :aria-pressed="mode === 'bulk'" @click="mode = 'bulk'">Nhập nhanh</button>
        <button type="button" class="tab px-sunken" :aria-pressed="mode === 'manual'" @click="mode = 'manual'">Nhập từng cặp</button>
      </div>

      <div v-if="mode === 'bulk'" class="bulk-mode">
        <PixelInput
          v-model="bulkText"
          multiline
          readable
          :rows="10"
          label="Mỗi dòng 1 từ: “từ - nghĩa” hoặc “từ | nghĩa”"
          placeholder="apple - quả táo&#10;banana - quả chuối"
          spellcheck="false"
          autocapitalize="off"
        />
        <p class="preview" aria-live="polite">
          Xem trước: <span class="font-arcade count">{{ bulkPreview.filter((w) => w.term).length }}</span> từ
        </p>
      </div>

      <div v-else class="manual-mode">
        <div v-for="(w, i) in manualWords" :key="w.key" class="manual-row">
          <span class="row-no font-arcade" aria-hidden="true">{{ String(i + 1).padStart(2, '0') }}</span>
          <PixelInput v-model="w.term" readable placeholder="Từ" :aria-label="`Từ số ${i + 1}`" autocapitalize="off" />
          <PixelInput v-model="w.meaning" readable placeholder="Nghĩa" :aria-label="`Nghĩa số ${i + 1}`" />
          <button type="button" class="remove-btn" :aria-label="`Xoá dòng ${i + 1}`" @click="removeManualRow(i)">✕</button>
        </div>
        <PixelButton size="sm" @click="addManualRow">+ Thêm dòng</PixelButton>
      </div>
    </PixelPanel>

    <p v-if="error" class="alert" role="alert">{{ error }}</p>

    <PixelButton type="submit" variant="success" size="lg" block :disabled="submitting">
      {{ submitting ? 'Đang lưu…' : submitLabel }}
    </PixelButton>
  </form>
</template>

<style scoped>
.word-set-form {
  display: flex;
  flex-direction: column;
  gap: var(--sp-6);
}
.mode-tabs {
  display: flex;
  margin-bottom: var(--sp-4);
}
.tab {
  min-height: 44px;
  padding: var(--sp-1) var(--sp-4);
  background: var(--color-surface-sunken);
  color: var(--color-text-muted);
  border: var(--border) solid var(--color-border-dim);
  font-size: var(--fs-md);
  cursor: pointer;
}
.tab + .tab {
  border-left: 0;
}
.tab[aria-pressed='true'] {
  background: var(--color-accent);
  color: var(--color-text-on-light);
  border-color: var(--color-shadow);
}
.preview {
  margin-top: var(--sp-2);
  font-size: var(--fs-md);
  color: var(--color-text-muted);
}
.count {
  color: var(--color-highlight);
  font-size: var(--fs-arcade-sm);
}
.manual-mode {
  display: flex;
  flex-direction: column;
  gap: var(--sp-3);
  align-items: flex-start;
}
.manual-row {
  display: grid;
  grid-template-columns: auto 1fr 1fr 48px;
  align-items: center;
  gap: var(--sp-2);
  width: 100%;
}
.row-no {
  font-size: var(--fs-arcade-xs);
  color: var(--color-text-muted);
}
.remove-btn {
  width: 48px;
  height: 48px;
  background: var(--color-danger-bg);
  color: var(--color-text-on-danger);
  border: var(--border) solid var(--color-shadow);
  font-size: var(--fs-md);
  cursor: pointer;
}
@media (max-width: 480px) {
  .manual-row {
    grid-template-columns: 1fr 48px;
  }
  .row-no {
    grid-column: 1 / -1;
  }
  .manual-row > :nth-child(3) {
    grid-column: 1;
  }
  .remove-btn {
    grid-column: 2;
    grid-row: 2 / span 2;
    height: 100%;
  }
}
.folder-field {
  display: flex;
  flex-direction: column;
  gap: var(--sp-1);
  margin-top: var(--sp-3);
  font-size: var(--fs-md);
}
.px-select {
  min-height: 48px;
  padding: 0 var(--sp-2);
  background: var(--color-surface-sunken);
  color: var(--color-text);
  border: var(--border) solid var(--color-border-dim);
  font: inherit;
  font-size: var(--fs-md);
}
</style>
