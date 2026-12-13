<script setup lang="ts">
/**
 * Teachers/admins: lessons waiting for review. Each shows its words marked
 * against the version before its last change, and can be approved (into a
 * folder), rejected with a reason, or edited then approved (/edit?approve=1).
 * The server writes a revision for every decision.
 */
import { visibleFolders, visibleLessons } from '../../utils/folderAccess';
import { onMounted, ref } from 'vue';
import type { Lesson } from '../../composables/useWordSets';
import type { Folder } from '../../composables/useFolders';
import type { Revision } from '../../composables/useLessonReview';
import { lessonStatus, type LessonItem } from '../../utils/lessonDiff';
import { sortFolders } from '../../utils/folders';

const teacher = useTeacher();
const { isTeacher } = teacher;
const { listWordSets, getWordSetWithWords } = useWordSets();
const { listFolders } = useFolders();
const { viewer, ready: viewerReady } = useLessonViewer();
const { listRevisions, reviewLesson } = useLessonReview();
const { profile } = useProfile();

interface Card {
  lesson: Lesson;
  items: LessonItem[] | null;
  /** the words before the last change (null: first version or not known) */
  before: LessonItem[] | null;
  last: Revision | null;
  folderId: string;
  reason: string;
  busy: boolean;
  error: string;
  done: '' | 'approved' | 'rejected';
}

const ready = ref(false);
const loading = ref(true);
const error = ref('');
const cards = ref<Card[]>([]);
const folders = ref<Folder[]>([]);
const fmt = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const [lessons, f] = await Promise.all([listWordSets({ status: 'pending' }), listFolders().catch(() => null), viewerReady()]);
    // round 9: community + this teacher's classes (an admin: everything), utils/folderAccess
    folders.value = sortFolders(visibleFolders(f ?? [], viewer.value));
    const waiting = visibleLessons(lessons, f, viewer.value).filter((l) => lessonStatus(l) === 'pending');
    cards.value = await Promise.all(
      waiting.map(async (lesson) => {
        const [{ words }, revisions] = await Promise.all([getWordSetWithWords(lesson.id), listRevisions(lesson.id).catch(() => [] as Revision[])]);
        const last = revisions[0] ?? null;
        return {
          lesson,
          items: words.map((w) => ({ id: w.id, term: w.term, meaning: w.meaning })),
          before: last && last.action !== 'create' ? (last.before?.items ?? null) : null,
          last,
          folderId: lesson.folderId ?? '',
          reason: '',
          busy: false,
          error: '',
          done: '' as const,
        };
      }),
    );
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    loading.value = false;
  }
}

async function decide(card: Card, decision: 'approve' | 'reject') {
  card.error = '';
  if (decision === 'reject' && !card.reason.trim()) {
    card.error = 'Ghi lý do để học sinh biết cần sửa gì.';
    return;
  }
  card.busy = true;
  try {
    await reviewLesson(card.lesson.id, decision, { reason: card.reason.trim(), folderId: card.folderId || null, reviewerName: profile.value.name });
    card.done = decision === 'approve' ? 'approved' : 'rejected';
  } catch (e) {
    card.error = (e as Error).message;
  } finally {
    card.busy = false;
  }
}

onMounted(async () => {
  await teacher.ensureSession();
  ready.value = true;
  if (isTeacher.value) await load();
});
</script>

