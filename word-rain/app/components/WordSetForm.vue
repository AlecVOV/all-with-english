<script setup lang="ts">
import { ref, computed } from 'vue';
import type { WordInput } from '../composables/useWordSets';
import { sortFolders, UNFILED_LABEL, type FolderLike } from '../utils/folders';
import { normalizePos, parseWordFile, parseWordLines, POS_LIST, POS_MAX, posShort } from '../utils/wordLine';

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
/**
 * A word as a line of the quick entry: "term - pos - meaning"; without a
 * part of speech "term - - meaning", so an old meaning such as "(n) quả táo"
 * stays as it is (only "Tách loại từ" moves it, on purpose).
 */
const toLine = (w: WordInput) => (w.pos ? `${w.term} - ${w.pos} - ${w.meaning}` : `${w.term} - - ${w.meaning}`);
const bulkText = ref(props.initialWords.map(toLine).join('\n'));
// Each manual row carries its own key so v-for keeps inputs attached to the
// right row when one in the middle is removed (an index key would shift them).
interface ManualRow extends Omit<WordInput, 'pos'> {
  key: number;
  /** typed or picked (a datalist of the standard names); '' = none */
  pos: string;
}
let nextRowKey = 0;
function makeRow(w: WordInput = { term: '', meaning: '', pos: null }): ManualRow {
  return { key: nextRowKey++, term: w.term, meaning: w.meaning, pos: w.pos ?? '' };
}

const manualWords = ref<ManualRow[]>(
  props.initialWords.length ? props.initialWords.map((w) => makeRow(w)) : [makeRow()]
);
const mode = ref<'bulk' | 'manual'>('bulk');
const error = ref('');
const submitting = ref(false);

// one format everywhere (utils/wordLine.ts): "term - pos - meaning", older "term - meaning" too
const bulkPreview = computed<WordInput[]>(() => parseWordLines(bulkText.value));
/** a part of speech we do not recognise (still saved as written) */
const unknownPos = (pos: string | null | undefined) => !!pos && !normalizePos(pos);
const missingPos = computed(() => bulkPreview.value.filter((w) => w.term && (!w.pos || unknownPos(w.pos))).length);

