<script setup lang="ts">
/**
 * The student's classes on this device: add one by code (looked up at once,
 * the class is added to the list, never replaces another), pick the class
 * results are saved for, leave a class (asks first). `compact` (PRESS START):
 * no list, leaving is on /profile.
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { CODE_LENGTH, normalizeClassCode } from '../composables/useClassrooms';

const props = withDefaults(defineProps<{ compact?: boolean }>(), { compact: false });

const { findClassByCode } = useClassrooms();
const { profile, join, leave, switchTo } = useProfile();

const classes = computed(() => profile.value.classes);
const activeId = computed({
  get: () => profile.value.activeClassId ?? '',
  set: (v: string) => switchTo(v || null),
});

const code = ref('');
const lookup = ref<'idle' | 'checking' | 'added' | 'known' | 'not-found' | 'error'>('idle');
const addedName = ref('');
const confirmLeave = ref<string | null>(null);
let timer: ReturnType<typeof setTimeout> | null = null;
let seq = 0;

async function check(normalized: string) {
  const mine = ++seq;
  lookup.value = 'checking';
  try {
    const found = await findClassByCode(normalized);
    if (mine !== seq) return; // a newer code was typed meanwhile
    if (!found) {
      lookup.value = 'not-found';
      return;
    }
    const known = classes.value.some((c) => c.classId === found.id);
    join({ code: normalized, classId: found.id, className: found.name, teacher: found.owner ?? null });
    addedName.value = found.name;
    lookup.value = known ? 'known' : 'added';
    code.value = '';
  } catch {
    if (mine === seq) lookup.value = 'error';
  }
}

watch(code, (typed) => {
  if (timer) clearTimeout(timer);
  if (!typed.trim()) {
    seq++;
    if (lookup.value !== 'added' && lookup.value !== 'known') lookup.value = 'idle';
    return;
  }
  const normalized = normalizeClassCode(typed);
  if (!normalized) {
    lookup.value = typed.replace(/[\s-]/g, '').length >= CODE_LENGTH ? 'not-found' : 'idle';
    return;
  }
  timer = setTimeout(() => check(normalized), 300);
});

function doLeave(classId: string) {
  confirmLeave.value = null;
  leave(classId);
  lookup.value = 'idle';
}

onBeforeUnmount(() => {
  if (timer) clearTimeout(timer);
});
defineExpose({ classes });
</script>

<template>
  <div class="class-manager" :class="{ compact: props.compact }">
    <label v-if="classes.length" class="field">
      <span>Tính điểm cho lớp</span>
      <select v-model="activeId" class="px-select px-sunken">
        <option v-for="c in classes" :key="c.classId" :value="c.classId">{{ c.className || c.code }}</option>
        <option value="">Không tính vào lớp nào</option>
      </select>
    </label>

    <PixelInput
      v-model="code"
      :label="classes.length ? 'Thêm lớp (mã lớp)' : 'Mã lớp'"
      :maxlength="CODE_LENGTH + 2"
      autocomplete="off"
      autocapitalize="characters"
      spellcheck="false"
      placeholder="K7B2QX"
      class="f-code"
      aria-describedby="class-add-status"
    />
    <p id="class-add-status" class="status-line" :class="lookup" role="status">
      <template v-if="lookup === 'added'">✓ Đã vào lớp {{ addedName }}. Các lớp cũ vẫn còn.</template>
      <template v-else-if="lookup === 'known'">✓ Em đã ở lớp {{ addedName }} rồi: đã chọn lớp này.</template>
      <template v-else-if="lookup === 'checking'">Đang tìm lớp…</template>
      <template v-else-if="lookup === 'not-found'">Không có lớp nào mã này. Hỏi lại giáo viên nhé.</template>
      <template v-else-if="lookup === 'error'">Chưa kiểm tra được mã lớp (mạng?). Vẫn chơi được bình thường.</template>
      <template v-else-if="!classes.length">Nhập mã lớp để giáo viên thấy kết quả của em. Tên do em tự ghi.</template>
    </p>

    <ul v-if="!compact && classes.length" class="list">
      <li v-for="c in classes" :key="c.classId" class="item px-sunken" :class="{ active: c.classId === profile.activeClassId }">
        <span class="name">{{ c.className || c.code }}</span>
        <span class="code font-arcade">{{ c.code }}</span>
        <span v-if="c.classId === profile.activeClassId" class="badge">đang chọn</span>
        <template v-if="confirmLeave === c.classId">
          <span class="ask">Rời lớp này?</span>
          <PixelButton size="sm" variant="danger" @click="doLeave(c.classId)">Rời</PixelButton>
          <PixelButton size="sm" @click="confirmLeave = null">Thôi</PixelButton>
        </template>
        <PixelButton v-else size="sm" @click="confirmLeave = c.classId">Rời lớp</PixelButton>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.class-manager {
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
}
.field {
  display: flex;
  flex-direction: column;
  gap: var(--sp-1);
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
.f-code :deep(input) {
  text-transform: uppercase;
  letter-spacing: 2px;
}
.status-line {
  font-size: var(--fs-sm);
  color: var(--color-text-muted);
}
.status-line.added,
.status-line.known {
  color: var(--color-success);
}
.status-line.not-found,
.status-line.error {
  color: var(--color-warm);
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
  gap: var(--sp-2);
  padding: var(--sp-2) var(--sp-3);
  background: var(--color-surface-sunken);
  border: 2px solid var(--color-border-dim);
}
.item.active {
  border-color: var(--color-accent);
}
.name {
  flex: 1 1 120px;
  font-size: var(--fs-lg);
}
.code {
  color: var(--color-text-muted);
  font-size: var(--fs-arcade-xs);
}
.badge {
  padding: 0 var(--sp-1);
  background: var(--color-fill-success);
  color: var(--color-text-on-accent);
  font-size: var(--fs-sm);
}
.ask {
  color: var(--color-warm);
}
</style>
