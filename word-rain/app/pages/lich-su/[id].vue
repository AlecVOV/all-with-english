<script setup lang="ts">
/**
 * A lesson's history (teachers/admins): every revision, newest first, with
 * who (name and email), when, and what changed. "Khôi phục bản này" puts the
 * lesson back as it was after that revision; the restore is a revision too,
 * so a wrong restore can be undone the same way.
 */
import { computed, onMounted, ref } from 'vue';
import type { Lesson } from '../../composables/useWordSets';
import { ACTION_LABEL, type Revision } from '../../composables/useLessonReview';
import { isDeleted, lessonStatus, STATUS_LABEL } from '../../utils/lessonDiff';

const route = useRoute();
const teacher = useTeacher();
const { isTeacher } = teacher;
const { getWordSetWithWords } = useWordSets();
const { listRevisions, restoreLesson } = useLessonReview();
const { profile } = useProfile();

const id = computed(() => String(route.params.id));
const ready = ref(false);
const loading = ref(false);
const error = ref('');
const lesson = ref<Lesson | null>(null);
const revisions = ref<Revision[]>([]);
const open = ref<string | null>(null);
const confirming = ref<string | null>(null);
const busy = ref(false);
const message = ref<{ ok: boolean; text: string } | null>(null);
const fmt = (iso: string) => new Date(iso).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const [{ wordSet }, revs] = await Promise.all([getWordSetWithWords(id.value, { withDeleted: true }), listRevisions(id.value)]);
    lesson.value = wordSet;
    revisions.value = revs;
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    loading.value = false;
  }
}

/** (audit D2) the lesson was deleted: the newest "delete" revision brings it back as it was */
const deleted = computed(() => !!lesson.value && isDeleted(lesson.value));
const deleteRevision = computed(() => revisions.value.find((r) => r.action === 'delete') ?? null);

async function restore(rev: Revision) {
  if (!lesson.value) return;
  confirming.value = null;
  busy.value = true;
  message.value = null;
  try {
    await restoreLesson(lesson.value.id, rev.id, lesson.value.version ?? 0, profile.value.name);
    message.value = {
      ok: true,
      text: rev.action === 'delete' ? 'Đã khôi phục bài. Bài hiện lại ở các danh sách như trước khi xoá.' : `Đã khôi phục bản lúc ${fmt(rev.at)}. Bản trước khi khôi phục vẫn nằm trong lịch sử.`,
    };
    await load();
  } catch (e) {
    message.value = { ok: false, text: (e as Error).message };
  } finally {
    busy.value = false;
  }
}

onMounted(async () => {
  await teacher.ensureSession();
  ready.value = true;
  if (isTeacher.value) await load();
});
</script>

