<script setup lang="ts">
/**
 * Teacher page: lesson folders. Create, rename, move up/down, delete (its
 * lessons go back to "Chưa xếp thư mục", never deleted), pick several
 * lessons to move into a folder at once, and (round 9) give a folder to
 * classes. The parent owns the lists (every folder and lesson); this shows
 * what the viewer may see (utils/folderAccess) and emits the new full lists
 * after each change.
 */
import { computed, ref } from 'vue';
import type { Folder } from '../composables/useFolders';
import type { Classroom } from '../composables/useClassrooms';
import { groupByFolder, moveFolder, nextFolderOrder, sortFolders, UNFILED_LABEL } from '../utils/folders';
import { folderAudienceLabel, folderClassIds, isCommunityFolder, requestedClassIds, visibleFolders, visibleLessons, type Viewer } from '../utils/folderAccess';

type Lesson = { id: string; title: string; folderId?: string | null; createdAt?: string | null };

const props = defineProps<{
  folders: Folder[];
  lessons: Lesson[];
  viewer: Viewer;
  /** classes this account may give folders to: a teacher's own, every class for an admin */
  classes: Classroom[];
  /** classId → name, for the labels */
  classNames: ReadonlyMap<string, string>;
  /** the signed-in account's sub (to mark "your" classes for an admin) */
  me?: string | null;
}>();
const emit = defineEmits<{ 'update:folders': [Folder[]]; 'update:lessons': [Lesson[]] }>();

const api = useFolders();
/** community folders + the viewer's classes' (an admin: all) */
const shown = computed(() => visibleFolders(props.folders, props.viewer));
const sorted = computed(() => sortFolders(shown.value));
const grouped = computed(() => groupByFolder(visibleLessons(props.lessons, props.folders, props.viewer), shown.value));
const editable = computed(() => props.classes.map((c) => c.id));

// ---------- (audit 1.4) whose folder: a teacher changes only their own ----------
/** may this account rename, move, delete, give to classes, file lessons in/out of this folder? */
const canEdit = (f: Folder | undefined | null) => !!f && (props.viewer.admin || (!!f.owner && f.owner === props.me));
const folderById = computed(() => new Map(props.folders.map((f) => [f.id, f])));
/** ▲▼ rewrite the order of the folders it swaps: only when they are all this account's */
const canMove = (f: Folder, dir: -1 | 1) => {
  const writes = moveFolder(props.folders, f.id, dir);
  return writes.length > 0 && writes.every((w) => canEdit(folderById.value.get(w.id)));
};
/** folders lessons may be moved into */
const targets = computed(() => sorted.value.filter((f) => canEdit(f)));
/** admin: teachers to give a folder to (from the classes, whose owner is known) */
const teachers = computed(() => {
  const byOwner = new Map<string, string>();
  for (const c of props.classes) if (c.owner) byOwner.set(c.owner, c.ownerEmail || byOwner.get(c.owner) || 'giáo viên chưa rõ email');
  for (const f of props.folders) if (f.owner && !byOwner.has(f.owner)) byOwner.set(f.owner, f.ownerEmail || 'giáo viên chưa rõ email');
  if (props.me) byOwner.set(props.me, 'bạn');
  return [...byOwner].map(([sub, email]) => ({ sub, email })).sort((a, b) => a.email.localeCompare(b.email));
});
const ownerLabel = (f: Folder) => (!f.owner ? 'chưa giao cho ai' : f.owner === props.me ? 'của bạn' : f.ownerEmail || 'giáo viên khác');

function assign(f: Folder, sub: string) {
  const t = teachers.value.find((x) => x.sub === sub);
  void run(async () => {
    const updated = await api.assignFolder(f.id, sub || null, sub && t && t.email !== 'bạn' ? t.email : sub ? (f.ownerEmail ?? null) : null);
    emit('update:folders', props.folders.map((x) => (x.id === f.id ? { ...x, ...updated } : x)));
  }, sub ? `Đã giao thư mục “${f.title}”.` : `Thư mục “${f.title}” giờ chỉ quản trị viên sửa được.`);
}
/** a class's label in the picker: an admin sees whose class it is */
function classLabel(c: Classroom): string {
  if (!props.viewer.admin) return c.name;
  if (c.owner && c.owner === props.me) return `${c.name} (lớp của bạn)`;
  return `${c.name} — ${c.ownerEmail || 'giáo viên chưa rõ'}`;
}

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

// ---------- classes of a folder (round 9) ----------
const classesOpenId = ref<string | null>(null);
const pickedClasses = ref<string[]>([]);

function openClasses(f: Folder) {
  if (classesOpenId.value === f.id) {
    classesOpenId.value = null;
    return;
  }
  classesOpenId.value = f.id;
  pickedClasses.value = folderClassIds(f).filter((id) => editable.value.includes(id));
}

