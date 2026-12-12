<script setup lang="ts">
import { onMounted, ref } from 'vue';
import type { WordInput } from '../composables/useWordSets';
import type { Folder } from '../composables/useFolders';

const { createWordSet } = useWordSets();
const { listFolders } = useFolders();
const route = useRoute();
const router = useRouter();
const formRef = ref();
/** ?folder=<id> (from a folder page): the new lesson goes in that folder */
const presetFolder = typeof route.query.folder === 'string' ? route.query.folder : null;
const folders = ref<Folder[]>([]);
const ready = ref(false);

onMounted(async () => {
  try {
    folders.value = await listFolders();
  } catch {
    // no folders (or none yet on this backend): the form just has no picker
  } finally {
    ready.value = true;
  }
});

async function handleSubmit(title: string, words: WordInput[], folderId: string | null | undefined) {
  try {
    await createWordSet(title, words, folderId ?? null);
    router.push(folderId ? `/folder/${folderId}` : '/');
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
    <p v-if="!ready" class="status" role="status">Đang tải<span class="blink">_</span></p>
    <WordSetForm v-else ref="formRef" :folders="folders" :initial-folder-id="presetFolder" @submit="handleSubmit" />
  </main>
</template>
