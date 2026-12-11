<script setup lang="ts">
/**
 * PRESS START: who is playing. Name + class code, remembered on this device
 * (wordrain:student). A full code is looked up at once so the student sees
 * which class they joined. Both are optional: without a code the round is
 * still saved, but only admins see it. A signed-in teacher's rounds are not
 * saved at all, so the card just says so.
 */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { CODE_LENGTH, normalizeClassCode } from '../composables/useClassrooms';
import { EMPTY_PROFILE, NAME_MAX, loadProfile, saveProfile, type StudentProfile } from '../composables/useGameResults';

const { session, ensureSession } = useTeacher();
const { findClassByCode } = useClassrooms();

const profile = ref<StudentProfile>({ ...EMPTY_PROFILE });
const name = ref('');
const code = ref('');
const lookup = ref<'idle' | 'checking' | 'found' | 'not-found' | 'error'>('idle');
const ready = ref(false);
let timer: ReturnType<typeof setTimeout> | null = null;
let seq = 0;

function persist(patch: Partial<StudentProfile>) {
  profile.value = { ...profile.value, ...patch };
  saveProfile(profile.value);
}

async function check(normalized: string) {
  const mine = ++seq;
  lookup.value = 'checking';
  try {
    const found = await findClassByCode(normalized);
    if (mine !== seq) return; // a newer code was typed meanwhile
    if (found) {
      persist({ code: normalized, classId: found.id, className: found.name, teacher: found.owner ?? null });
      lookup.value = 'found';
    } else {
      persist({ code: normalized, classId: null, className: null, teacher: null });
      lookup.value = 'not-found';
    }
  } catch {
    if (mine === seq) lookup.value = 'error';
  }
}

watch(name, (v) => persist({ name: v }));
watch(code, (typed) => {
  if (!ready.value) return;
  if (timer) clearTimeout(timer);
  const normalized = normalizeClassCode(typed);
  if (!typed.trim()) {
    seq++;
    persist({ code: '', classId: null, className: null, teacher: null });
    lookup.value = 'idle';
    return;
  }
  if (!normalized) {
    lookup.value = typed.replace(/[\s-]/g, '').length >= CODE_LENGTH ? 'not-found' : 'idle';
    return;
  }
  if (normalized === profile.value.code && profile.value.classId) {
    lookup.value = 'found';
    return;
  }
  timer = setTimeout(() => check(normalized), 300);
});

onMounted(async () => {
  profile.value = loadProfile();
  name.value = profile.value.name;
  code.value = profile.value.code;
  lookup.value = profile.value.classId ? 'found' : 'idle';
  await ensureSession();
  ready.value = true;
});
onBeforeUnmount(() => {
  if (timer) clearTimeout(timer);
});
</script>

<template>
  <div v-if="ready && session" class="student teacher-note">
    <p>Bạn đang đăng nhập tài khoản giáo viên: lượt chơi này không được lưu vào trang tiến độ.</p>
  </div>
  <div v-else class="student">
    <div class="fields">
      <PixelInput v-model="name" label="Tên của em" :maxlength="NAME_MAX" autocomplete="off" class="f-name" />
      <PixelInput
        v-model="code"
        label="Mã lớp"
        :maxlength="CODE_LENGTH + 2"
        autocomplete="off"
        autocapitalize="characters"
        spellcheck="false"
        placeholder="K7B2QX"
        class="f-code"
        aria-describedby="class-status"
      />
    </div>
    <p id="class-status" class="status-line" :class="lookup" role="status">
      <template v-if="lookup === 'found'">✓ Lớp {{ profile.className }}</template>
      <template v-else-if="lookup === 'checking'">Đang tìm lớp…</template>
      <template v-else-if="lookup === 'not-found'">Không có lớp nào mã này. Hỏi lại giáo viên nhé.</template>
      <template v-else-if="lookup === 'error'">Chưa kiểm tra được mã lớp (mạng?). Vẫn chơi được bình thường.</template>
      <template v-else>Nhập mã lớp để giáo viên thấy kết quả của em. Tên do em tự ghi.</template>
    </p>
  </div>
</template>

<style scoped>
.student {
  width: min(100%, 520px);
  text-align: left;
}
.fields {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-3);
}
.f-name {
  flex: 2 1 200px;
}
.f-code {
  flex: 1 1 140px;
}
.f-code :deep(input) {
  text-transform: uppercase;
  letter-spacing: 2px;
}
.status-line {
  margin-top: var(--sp-2);
  font-size: var(--fs-sm);
  color: var(--color-text-muted);
}
.status-line.found {
  color: var(--color-success);
}
.status-line.not-found,
.status-line.error {
  color: var(--color-warm);
}
.teacher-note {
  font-size: var(--fs-sm);
  color: var(--color-text-muted);
  text-align: center;
}
</style>
