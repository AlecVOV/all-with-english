<script setup lang="ts">
/** One lesson folder: its lessons, as on the home page, with a way back. */
import { computed, onMounted, ref } from 'vue';
import type { Folder, FolderLesson } from '../../composables/useFolders';
import { isApproved } from '../../utils/lessonDiff';

const route = useRoute();
const folderId = computed(() => String(route.params.id));
const { getFolderWithLessons } = useFolders();

const folder = ref<Folder | null>(null);
const lessons = ref<FolderLesson[]>([]);
const loading = ref(true);
const error = ref('');

onMounted(async () => {
  try {
    const found = await getFolderWithLessons(folderId.value);
    if (!found) error.value = 'Không tìm thấy thư mục này (có thể đã bị xoá). Các bài trong đó vẫn ở trang chủ.';
    else {
      folder.value = found.folder;
      // only approved lessons (a filed lesson sent back for review waits on /cho-duyet)
      lessons.value = found.lessons.filter(isApproved);
    }
  } catch (e) {
    error.value = (e as Error).message || 'Không tải được thư mục';
  } finally {
    loading.value = false;
  }
});
</script>

<template>
  <main class="page">
    <NuxtLink to="/" class="back-link">◄ Danh sách bài học</NuxtLink>
    <p v-if="loading" class="status" role="status">Đang tải<span class="blink">_</span></p>
    <p v-else-if="error" class="alert" role="alert">{{ error }}</p>
    <template v-else-if="folder">
      <h1 class="page-title"><span class="icon" aria-hidden="true">📁</span> {{ folder.title }}</h1>
      <p v-if="folder.description" class="desc">{{ folder.description }}</p>
      <div class="bar">
        <p class="lead"><span class="font-arcade num">{{ lessons.length }}</span> bài</p>
        <PixelButton :to="`/create?folder=${folder.id}`" variant="success">+ Bài mới trong thư mục</PixelButton>
      </div>
      <PixelPanel v-if="!lessons.length" tone="sunken">
        <p>Thư mục này chưa có bài nào. Khi tạo hoặc sửa bài, chọn thư mục “{{ folder.title }}” để đưa bài vào đây.</p>
      </PixelPanel>
      <WordSetList v-else :word-sets="lessons" />
    </template>
  </main>
</template>

<style scoped>
.desc {
  margin-top: calc(-1 * var(--sp-2));
  margin-bottom: var(--sp-4);
  color: var(--color-text-muted);
}
.bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-3);
  margin-bottom: var(--sp-6);
}
.lead {
  color: var(--color-text-muted);
}
.num {
  color: var(--color-info);
  font-size: var(--fs-arcade-md);
}
</style>