function saveClasses(f: Folder) {
  const ids = requestedClassIds(f, editable.value, pickedClasses.value, props.viewer.admin);
  void run(async () => {
    const classIds = await api.setFolderClasses(f.id, ids);
    emit('update:folders', props.folders.map((x) => (x.id === f.id ? { ...x, classIds } : x)));
    classesOpenId.value = null;
  }, `Đã lưu lớp cho thư mục “${f.title}”.`);
}

/** other teachers' classes on this folder (kept when this teacher saves) */
const othersOn = (f: Folder) => folderClassIds(f).filter((id) => !editable.value.includes(id)).length;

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
  // (audit 1.4) lessons in another teacher's folder stay where they are
  ...grouped.value.folders.filter((g) => canEdit(g.folder)).map((g) => ({ key: g.folder.id, label: `📁 ${g.folder.title}`, lessons: g.lessons })),
  { key: '', label: UNFILED_LABEL, lessons: grouped.value.unfiled },
]);
</script>

<template>
  <PixelPanel class="folders px-surface">
    <p class="note">
      Thư mục gom các bài trên trang chủ (một cấp: thư mục → bài). Xoá thư mục không xoá bài nào.
      Thư mục chưa gán lớp là <strong>Cộng đồng</strong> (ai cũng thấy); gán cho lớp thì chỉ học sinh đã nhập mã lớp đó thấy.
    </p>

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
          <span class="audience" :class="{ community: isCommunityFolder(f) }">{{ folderAudienceLabel(f, classNames) }}</span>
          <span class="count">{{ grouped.folders.find((g) => g.folder.id === f.id)?.lessons.length ?? 0 }} bài</span>
          <span class="acts">
            <PixelButton
              v-if="canEdit(f)"
              size="sm"
              variant="success"
              :disabled="busy || !classes.length"
              :aria-expanded="classesOpenId === f.id"
              :title="classes.length ? undefined : 'Tạo lớp trước để gán thư mục cho lớp'"
              @click="openClasses(f)"
              >Lớp</PixelButton
            >
            <PixelButton size="sm" :disabled="busy || i === 0 || !canMove(f, -1)" :aria-label="`Đưa ${f.title} lên`" @click="move(f, -1)">▲</PixelButton>
            <PixelButton size="sm" :disabled="busy || i === sorted.length - 1 || !canMove(f, 1)" :aria-label="`Đưa ${f.title} xuống`" @click="move(f, 1)">▼</PixelButton>
            <template v-if="canEdit(f)">
              <PixelButton size="sm" variant="info" :disabled="busy" @click="startRename(f)">Đổi tên</PixelButton>
              <PixelButton size="sm" variant="danger" :disabled="busy" @click="pendingDelete = f">Xoá</PixelButton>
            </template>
            <span v-else class="readonly">chỉ xem</span>
          </span>
          <span class="owner">{{ ownerLabel(f) }}</span>
          <label v-if="viewer.admin" class="assign">
            Giao cho
            <select class="px-select px-sunken" :value="f.owner ?? ''" :disabled="busy" @change="assign(f, ($event.target as HTMLSelectElement).value)">
              <option value="">(chỉ quản trị viên)</option>
              <option v-for="t in teachers" :key="t.sub" :value="t.sub">{{ t.email }}</option>
            </select>
          </label>
          <form v-if="classesOpenId === f.id" class="class-pick" @submit.prevent="saveClasses(f)">
            <fieldset>
              <legend>Thư mục “{{ f.title }}” dành cho lớp</legend>
              <label v-for="c in classes" :key="c.id" class="check">
                <input v-model="pickedClasses" type="checkbox" :value="c.id" />
                <span>{{ classLabel(c) }}</span>
              </label>
              <p class="hint">
                Không chọn lớp nào = Cộng đồng.
                <template v-if="!viewer.admin && othersOn(f)"> Thư mục còn gán cho {{ othersOn(f) }} lớp của giáo viên khác; các lớp đó được giữ nguyên.</template>
              </p>
            </fieldset>
            <div class="row">
              <PixelButton type="submit" variant="primary" size="sm" :disabled="busy">Lưu lớp</PixelButton>
              <PixelButton size="sm" @click="classesOpenId = null">Huỷ</PixelButton>
            </div>
          </form>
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
            <option v-for="f in targets" :key="f.id" :value="f.id">📁 {{ f.title }}</option>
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
.readonly,
.owner {
  color: var(--color-text-muted);
  font-size: var(--fs-sm, 0.85em);
}
.assign {
  display: inline-flex;
  align-items: center;
  gap: var(--sp-2);
}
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
.audience {
  padding: 0 var(--sp-2);
  background: var(--color-fill-success);
  color: var(--color-text-on-light);
  font-size: var(--fs-sm);
}
.audience.community {
  background: transparent;
  color: var(--color-text-muted);
  border: 2px solid var(--color-border-dim);
}
.class-pick {
  flex: 1 1 100%;
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
}
.class-pick fieldset {
  margin: 0;
  padding: var(--sp-2) var(--sp-3);
  border: 2px solid var(--color-border-dim);
}
.hint {
  color: var(--color-text-muted);
  font-size: var(--fs-sm);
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
