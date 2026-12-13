<script setup lang="ts">
/**
 * New lesson. Since round 8: sign in with an email code first; the lesson
 * waits for a teacher's approval ("Đang chờ duyệt") unless a teacher makes
 * it. Every save writes a revision on the server.
 */
import { visibleFolders } from '../utils/folderAccess';
import { computed, ref } from 'vue';
import type { WordInput } from '../composables/useWordSets';
import type { Folder } from '../composables/useFolders';
import { assignItemIds } from '../utils/lessonDiff';
import { newRecordId } from '../utils/mutationBatch';

const { createWordSet } = useWordSets();
const { listFolders } = useFolders();
const { viewer, ready: viewerReady } = useLessonViewer();
const { isTeacher } = useTeacher();
const { profile } = useProfile();
const route = useRoute();
const router = useRouter();
const formRef = ref();
/** ?folder=<id> (from a folder page): a teacher's new lesson goes in that folder */
const presetFolder = typeof route.query.folder === 'string' ? route.query.folder : null;
const folders = ref<Folder[]>([]);
const signedIn = ref(false);
/** only teachers/admins file lessons in folders */
const pickerFolders = computed(() => (isTeacher.value ? folders.value : []));

async function onSignedIn() {
  signedIn.value = true;
  try {
    const [list] = await Promise.all([listFolders(), viewerReady()]);
    // round 9: community folders + the teacher's own classes' (utils/folderAccess)
    folders.value = visibleFolders(list, viewer.value);
  } catch {
    // no folders: the form just has no picker
  }
}

async function handleSubmit(title: string, words: WordInput[], folderId: string | null | undefined) {
  try {
    const items = assignItemIds(words, [], newRecordId);
    const lesson = await createWordSet(title, items, { folderId: folderId ?? null, creatorName: profile.value.name });
    if (lesson.status === 'pending') router.push(`/cho-duyet?moi=${lesson.id}`);
    else router.push(folderId ? `/folder/${folderId}` : '/');
  } catch (e: any) {
    formRef.value?.setError(e.message ?? 'Có lỗi xảy ra, thử lại nhé');
    formRef.value?.setSubmitting(false);
  }
}
</script>

<template>
  <main class="page">
    <NuxtLink :to="presetFolder ? `/folder/${presetFolder}` : '/'" class="back-link">◄ {{ presetFolder ? 'Về thư mục' : 'Danh sách bài học' }}</NuxtLink>
    <h1 class="page-title">Nhập từ vựng mới</h1>
    <EmailCodeLogin @done="onSignedIn" />
    <template v-if="signedIn">
      <p v-if="!isTeacher" class="note">Bài mới sẽ nằm ở mục <NuxtLink to="/cho-duyet">Đang chờ duyệt</NuxtLink> cho tới khi giáo viên duyệt.</p>
      <WordSetForm ref="formRef" :folders="pickerFolders" :initial-folder-id="presetFolder" @submit="handleSubmit" />
    </template>
  </main>
</template>

<style scoped>
.note {
  margin-bottom: var(--sp-4);
  color: var(--color-text-muted);
}
</style>