<template>
  <main class="page">
    <NuxtLink to="/" class="back-link">◄ Danh sách bài học</NuxtLink>
    <h1 class="page-title">Lịch sử sửa bài</h1>
    <p v-if="!ready" class="status" role="status">Đang tải<span class="blink">_</span></p>
    <PixelPanel v-else-if="!isTeacher" tone="sunken">
      <p>Lịch sử và khôi phục dành cho giáo viên và quản trị viên.</p>
      <PixelButton to="/teacher" variant="primary">Đăng nhập</PixelButton>
    </PixelPanel>
    <template v-else>
      <p v-if="loading" class="status" role="status">Đang tải<span class="blink">_</span></p>
      <p v-else-if="error" class="alert" role="alert">{{ error }}</p>
      <template v-else-if="lesson">
        <p class="lead">
          <strong>{{ lesson.title }}</strong> · {{ STATUS_LABEL[lessonStatus(lesson)] }} · phiên bản {{ lesson.version ?? 0 }}
          <NuxtLink v-if="!deleted" :to="`/edit/${lesson.id}`" class="link">Sửa ►</NuxtLink>
        </p>
        <PixelPanel v-if="deleted" tone="sunken" class="deleted-bar">
          <p>🗑 Bài này đã bị xoá: học sinh không thấy bài và link của bài không mở được. Khôi phục để đưa bài về như trước khi xoá.</p>
          <PixelButton v-if="deleteRevision" variant="success" :disabled="busy" @click="restore(deleteRevision)">↺ Khôi phục bài đã xoá</PixelButton>
        </PixelPanel>
        <p v-if="message" :class="message.ok ? 'ok' : 'alert'" role="status">{{ message.text }}</p>
        <PixelPanel v-if="!revisions.length" tone="sunken">
          <p>Bài này chưa có lịch sử: bài tạo trước khi có nhật ký, chưa ai sửa từ đó. PITR của DynamoDB vẫn khôi phục được (xem DEPLOY.md).</p>
        </PixelPanel>
        <ol v-else class="revs">
          <li v-for="(r, i) in revisions" :key="r.id" class="rev px-surface">
            <div class="row">
              <span class="action" :class="r.action">{{ ACTION_LABEL[r.action] ?? r.action }}</span>
              <span class="when">{{ fmt(r.at) }}</span>
              <span class="who">{{ r.editorName || 'Ẩn danh' }}<template v-if="r.editorEmail"> · {{ r.editorEmail }}</template></span>
              <span v-if="i === 0" class="now">bản hiện tại</span>
            </div>
            <p class="summary">{{ r.summary }}<template v-if="r.after && r.before && r.after.title !== r.before.title"> · tên: “{{ r.before.title }}” → “{{ r.after.title }}”</template></p>
            <div class="row">
              <PixelButton size="sm" variant="info" :aria-expanded="open === r.id" @click="open = open === r.id ? null : r.id">{{ open === r.id ? 'Ẩn' : 'Xem từ' }}</PixelButton>
              <template v-if="i > 0 && r.after?.items?.length">
                <PixelButton v-if="confirming !== r.id" size="sm" :disabled="busy" @click="confirming = r.id">↺ Khôi phục bản này</PixelButton>
                <template v-else>
                  <span class="ask">Đưa bài về bản này?</span>
                  <PixelButton size="sm" variant="danger" :disabled="busy" @click="restore(r)">Khôi phục</PixelButton>
                  <PixelButton size="sm" @click="confirming = null">Thôi</PixelButton>
                </template>
              </template>
            </div>
            <LessonWordsDiff v-if="open === r.id && r.after?.items" :after="r.after.items" :before="r.before?.items ?? null" />
            <p v-else-if="open === r.id" class="muted">Bản này không có danh sách từ (bài cũ còn lưu theo cách trước round 8).</p>
          </li>
        </ol>
      </template>
    </template>
  </main>
</template>

<style scoped>
.lead {
  margin-bottom: var(--sp-4);
  color: var(--color-text-muted);
}
.lead strong {
  color: var(--color-highlight);
  font-weight: 400;
}
.link {
  margin-left: var(--sp-2);
  color: var(--color-info);
}
.deleted-bar {
  margin-bottom: var(--sp-4);
}
.ok {
  margin-bottom: var(--sp-4);
  color: var(--color-success);
}
.revs {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--sp-3);
}
.rev {
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
  padding: var(--sp-3);
  background: var(--color-surface);
  border: 2px solid var(--color-border-dim);
}
.row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-2) var(--sp-3);
}
.action {
  padding: 0 var(--sp-2);
  border: 2px solid currentColor;
  color: var(--color-info);
}
.action.approve {
  color: var(--color-success);
}
.action.reject {
  color: var(--color-danger);
}
.action.restore {
  color: var(--color-warm);
}
.when,
.who {
  color: var(--color-text-muted);
  font-size: var(--fs-sm);
  overflow-wrap: anywhere;
}
.now {
  padding: 0 var(--sp-1);
  background: var(--color-fill-success);
  color: var(--color-text-on-accent);
  font-size: var(--fs-sm);
}
.summary {
  overflow-wrap: anywhere;
}
.ask {
  color: var(--color-warm);
}
.muted {
  color: var(--color-text-muted);
}
</style>