<template>
  <main class="page page-wide">
    <NuxtLink to="/teacher" class="back-link">◄ Trang giáo viên</NuxtLink>
    <h1 class="page-title">Duyệt bài học</h1>
    <p v-if="!ready" class="status" role="status">Đang tải<span class="blink">_</span></p>
    <PixelPanel v-else-if="!isTeacher" tone="sunken">
      <p>Trang này dành cho giáo viên và quản trị viên.</p>
      <PixelButton to="/teacher" variant="primary">Đăng nhập</PixelButton>
    </PixelPanel>
    <template v-else>
      <p class="lead">Bài học sinh tạo hoặc sửa lại, chưa hiện ở danh sách chính. <NuxtLink to="/cho-duyet">Xem như học sinh ►</NuxtLink></p>
      <p v-if="loading" class="status" role="status">Đang tải<span class="blink">_</span></p>
      <p v-else-if="error" class="alert" role="alert">{{ error }}</p>
      <PixelPanel v-else-if="!cards.length" tone="sunken"><p>Không có bài nào chờ duyệt. 🎉</p></PixelPanel>
      <ul v-else class="cards">
        <li v-for="c in cards" :key="c.lesson.id" class="card px-surface" :class="c.done">
          <div class="head">
            <h2 class="title">{{ c.lesson.title }}</h2>
            <NuxtLink :to="`/lich-su/${c.lesson.id}`" class="link">Lịch sử ►</NuxtLink>
          </div>
          <p class="meta">
            <span class="font-arcade num">{{ c.items?.length ?? c.lesson.wordCount ?? 0 }}</span> từ · tạo bởi {{ c.lesson.createdByName || 'Ẩn danh' }}
            <template v-if="c.last"> · lần sửa cuối: {{ c.last.editorName || 'Ẩn danh' }}<template v-if="c.last.editorEmail"> ({{ c.last.editorEmail }})</template>, {{ fmt(c.last.at) }} · {{ c.last.summary }}</template>
          </p>
          <LessonWordsDiff v-if="c.items" :after="c.items" :before="c.before" />

          <p v-if="c.done" class="done" role="status">{{ c.done === 'approved' ? '✓ Đã duyệt: bài đã lên danh sách chính.' : '✗ Đã từ chối.' }}</p>
          <div v-else class="decide">
            <label class="field">
              <span>Thư mục khi duyệt</span>
              <select v-model="c.folderId" class="px-select px-sunken">
                <option value="">Chưa xếp thư mục</option>
                <option v-for="f in folders" :key="f.id" :value="f.id">📁 {{ f.title }}</option>
              </select>
            </label>
            <PixelButton variant="success" :disabled="c.busy" @click="decide(c, 'approve')">✓ Duyệt</PixelButton>
            <PixelButton :to="`/edit/${c.lesson.id}?approve=1`">Sửa rồi duyệt</PixelButton>
            <PixelInput v-model="c.reason" label="Lý do từ chối" maxlength="300" class="reason" placeholder="Ví dụ: nghĩa của từ 3 chưa đúng" />
            <PixelButton variant="danger" :disabled="c.busy" @click="decide(c, 'reject')">✗ Từ chối</PixelButton>
            <p v-if="c.error" class="alert" role="alert">{{ c.error }}</p>
          </div>
        </li>
      </ul>
    </template>
  </main>
</template>

<style scoped>
.lead {
  margin-bottom: var(--sp-6);
  color: var(--color-text-muted);
}
.cards {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--sp-6);
}
.card {
  display: flex;
  flex-direction: column;
  gap: var(--sp-3);
  padding: var(--sp-4);
  background: var(--color-surface);
  border: var(--border) solid var(--color-border);
}
.card.approved {
  border-color: var(--color-success);
}
.card.rejected {
  border-color: var(--color-danger);
}
.head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--sp-3);
}
.title {
  flex: 1 1 240px;
  font-size: var(--fs-lg);
  overflow-wrap: anywhere;
}
.link {
  color: var(--color-info);
}
.meta {
  color: var(--color-text-muted);
  font-size: var(--fs-sm);
  overflow-wrap: anywhere;
}
.num {
  color: var(--color-highlight);
  font-size: var(--fs-arcade-sm);
}
.decide {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--sp-3);
  padding-top: var(--sp-3);
  border-top: 2px solid var(--color-border-dim);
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
.reason {
  flex: 1 1 260px;
}
.done {
  color: var(--color-success);
}
.card.rejected .done {
  color: var(--color-danger);
}
</style>
