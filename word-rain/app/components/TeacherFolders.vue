<script setup lang="ts">
/**
 * Teacher page: lesson folders. Create, rename, move up/down, delete (its
 * lessons go back to "Chưa xếp thư mục", never deleted), and pick several
 * lessons to move into a folder at once. The parent owns the lists; this
 * emits the new ones after each change.
 */
import { computed, ref } from 'vue';
import type { Folder } from '../composables/useFolders';
import { groupByFolder, moveFolder, nextFolderOrder, sortFolders, UNFILED_LABEL } from '../utils/folders';

type Lesson = { id: string; title: string; folderId?: string | null; createdAt?: string | null };

const props = defineProps<{ folders: Folder[]; lessons: Lesson[] }>();
const emit = defineEmits<{ 'update:folders': [Folder[]]; 'update:lessons': [Lesson[]] }>();

const api = useFolders();
const sorted = computed(() => sortFolders(props.folders));
const grouped = computed(() => groupByFolder(props.lessons, props.folders));

const busy = ref(false);
const error = ref('');
const done = ref('');
const newTitle = ref('');
const editingId = ref<string | null>(null);
const editTitle = ref('');
const pendingDelete = ref<Folder | null>(null);
const picked = ref<string[]>([]);
const target = ref('');

async function run(task: () => Promise<void>, ok = '') {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  done.value = '';
  try {
    await task();
    done.value = ok;
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}

function add() {
  const title = newTitle.value.trim();
  if (!title) return;
  void run(async () => {
    const f = await api.createFolder({ title, order: nextFolderOrder(props.folders) });
    emit('update:folders', [...props.folders, f]);
    newTitle.value = '';
  }, `Đã tạo thư mục “${title}”.`);
}

function startRename(f: Folder) {
  editingId.value = f.id;
  editTitle.value = f.title;
}

function saveRename(f: Folder) {
  const title = editTitle.value.trim();
  if (!title || title === f.title) {
    editingId.value = null;
    return;
  }
  void run(async () => {
    const updated = await api.updateFolder({ id: f.id, title });
    emit('update:folders', props.folders.map((x) => (x.id === f.id ? { ...x, ...updated } : x)));
    editingId.value = null;
  });
}

function move(f: Folder, dir: -1 | 1) {
  const writes = moveFolder(props.folders, f.id, dir);
  if (!writes.length) return;
  void run(async () => {
    for (const w of writes) await api.updateFolder(w);
    const order = new Map(writes.map((w) => [w.id, w.order]));
    emit('update:folders', props.folders.map((x) => (order.has(x.id) ? { ...x, order: order.get(x.id)! } : x)));
  });
}

function confirmDelete() {
  const f = pendingDelete.value;
  pendingDelete.value = null;
  if (!f) return;
  void run(async () => {
    await api.deleteFolder(f.id);
    emit('update:folders', props.folders.filter((x) => x.id !== f.id));
    emit('update:lessons', props.lessons.map((l) => (l.folderId === f.id ? { ...l, folderId: null } : l)));
  }, `Đã xoá thư mục “${f.title}”. Các bài trong đó chuyển về “${UNFILED_LABEL}”.`);
}

function moveLessons() {
  const ids = [...picked.value];
  if (!ids.length) return;
  const folderId = target.value || null;
  const name = folderId ? `“${props.folders.find((f) => f.id === folderId)?.title}”` : `“${UNFILED_LABEL}”`;
  void run(async () => {
    await api.fileLessons(ids, folderId);
    const moved = new Set(ids);
    emit('update:lessons', props.lessons.map((l) => (moved.has(l.id) ? { ...l, folderId } : l)));
    picked.value = [];
  }, `Đã chuyển ${ids.length} bài vào ${name}.`);
}

/** every lesson group, for the checkbox list: folders in order, then unfiled */
const lessonGroups = computed(() => [
  ...grouped.value.folders.map((g) => ({ key: g.folder.id, label: `📁 ${g.folder.title}`, lessons: g.lessons })),
  { key: '', label: UNFILED_LABEL, lessons: grouped.value.unfiled },
]);
</script>

<template>
  <PixelPanel class="folders px-surface">
    <p class="note">Thư mục gom các bài trên trang chủ (một cấp: thư mục → bài). Xoá thư mục không xoá bài nào.</p>

    <form class="row" @submit.prevent="add">
      <PixelInput v-model="newTitle" label="Thư mục mới" placeholder="Ví dụ: Từ vựng lớp 9" maxlength="60" class="grow" />
      <PixelButton type="submit" variant="success" :disabled="busy || !newTitle.trim()">+ Tạo thư mục</PixelButton>
    </form>

    <ol v-if="sorted.length" class="list">
      <li v-for="(f, i) in sorted" :key="f.id" class="item px-sunken">
        <form v-if="editingId === f.id" class="row grow" @submit.prevent="saveRename(f)">
          <PixelInput v-model="editTitle" :aria-label="`Tên mới cho ${f.title}`" maxlength="60" class="grow" />
          <PixelButton type="submit" variant="primary" size="sm" :disabled="busy">Lưu</PixelButton>
          <PixelButton size="sm" @click="editingId = null">Huỷ</PixelButton>
        </form>
        <template v-else>
          <span class="name">📁 {{ f.title }}</span>
          <span class="count">{{ grouped.folders.find((g) => g.folder.id === f.id)?.lessons.length ?? 0 }} bài</span>
          <span class="acts">
            <PixelButton size="sm" :disabled="busy || i === 0" :aria-label="`Đưa ${f.title} lên`" @click="move(f, -1)">▲</PixelButton>
            <PixelButton size="sm" :disabled="busy || i === sorted.length - 1" :aria-label="`Đưa ${f.title} xuống`" @click="move(f, 1)">▼</PixelButton>
            <PixelButton size="sm" variant="info" :disabled="busy" @click="startRename(f)">Đổi tên</PixelButton>
            <PixelButton size="sm" variant="danger" :disabled="busy" @click="pendingDelete = f">Xoá</PixelButton>
          </span>
        </template>
      </li>
    </ol>

    <fieldset v-if="lessons.length" class="pick">
      <legend>Chọn bài để chuyển thư mục ({{ picked.length }} đã chọn)</legend>
      <div v-for="g in lessonGroups" :key="g.key" class="group">
        <p v-if="g.lessons.length" class="group-title">{{ g.label }}</p>
        <label v-for="l in g.lessons" :key="l.id" class="check">
          <input v-model="picked" type="checkbox" :value="l.id" />
          <span>{{ l.title }}</span>
        </label>
      </div>
      <div class="row">
        <label class="field grow">
          <span>Chuyển vào</span>
          <select v-model="target" class="px-select px-sunken">
            <option value="">{{ UNFILED_LABEL }}</option>
            <option v-for="f in sorted" :key="f.id" :value="f.id">📁 {{ f.title }}</option>
          </select>
        </label>
        <PixelButton variant="primary" :disabled="busy || !picked.length" @click="moveLessons">Chuyển {{ picked.length || '' }} bài</PixelButton>
      </div>
    </fieldset>

    <p v-if="error" class="alert" role="alert">{{ error }}</p>
    <p v-else-if="done" class="ok" role="status">{{ done }}</p>

    <ConfirmDeleteDialog
      :title="pendingDelete?.title ?? null"
      noun="thư mục"
      :detail="`sẽ bị xoá. Các bài trong đó không bị xoá, chỉ chuyển về “${UNFILED_LABEL}”.`"
      @confirm="confirmDelete"
      @cancel="pendingDelete = null"
    />
  </PixelPanel>
</template>

<style scoped>
.folders {
  display: flex;
  flex-direction: column;
  gap: var(--sp-4);
}
.note {
  color: var(--color-text-muted);
  font-size: var(--fs-sm);
}
.row {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--sp-2);
}
.grow {
  flex: 1 1 200px;
}
.list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
}
.item {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-2) var(--sp-3);
  padding: var(--sp-2) var(--sp-3);
  background: var(--color-surface-sunken);
  border: 2px solid var(--color-border-dim);
}
.name {
  flex: 1 1 160px;
  font-size: var(--fs-lg);
}
.count {
  color: var(--color-text-muted);
}
.acts {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-1);
}
.pick {
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
  margin: 0;
  padding: var(--sp-3);
  border: 2px solid var(--color-border-dim);
}
.pick legend {
  padding: 0 var(--sp-1);
}
.group-title {
  margin-top: var(--sp-2);
  color: var(--color-text-muted);
  font-size: var(--fs-sm);
}
.check {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  min-height: 40px;
  font-size: var(--fs-md);
}
.check input {
  width: 22px;
  height: 22px;
  accent-color: var(--color-accent);
}
.field {
  display: flex;
  flex-direction: column;
  gap: var(--sp-1);
  font-size: var(--fs-sm);
}
.px-select {
  min-height: 44px;
  padding: 0 var(--sp-2);
  background: var(--color-surface-sunken);
  color: var(--color-text);
  border: var(--border) solid var(--color-border-dim);
  font: inherit;
  font-size: var(--fs-md);
}
.ok {
  color: var(--color-success);
}
</style>
