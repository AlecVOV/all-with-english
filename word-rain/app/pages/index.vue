<script setup lang="ts">
import { ref, onMounted } from 'vue';

const { listWordSets, deleteWordSet } = useWordSets();
// Deleting a whole lesson is for signed-in teachers only (the backend refuses guests).
const { isTeacher } = useTeacher();
const wordSets = ref<Awaited<ReturnType<typeof listWordSets>>>([]);
const loading = ref(true);
const error = ref('');
const deleteError = ref('');
const deletingId = ref<string | null>(null);
// The lesson waiting for the user to type its name in ConfirmDeleteDialog.
const pendingDelete = ref<{ id: string; title: string } | null>(null);

async function load() {
  loading.value = true;
  error.value = '';
  try {
    wordSets.value = await listWordSets();
  } catch (e: any) {
    error.value = e.message ?? 'Không tải được danh sách bài học';
  } finally {
    loading.value = false;
  }
}

function askDelete(id: string) {
  if (deletingId.value) return;
  const ws = wordSets.value.find((w) => w.id === id);
  if (ws) pendingDelete.value = { id, title: ws.title };
}

async function handleDelete() {
  const id = pendingDelete.value?.id;
  pendingDelete.value = null;
  if (!id || deletingId.value) return;
  deleteError.value = '';
  deletingId.value = id;
  try {
    await deleteWordSet(id);
    wordSets.value = wordSets.value.filter((w) => w.id !== id);
  } catch (e: any) {
    // Keep the list on screen: a failed delete must not look like a failed load.
    deleteError.value = e.message ?? 'Không xoá được bài học';
  } finally {
    deletingId.value = null;
  }
}

onMounted(load);
</script>

<template>
  <main class="page">
    <header class="page-header">
      <h1 class="logo font-arcade">
        <span class="logo-word">WORD</span>
        <span class="logo-word rain">RAIN</span>
      </h1>
      <p class="tagline">Gõ đúng từ tiếng Anh trước khi nó rơi chạm đất!</p>
      <PixelButton to="/create" variant="success" size="lg">+ Bài học mới</PixelButton>
    </header>

    <p v-if="loading" class="status" role="status">Đang tải<span class="blink">_</span></p>
    <p v-else-if="error" class="alert" role="alert">{{ error }}</p>
    <template v-else>
      <p v-if="deleteError" class="alert" role="alert">{{ deleteError }}</p>
      <h2 class="section-title font-arcade">SELECT STAGE</h2>
      <PixelPanel v-if="wordSets.length === 0" tone="sunken">
        <p class="empty">Chưa có bài học nào. Bấm “Bài học mới” để bắt đầu nhập từ vựng.</p>
      </PixelPanel>
      <WordSetList
        v-else
        :word-sets="wordSets"
        :deleting-id="deletingId"
        :can-delete="isTeacher"
        @delete="askDelete"
      />
    </template>
    <p class="teacher-link">
      <NuxtLink to="/teacher">Dành cho giáo viên ►</NuxtLink>
    </p>
    <ConfirmDeleteDialog
      :title="pendingDelete?.title ?? null"
      @confirm="handleDelete"
      @cancel="pendingDelete = null"
    />
  </main>
</template>

<style scoped>
.page-header {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--sp-4);
  margin-bottom: var(--sp-10);
}
.logo {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-4);
  font-size: var(--fs-arcade-xl);
  line-height: 1.2;
  color: var(--color-info);
  text-shadow: 4px 4px 0 var(--color-shadow);
}
.logo .rain {
  color: var(--color-accent);
}
.tagline {
  font-size: var(--fs-md);
  color: var(--color-text-muted);
}
.section-title {
  margin: var(--sp-6) 0 var(--sp-4);
  font-size: var(--fs-arcade-md);
  color: var(--color-accent);
}
.alert {
  margin-bottom: var(--sp-4);
}
.empty {
  font-size: var(--fs-md);
}
.teacher-link {
  margin-top: var(--sp-10);
  text-align: right;
  font-size: var(--fs-sm);
}
.teacher-link a {
  color: var(--color-text-muted);
  text-underline-offset: 4px;
}
@media (max-width: 480px) {
  .logo {
    font-size: var(--fs-arcade-lg);
  }
}
</style>
