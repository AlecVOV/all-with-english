<script setup lang="ts">
/**
 * "Đang chờ duyệt": lessons made by students/editors that a teacher has not
 * approved yet (and rejected ones, with the reason). Anyone may look at them
 * and their words; anyone signed in may help fix them (/edit/<id>). They
 * appear in the main list, battles and assignments only once approved.
 */
import { visibleLessons } from '../utils/folderAccess';
import { computed, onMounted, ref } from 'vue';
import type { Lesson, LessonWord } from '../composables/useWordSets';
import { lessonStatus, STATUS_LABEL } from '../utils/lessonDiff';

const route = useRoute();
const { listWordSets, getWordSetWithWords } = useWordSets();
const { isTeacher, ensureSession } = useTeacher();

const lessons = ref<Lesson[]>([]);
const loading = ref(true);
const error = ref('');
const open = ref<Record<string, LessonWord[] | 'loading' | 'error'>>({});
const justMade = typeof route.query.moi === 'string' ? route.query.moi : null;

const pending = computed(() => lessons.value.filter((l) => lessonStatus(l) === 'pending'));
const rejected = computed(() => lessons.value.filter((l) => lessonStatus(l) === 'rejected'));
/** (audit 1.7) approved lessons with an editor's change waiting: students still see the approved words */
const suggested = computed(() => lessons.value.filter((l) => lessonStatus(l) === 'approved' && !!l.suggestionId));
const justSuggested = route.query.suggested === '1';
const fmt = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString('vi-VN') : '');

async function toggle(id: string) {
  if (open.value[id]) {
    const { [id]: _, ...rest } = open.value;
    open.value = rest;
    return;
  }
  open.value = { ...open.value, [id]: 'loading' };
  try {
    const { words } = await getWordSetWithWords(id);
    open.value = { ...open.value, [id]: words };
  } catch {
    open.value = { ...open.value, [id]: 'error' };
  }
}

onMounted(async () => {
  await ensureSession();
  try {
    const { viewer, ready: viewerReady } = useLessonViewer();
    const [list, folders] = await Promise.all([listWordSets({ status: 'pending' }), useFolders().listFolders().catch(() => null), viewerReady()]);
    // round 9: a lesson waiting in a class folder is for that class (utils/folderAccess)
    lessons.value = visibleLessons(list, folders, viewer.value);
    if (justMade) void toggle(justMade);
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    loading.value = false;
  }
});
</script>

<template>
  <main class="page">
    <NuxtLink to="/" class="back-link">◄ Danh sách bài học</NuxtLink>
    <h1 class="page-title">Đang chờ duyệt</h1>
    <p v-if="justMade" class="ok" role="status">✓ Đã gửi bài. Bài sẽ hiện ở danh sách chính khi giáo viên duyệt.</p>
    <p v-if="justSuggested" class="ok" role="status">✓ Đã gửi đề xuất sửa. Bài đang dùng giữ nguyên cho tới khi giáo viên áp dụng đề xuất.</p>
    <p class="lead">
      Bài do học sinh tạo, chờ giáo viên kiểm tra. Ai cũng xem được danh sách từ; thấy chỗ sai thì bấm <strong>Sửa</strong> (cần đăng nhập email, mỗi lần sửa đều được ghi lại).
      <NuxtLink v-if="isTeacher" to="/teacher/duyet">Trang duyệt bài của giáo viên ►</NuxtLink>
    </p>

    <p v-if="loading" class="status" role="status">Đang tải<span class="blink">_</span></p>
    <p v-else-if="error" class="alert" role="alert">{{ error }}</p>
    <template v-else>
      <PixelPanel v-if="!pending.length && !rejected.length && !suggested.length" tone="sunken"><p>Không có bài nào đang chờ duyệt.</p></PixelPanel>
      <section
        v-for="group in [
          { key: 'p', title: '', list: pending },
          { key: 's', title: 'Đề xuất sửa (bài vẫn dùng bản đã duyệt cho tới khi giáo viên áp dụng)', list: suggested },
          { key: 'r', title: 'Bị từ chối (sửa lại rồi bài sẽ chờ duyệt lại)', list: rejected },
        ]"
        :key="group.key"
      >
        <h2 v-if="group.title && group.list.length" class="h2">{{ group.title }}</h2>
        <ul class="list">
          <li v-for="l in group.list" :key="l.id" class="item px-surface" :class="{ fresh: l.id === justMade }">
            <div class="head">
              <h3 class="title">{{ l.title }}</h3>
              <span v-if="group.key === 's'" class="badge pending">Đề xuất sửa</span>
              <span v-else class="badge" :class="lessonStatus(l)">{{ STATUS_LABEL[lessonStatus(l)] }}</span>
            </div>
            <p class="meta">
              <span class="font-arcade num">{{ l.wordCount ?? 0 }}</span> từ
              <template v-if="l.createdByName"> · tạo bởi {{ l.createdByName }}</template>
              <template v-if="l.createdAt"> · {{ fmt(l.createdAt) }}</template>
              <template v-if="group.key === 's'"> · đề xuất bởi {{ l.suggestedByName || 'Ẩn danh' }}<template v-if="l.suggestedAt">, {{ fmt(l.suggestedAt) }}</template></template>
            </p>
            <p v-if="l.rejectReason" class="reason">Lý do từ chối: {{ l.rejectReason }}</p>
            <div class="actions">
              <PixelButton size="sm" variant="info" :aria-expanded="!!open[l.id]" @click="toggle(l.id)">{{ open[l.id] ? 'Ẩn từ' : 'Xem từ' }}</PixelButton>
              <PixelButton size="sm" :to="`/edit/${l.id}`">Sửa</PixelButton>
              <PixelButton size="sm" :to="`/play/${l.id}`">Chơi thử</PixelButton>
            </div>
            <p v-if="open[l.id] === 'loading'" class="status" role="status">Đang tải<span class="blink">_</span></p>
            <p v-else-if="open[l.id] === 'error'" class="alert" role="alert">Không tải được danh sách từ.</p>
            <LessonWordsDiff v-else-if="open[l.id]" :after="(open[l.id] as LessonWord[]).map((w) => ({ id: w.id, term: w.term, meaning: w.meaning, pos: w.pos ?? null }))" />
          </li>
        </ul>
      </section>
    </template>
  </main>
</template>

<style scoped>
.ok {
  margin-bottom: var(--sp-4);
  color: var(--color-success);
}
.lead {
  margin-bottom: var(--sp-6);
  color: var(--color-text-muted);
}
.h2 {
  margin: var(--sp-8) 0 var(--sp-3);
  font-size: var(--fs-lg);
}
.list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--sp-4);
}
.item {
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
  padding: var(--sp-4);
  background: var(--color-surface);
  border: var(--border) solid var(--color-border);
}
.item.fresh {
  border-color: var(--color-accent);
}
.head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-2);
}
.title {
  flex: 1 1 200px;
  font-size: var(--fs-lg);
  overflow-wrap: anywhere;
}
.badge {
  padding: 0 var(--sp-2);
  border: 2px solid currentColor;
  font-size: var(--fs-sm);
}
.badge.pending {
  color: var(--color-warm);
}
.badge.rejected {
  color: var(--color-danger);
}
.meta {
  color: var(--color-text-muted);
}
.num {
  color: var(--color-highlight);
  font-size: var(--fs-arcade-sm);
}
.reason {
  color: var(--color-danger);
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-2);
}
</style>
