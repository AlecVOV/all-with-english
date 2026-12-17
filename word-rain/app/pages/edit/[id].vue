<script setup lang="ts">
/**
 * Edit a lesson (pending or approved). Since round 8: sign in with an email
 * code first; the server saves only if nobody saved since this page loaded
 * (version), and writes a revision (who, when, before/after). Words keep
 * their ids when their term is unchanged, so review boxes and statistics
 * keep following them. ?approve=1 (from the review page): approve after
 * saving ("Sửa rồi duyệt").
 * Round 11, "Tách loại từ": meanings typed before parts of speech existed
 * ("(n) quả táo") are shown split, before and after; nothing is written until
 * the button is pressed, and then through saveLesson like any edit (a
 * revision, so it can be undone from the history).
 */
import { canSeeFolder } from '../../utils/folderAccess';
import { ref, computed } from 'vue';
import type { WordInput, Lesson } from '../../composables/useWordSets';
import type { Folder } from '../../composables/useFolders';
import { assignItemIds, lessonStatus, posOf, STATUS_LABEL, type LessonItem } from '../../utils/lessonDiff';
import { posShort, splitPosFromMeaning } from '../../utils/wordLine';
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
/** bumps after "Tách loại từ" saved: the form starts again from the saved lesson */
const formKey = ref(0);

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
    previous.value = words.map((w) => ({ id: w.id, term: w.term, meaning: w.meaning, pos: w.pos ?? null }));
    initialWords.value = words.map((w) => ({ term: w.term, meaning: w.meaning, pos: w.pos ?? null }));
    formKey.value = formKey.value + 1;
  } catch (e: any) {
    loadError.value = e.message ?? 'Không tải được bài học';
  } finally {
    loading.value = false;
  }
}

// ---------- "Tách loại từ" ----------
const splitOpen = ref(false);
const splitBusy = ref(false);
const splitMsg = ref<{ ok: boolean; text: string } | null>(null);
/** words with no part of speech whose meaning starts with one */
const splits = computed(() =>
  previous.value.flatMap((w) => {
    if (posOf(w)) return [];
    const s = splitPosFromMeaning(w.meaning);
    return s ? [{ id: w.id, term: w.term, before: w.meaning, pos: s.pos, meaning: s.meaning }] : [];
  }),
);

async function saveSplit() {
  const current = lesson.value;
  if (!current || !splits.value.length) return;
  splitBusy.value = true;
  splitMsg.value = null;
  try {
    const byId = new Map(splits.value.map((s) => [s.id, s]));
    const items = previous.value.map((w) => {
      const s = byId.get(w.id);
      return s ? { ...w, pos: s.pos, meaning: s.meaning } : { ...w, pos: posOf(w) };
    });
    const saved = await updateWordSet(current.id, current.title, items, { expectedVersion: current.version ?? 0, editorName: profile.value.name });
    const count = byId.size;
    await load();
    splitOpen.value = false;
    splitMsg.value = {
      ok: true,
      text:
        saved.suggestionId && (saved.version ?? 0) === (current.version ?? 0)
          ? `Đã gửi đề xuất tách loại từ cho ${count} từ: chờ giáo viên áp dụng.`
          : `Đã tách loại từ cho ${count} từ. Lịch sử sửa có bản trước, khôi phục được.`,
    };
  } catch (e: any) {
    splitMsg.value = { ok: false, text: e.message ?? 'Không lưu được, thử lại nhé' };
  } finally {
    splitBusy.value = false;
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
        <PixelPanel v-if="splits.length || splitMsg" label="POS" class="split">
          <template v-if="splits.length">
            <p>
              <strong>{{ splits.length }}</strong> từ có loại từ nằm trong nghĩa (ví dụ “(n) quả táo”).
              Tách ra thành cột loại từ riêng để dùng được trong trò Word Form.
            </p>
            <PixelButton v-if="!splitOpen" variant="info" @click="splitOpen = true">🔀 Tách loại từ (xem trước)</PixelButton>
            <template v-else>
              <div class="split-wrap">
                <table class="split-table">
                  <thead>
                    <tr><th scope="col">Từ</th><th scope="col">Trước</th><th scope="col">Sau: loại</th><th scope="col">Sau: nghĩa</th></tr>
                  </thead>
                  <tbody>
                    <tr v-for="s in splits" :key="s.id">
                      <td class="t">{{ s.term }}</td>
                      <td class="old">{{ s.before }}</td>
                      <td class="p">{{ s.pos }} {{ posShort(s.pos) }}</td>
                      <td>{{ s.meaning }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p class="note">Chỉ những từ trong bảng thay đổi. Bấm lưu mới ghi, có lịch sử để khôi phục.</p>
              <div class="split-actions">
                <PixelButton variant="success" :disabled="splitBusy" @click="saveSplit">{{ splitBusy ? 'Đang lưu…' : `Lưu: tách ${splits.length} từ` }}</PixelButton>
                <PixelButton :disabled="splitBusy" @click="splitOpen = false">Huỷ</PixelButton>
              </div>
            </template>
          </template>
          <p v-if="splitMsg" :class="splitMsg.ok ? 'ok' : 'alert'" role="status">{{ splitMsg.text }}</p>
        </PixelPanel>
        <WordSetForm
          :key="formKey"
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
.split {
  display: flex;
  flex-direction: column;
  gap: var(--sp-3);
  margin-bottom: var(--sp-6);
}
.split-wrap {
  max-height: 360px;
  overflow: auto;
  border: 2px solid var(--color-border-dim);
}
.split-table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--fs-sm);
}
.split-table th,
.split-table td {
  padding: 2px var(--sp-2);
  border-bottom: 1px solid var(--color-border-dim);
  text-align: left;
  vertical-align: top;
  overflow-wrap: break-word;
}
.split-table th {
  color: var(--color-text-muted);
  font-weight: normal;
}
.split-table .t {
  color: var(--color-highlight);
}
.split-table .old {
  color: var(--color-text-muted);
  text-decoration: line-through;
}
.split-table .p {
  color: var(--color-info);
  white-space: nowrap;
}
.split-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-2);
}
.ok {
  color: var(--color-success);
}
</style>
