<script setup lang="ts">
/**
 * PRESS START: who is playing, and for which class. Name + classes are
 * remembered on this device (useProfile, wordrain:student). Joining a class
 * adds it to the list (older classes stay); the result of this round is
 * saved for the active class, shown in big letters. Without a class the
 * round is still saved, but only admins see it. A signed-in teacher's
 * rounds are not saved at all, so the card just says so.
 */
import { computed, onMounted, ref } from 'vue';
import { NAME_MAX } from '../composables/useGameResults';

const { isTeacher, ensureSession } = useTeacher();
const { profile, update, active } = useProfile();
const ready = ref(false);

const name = computed({
  get: () => profile.value.name,
  set: (v: string) => update({ name: v }),
});
const current = computed(() => active());

onMounted(async () => {
  await ensureSession();
  ready.value = true;
});
</script>

<template>
  <div v-if="ready && isTeacher" class="student teacher-note">
    <p>Bạn đang đăng nhập tài khoản giáo viên: lượt chơi này không được lưu vào trang tiến độ.</p>
  </div>
  <div v-else class="student">
    <div class="who">
      <NuxtLink to="/profile" class="avatar-link" title="Profile của em">
        <PixelAvatar :avatar="profile.avatar" :size="48" />
      </NuxtLink>
      <PixelInput v-model="name" label="Tên của em" :maxlength="NAME_MAX" autocomplete="off" class="f-name" />
    </div>
    <p class="playing-for" :class="{ none: !current }" role="status">
      <template v-if="current">Đang chơi cho lớp: <strong>{{ current.className || current.code }}</strong></template>
      <template v-else>Chưa chọn lớp: điểm lượt này không vào lớp nào.</template>
    </p>
    <ClassManager compact />
    <NuxtLink v-if="profile.classes.length" to="/profile" class="manage">Quản lý các lớp ►</NuxtLink>
  </div>
</template>

<style scoped>
.student {
  display: flex;
  flex-direction: column;
  gap: var(--sp-3);
  width: min(100%, 520px);
  text-align: left;
}
.who {
  display: flex;
  align-items: flex-end;
  gap: var(--sp-3);
}
.avatar-link {
  flex: none;
  display: grid;
  place-items: center;
  width: 56px;
  height: 56px;
  background: var(--color-surface-sunken);
  border: var(--border) solid var(--color-border-dim);
}
.avatar-link:hover,
.avatar-link:focus-visible {
  border-color: var(--color-accent);
}
.f-name {
  flex: 1 1 200px;
}
.playing-for {
  padding: var(--sp-2) var(--sp-3);
  background: var(--color-surface-sunken);
  border: 2px solid var(--color-accent);
  font-size: var(--fs-lg);
}
.playing-for strong {
  color: var(--color-highlight);
  font-weight: 400;
}
.playing-for.none {
  border-color: var(--color-border-dim);
  color: var(--color-text-muted);
  font-size: var(--fs-md);
}
.manage {
  align-self: flex-end;
  color: var(--color-info);
  font-size: var(--fs-sm);
}
.teacher-note {
  font-size: var(--fs-sm);
  color: var(--color-text-muted);
  text-align: center;
}
</style>
