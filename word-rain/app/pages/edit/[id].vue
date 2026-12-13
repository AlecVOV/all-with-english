<script setup lang="ts">
/**
 * Edit a lesson (pending or approved). Since round 8: sign in with an email
 * code first; the server saves only if nobody saved since this page loaded
 * (version), and writes a revision (who, when, before/after). Words keep
 * their ids when their term is unchanged, so review boxes and statistics
 * keep following them. ?approve=1 (from the review page): approve after
 * saving ("Sửa rồi duyệt").
 */
import { canSeeFolder } from '../../utils/folderAccess';
import { ref, computed } from 'vue';
import type { WordInput, Lesson } from '../../composables/useWordSets';
import type { Folder } from '../../composables/useFolders';
import { assignItemIds, lessonStatus, STATUS_LABEL, type LessonItem } from '../../utils/lessonDiff';
import { newRecordId } from '../../utils/mutationBatch';

const route = useRoute();
const router = useRouter();
const { getWordSetWithWords, updateWordSet, setLessonFolder } = useWordSets();
const { listFolders } = useFolders();
const { viewer, ready: viewerReady } = useLessonViewer();
const { reviewLesson } = useLessonReview();
const { isTeacher } = useTeacher();
const { profile } = useProfile();

const wordSetId = computed(() => String(route.params.id));
const approveAfter = computed(() => route.query.approve === '1');
const loading = ref(false);
const loadError = ref('');
const lesson = ref<Lesson | null>(null);
const previous = ref<LessonItem[]>([]);
const initialTitle = ref('');
const initialWords = ref<WordInput[]>([]);
const folders = ref<Folder[]>([]);
const initialFolderId = ref<string | null>(null);
const formRef = ref();
const signedIn = ref(false);

async function load() {
  signedIn.value = true;
  loading.value = true;
  loadError.value = '';
  try {
    const [{ wordSet, words }, list] = await Promise.all([
      getWordSetWithWords(wordSetId.value),
      listFolders().catch(() => [] as Folder[]),
      viewerReady(),
    ]);
    lesson.value = wordSet;
    // round 9: the teacher's folders (community + their classes'), and always the lesson's own folder
    folders.value = isTeacher.value ? list.filter((f) => f.id === wordSet.folderId || canSeeFolder(f, viewer.value)) : [];
    initialFolderId.value = wordSet.folderId ?? null;
    initialTitle.value = wordSet.title;
    previous.value = words.map((w) => ({ id: w.id, term: w.term, meaning: w.meaning }));
    initialWords.value = words.map((w) => ({ term: w.term, meaning: w.meaning }));
  } catch (e: any) {
    loadError.value = e.message ?? 'Không tải được bài học';
  } finally {
    loading.value = false;
  }
}

async function handleSubmit(title: string, words: WordInput[], folderId: string | null | undefined) {
  const current = lesson.value;
  if (!current) return;
  try {
    const items = assignItemIds(words, previous.value, newRecordId);
    const saved = await updateWordSet(current.id, title, items, { expectedVersion: current.version ?? 0, editorName: profile.value.name });
    // the folder is not lesson content: a teacher's change goes on its own
    if (isTeacher.value && folderId !== undefined && (folderId ?? null) !== (current.folderId ?? null)) await setLessonFolder(current.id, folderId ?? null);
    if (approveAfter.value && isTeacher.value) {
      await reviewLesson(current.id, 'approve', { folderId: folderId ?? null, reviewerName: profile.value.name });
      router.push('/teacher/duyet');
      return;
    }
    // (audit 1.7) an editor's change to someone else's or an approved lesson waits for a teacher: the lesson did not change
    if (!isTeacher.value && saved.suggestionId && (saved.version ?? 0) === (current.version ?? 0)) {
      router.push({ path: '/cho-duyet', query: { suggested: '1' } });
      return;
    }
    router.push(lessonStatus(saved) === 'approved' ? '/' : '/cho-duyet');
  } catch (e: any) {
    formRef.value?.setError(e.message ?? 'Có lỗi xảy ra, thử lại nhé');
    formRef.value?.setSubmitting(false);
  }
}
</script>

<template>
  <main class="page">
    <NuxtLink to="/" class="back-link">◄ Danh sách bài học</NuxtLink>
    <h1 class="page-title">Sửa bài học</h1>
    <EmailCodeLogin why="Để sửa bài, đăng nhập bằng email (không cần mật khẩu). Mỗi lần lưu đều ghi lại ai sửa và sửa gì, nên sửa nhầm vẫn khôi phục được." @done="load" />

    <template v-if="signedIn">
      <p v-if="loading" class="status" role="status">Đang tải<span class="blink">_</span></p>
      <p v-else-if="loadError" class="alert" role="alert">{{ loadError }}</p>
      <template v-else-if="lesson">
        <p class="state">
          Trạng thái: <strong>{{ STATUS_LABEL[lessonStatus(lesson)] }}</strong>
          <template v-if="lesson.createdByName"> · tạo bởi {{ lesson.createdByName }}</template>
          <template v-if="lesson.rejectReason"> · lý do từ chối: {{ lesson.rejectReason }}</template>
          <NuxtLink v-if="isTeacher" :to="`/lich-su/${lesson.id}`" class="history">Lịch sử sửa ►</NuxtLink>
        </p>
        <p v-if="approveAfter && isTeacher" class="note">Lưu xong sẽ duyệt bài luôn.</p>
        <WordSetForm
          ref="formRef"
          :initial-title="initialTitle"
          :initial-words="initialWords"
          :folders="folders"
          :initial-folder-id="initialFolderId"
          :submit-label="approveAfter && isTeacher ? 'Lưu và duyệt' : 'Cập nhật bài học'"
          @submit="handleSubmit"
        />
      </template>
    </template>
  </main>
</template>

<style scoped>
.state {
  margin-bottom: var(--sp-4);
  color: var(--color-text-muted);
}
.state strong {
  color: var(--color-highlight);
  font-weight: 400;
}
.history {
  margin-left: var(--sp-3);
  color: var(--color-info);
}
.note {
  margin-bottom: var(--sp-3);
  color: var(--color-success);
}
</style>
