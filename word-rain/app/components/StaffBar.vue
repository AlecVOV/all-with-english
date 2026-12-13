<script setup lang="ts">
/**
 * Teachers/admins only (signed in, in a group): a bar at the top of every
 * page with the way to the class area, and back. Admins also get "Duyệt bài"
 * with the number of lessons waiting. Hidden for students and guests, and
 * gone as soon as the account signs out (it follows the session).
 */
import { computed, ref, watch } from 'vue';
import { lessonStatus } from '../utils/lessonDiff';
import { saveRole } from '../utils/role';
import { browserStore } from '../utils/localStore';

const route = useRoute();
const { isTeacher, isAdmin } = useTeacher();
const inTeacherArea = computed(() => route.path === '/teacher' || route.path.startsWith('/teacher/'));

/** admins: lessons waiting for review, read when the bar appears and on each visit to the teacher area */
const pending = ref<number | null>(null);
let loading = false;
async function loadPending() {
  if (!isAdmin.value || loading) return;
  loading = true;
  try {
    const list = await useWordSets().listWordSets({ status: 'pending' });
    pending.value = list.filter((l) => lessonStatus(l) === 'pending').length;
  } catch {
    // the button still works without a number
  } finally {
    loading = false;
  }
}
watch(isAdmin, (admin) => (admin ? void loadPending() : (pending.value = null)), { immediate: true });
watch(inTeacherArea, (inside) => inside && void loadPending());

function viewAsStudent() {
  saveRole(browserStore(), 'student');
  void navigateTo('/');
}
function toClasses() {
  saveRole(browserStore(), 'teacher');
}
</script>

<template>
  <nav v-if="isTeacher" class="staff-bar" aria-label="Khu giáo viên">
    <span class="who font-arcade" aria-hidden="true">{{ isAdmin ? 'ADMIN' : 'GV' }}</span>
    <template v-if="inTeacherArea">
      <PixelButton v-if="route.path !== '/teacher'" to="/teacher" size="sm" variant="success">🏫 Quản lý lớp</PixelButton>
      <PixelButton size="sm" variant="secondary" @click="viewAsStudent">👀 Xem như học sinh</PixelButton>
    </template>
    <PixelButton v-else to="/teacher" size="sm" variant="success" @click="toClasses">🏫 Quản lý lớp</PixelButton>
    <PixelButton v-if="isAdmin && route.path !== '/teacher/duyet'" to="/teacher/duyet" size="sm" variant="info">
      ✅ Duyệt bài<span v-if="pending" class="badge font-arcade">{{ pending }}</span>
    </PixelButton>
  </nav>
</template>

<style scoped>
/* sits in the row of the corner buttons (sound, music, volume) on the right */
.staff-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-2);
  min-height: calc(48px + 2 * var(--sp-2));
  padding: var(--sp-2) calc(3 * 48px + 4 * var(--sp-2)) var(--sp-2) var(--sp-2);
}
.who {
  padding: 2px var(--sp-1);
  background: var(--color-accent);
  color: var(--color-text-on-light);
  font-size: var(--fs-arcade-xs);
}
.badge {
  margin-left: var(--sp-1);
  padding: 2px var(--sp-1);
  background: var(--color-bar-danger);
  color: var(--color-text-on-accent);
  font-size: var(--fs-arcade-xs);
}
</style>
