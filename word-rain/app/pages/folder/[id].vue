<script setup lang="ts">
/** One lesson folder: its lessons, as on the home page, with a way back. */
import { computed, onMounted, ref } from 'vue';
import type { Folder, FolderLesson } from '../../composables/useFolders';
import { isApproved } from '../../utils/lessonDiff';
import { canSeeFolder, folderClassIds } from '../../utils/folderAccess';

const route = useRoute();
const folderId = computed(() => String(route.params.id));
const { getFolderWithLessons } = useFolders();
const { getClassroom } = useClassrooms();
// round 9: a class folder is for its classes only (utils/folderAccess)
const { viewer, ready: viewerReady } = useLessonViewer();

const folder = ref<Folder | null>(null);
const lessons = ref<FolderLesson[]>([]);
const loading = ref(true);
const error = ref('');
/** a class folder this viewer is not in: the classes' names (or '' when unknown) */
const lockedFor = ref<string | null>(null);
/** leaving a class while on the page hides it again */
const locked = computed(() => !!folder.value && !canSeeFolder(folder.value, viewer.value));

/** "9A1, 9A2": the names of the folder's classes (guests may read classes) */
async function classNames(f: Folder): Promise<string> {
  const settled = await Promise.allSettled(folderClassIds(f).slice(0, 5).map((id) => getClassroom(id)));
  return settled
    .flatMap((r) => (r.status === 'fulfilled' && r.value ? [r.value.name] : []))
    .join(', ');
}

onMounted(async () => {
  try {
    const [found] = await Promise.all([getFolderWithLessons(folderId.value), viewerReady()]);
    if (!found) error.value = 'Không tìm thấy thư mục này (có thể đã bị xoá). Các bài trong đó vẫn ở trang chủ.';
    else {
      folder.value = found.folder;
      if (!canSeeFolder(found.folder, viewer.value)) lockedFor.value = await classNames(found.folder).catch(() => '');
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
    <PixelPanel v-else-if="folder && locked" tone="sunken" class="locked">
      <h1 class="page-title"><span class="icon" aria-hidden="true">🔒</span> Thư mục của lớp</h1>
      <p>
        <template v-if="lockedFor">Thư mục này dành cho lớp <strong>{{ lockedFor }}</strong>, nhập mã lớp để xem.</template>
        <template v-else>Thư mục này dành cho một lớp học, nhập mã lớp để xem.</template>
      </p>
      <PixelButton to="/profile" variant="primary">Nhập mã lớp</PixelButton>
    </PixelPanel>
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
.locked {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--sp-4);
}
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