// ---------- import a .txt / .csv file (same parser) ----------
const fileMsg = ref('');
async function importFile(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  if (file.size > 1_000_000) {
    fileMsg.value = 'File quá lớn (tối đa 1 MB).';
    return;
  }
  const words = parseWordFile(file.name, await file.text());
  if (!words.length) {
    fileMsg.value = `Không đọc được từ nào trong “${file.name}”.`;
    return;
  }
  const lines = words.map((w) => toLine({ term: w.term, meaning: w.meaning, pos: w.pos }));
  bulkText.value = [bulkText.value.trim(), ...lines].filter(Boolean).join('\n');
  mode.value = 'bulk';
  fileMsg.value = `Đã thêm ${words.length} từ từ “${file.name}”. Xem lại bảng bên dưới rồi lưu.`;
}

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
  const words = (mode.value === 'bulk' ? bulkPreview.value : manualWords.value).map((w) => {
    const raw = (w.pos ?? '').trim();
    return { term: w.term.trim(), meaning: w.meaning.trim(), pos: raw ? (normalizePos(raw) ?? raw) : null };
  });
  const longPos = words.find((w) => w.pos && w.pos.length > POS_MAX);
  if (longPos) {
    error.value = `Loại từ của “${longPos.term}” quá dài (tối đa ${POS_MAX} ký tự).`;
    return;
  }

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
          label="Mỗi dòng 1 từ: “từ - loại từ - nghĩa” (loại từ có thể bỏ trống)"
          placeholder="beauty - noun - vẻ đẹp&#10;beautiful - adjective - đẹp&#10;give up - phrasal verb - từ bỏ&#10;apple - - quả táo"
          spellcheck="false"
          autocapitalize="off"
        />
        <p class="hint">
          Loại từ: noun, verb, adjective, adverb, phrasal verb, phrase… (viết tắt n, v, adj, adv hoặc “danh từ”, “tính từ” cũng được).
          Dòng cũ “từ - nghĩa” vẫn dùng được; “apple - (n) quả táo” sẽ được tách loại từ. Dán từ Excel (3 cột) cũng được.
        </p>
        <p class="preview" aria-live="polite">
          Xem trước: <span class="font-arcade count">{{ bulkPreview.filter((w) => w.term).length }}</span> từ
          <template v-if="missingPos"> · <span class="warn-text">{{ missingPos }} dòng chưa có loại từ (hoặc không nhận ra), vẫn lưu được</span></template>
        </p>
        <div v-if="bulkPreview.length" class="preview-wrap">
          <table class="preview-table">
            <thead>
              <tr><th scope="col">Từ</th><th scope="col">Loại</th><th scope="col">Nghĩa</th></tr>
            </thead>
            <tbody>
              <tr v-for="(w, i) in bulkPreview" :key="i" :class="{ warn: w.term && (!w.pos || unknownPos(w.pos)) }">
                <td class="t">{{ w.term }}</td>
                <td class="p">{{ w.pos ? (normalizePos(w.pos) ? `${w.pos} ${posShort(w.pos)}` : `${w.pos} ?`) : '—' }}</td>
                <td>{{ w.meaning || '—' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div v-else class="manual-mode">
        <div v-for="(w, i) in manualWords" :key="w.key" class="manual-row">
          <span class="row-no font-arcade" aria-hidden="true">{{ String(i + 1).padStart(2, '0') }}</span>
          <PixelInput v-model="w.term" readable placeholder="Từ" :aria-label="`Từ số ${i + 1}`" autocapitalize="off" />
          <PixelInput v-model="w.pos" readable placeholder="Loại từ" list="pos-options" :aria-label="`Loại từ số ${i + 1}`" autocapitalize="off" autocomplete="off" />
          <PixelInput v-model="w.meaning" readable placeholder="Nghĩa" :aria-label="`Nghĩa số ${i + 1}`" />
          <button type="button" class="remove-btn" :aria-label="`Xoá dòng ${i + 1}`" @click="removeManualRow(i)">✕</button>
        </div>
        <PixelButton size="sm" @click="addManualRow">+ Thêm dòng</PixelButton>
        <datalist id="pos-options">
          <option v-for="p in POS_LIST" :key="p" :value="p" />
        </datalist>
      </div>

      <div class="file-row">
        <label class="file-btn px-sunken">
          📄 Nhập từ file .txt/.csv
          <input type="file" accept=".txt,.csv,text/plain,text/csv" class="sr-only" @change="importFile" />
        </label>
        <p v-if="fileMsg" class="hint" role="status">{{ fileMsg }}</p>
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
  grid-template-columns: auto 1fr minmax(90px, 0.6fr) 1fr 48px;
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
  .manual-row > :nth-child(3),
  .manual-row > :nth-child(4) {
    grid-column: 1;
  }
  .remove-btn {
    grid-column: 2;
    grid-row: 2 / span 3;
    height: 100%;
  }
}
.hint {
  margin-top: var(--sp-2);
  color: var(--color-text-muted);
  font-size: var(--fs-sm);
}
.warn-text {
  color: var(--color-warm);
}
.preview-wrap {
  max-height: 320px;
  margin-top: var(--sp-2);
  overflow: auto;
  border: 2px solid var(--color-border-dim);
}
.preview-table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--fs-sm);
}
.preview-table th,
.preview-table td {
  padding: 2px var(--sp-2);
  border-bottom: 1px solid var(--color-border-dim);
  text-align: left;
  vertical-align: top;
  overflow-wrap: break-word;
}
.preview-table th {
  color: var(--color-text-muted);
  font-weight: normal;
}
.preview-table .t {
  color: var(--color-highlight);
}
.preview-table .p {
  color: var(--color-info);
  white-space: nowrap;
}
/* no part of speech, or one we do not recognise: still saved */
.preview-table tr.warn td {
  background: var(--color-surface-sunken);
  box-shadow: inset 4px 0 0 var(--color-warm);
}
.preview-table tr.warn .p {
  color: var(--color-warm);
}
.file-row {
  margin-top: var(--sp-4);
}
.file-btn {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  padding: 0 var(--sp-3);
  background: var(--color-surface-sunken);
  border: var(--border) solid var(--color-border-dim);
  cursor: pointer;
}
.file-btn:focus-within {
  outline: var(--border) solid var(--color-focus);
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
