<script setup lang="ts">
import { computed, ref, onMounted } from 'vue';
import { BADGES, liveStreak, loadStreak, loadUnlocked } from '../utils/achievements';
import { browserStore } from '../utils/localStore';
import { groupByFolder, UNFILED_LABEL } from '../utils/folders';
import { isApproved } from '../utils/lessonDiff';
import type { Folder } from '../composables/useFolders';

const { listWordSets, deleteWordSet } = useWordSets();
const { listFolders } = useFolders();
const { profile } = useProfile();
/** lessons waiting for a teacher (or rejected), shown on /cho-duyet */
const pendingCount = ref(0);
const folders = ref<Folder[]>([]);
/** folders first (with how many lessons each holds), then the lessons in none */
const grouped = computed(() => groupByFolder(wordSets.value, folders.value));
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
    // folders are a nicety: if they cannot be read, every lesson is simply listed
    const [sets, list] = await Promise.all([listWordSets({ offlineCopy: true, status: 'all' }), listFolders().catch(() => [] as Folder[])]);
    // round 8: only approved lessons are on the main list; the rest wait on /cho-duyet
    wordSets.value = sets.filter(isApproved);
    pendingCount.value = sets.filter((l) => !isApproved(l)).length;
    folders.value = list;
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

const { def: themeDef, pickerOpen } = useTheme();

// streak and badge count (this browser only), read when the page opens
const streak = ref(0);
const badgeCount = ref(0);
onMounted(() => {
  const store = browserStore();
  streak.value = liveStreak(loadStreak(store));
  badgeCount.value = loadUnlocked(store).length;
});

onMounted(load);
</script>

<template>
  <main class="page">
    <header class="page-header">
      <div class="logo-row">
        <h1 class="logo font-arcade">
          <span class="logo-word">WORD</span>
          <span class="logo-word rain">RAIN</span>
        </h1>
        <span v-if="themeDef.icons.length" class="theme-icons" aria-hidden="true">
          <ThemeIcon v-for="ic in themeDef.icons" :key="ic.name" :art="ic.art" :size="36" />
        </span>
        <NuxtLink to="/profile" class="profile-chip px-sunken" title="Profile">
          <PixelAvatar :avatar="profile.avatar" :size="36" />
          <span class="profile-name">{{ profile.name || 'Profile' }}</span>
        </NuxtLink>
      </div>
      <p class="tagline">Gõ đúng từ tiếng Anh trước khi nó rơi chạm đất!</p>
      <div class="header-actions">
        <PixelButton to="/create" variant="success" size="lg">+ Bài học mới</PixelButton>
        <PixelButton v-if="pendingCount" to="/cho-duyet" variant="secondary" size="lg">⏳ Chờ duyệt ({{ pendingCount }})</PixelButton>
        <NuxtLink to="/badges" class="streak-chip px-sunken" :title="`Chuỗi ${streak} ngày, ${badgeCount} huy hiệu`">
          <StreakIcon :size="22" :locked="streak === 0" />
          <span class="font-arcade">{{ streak }}</span>
          <PixelMedal :size="22" :locked="badgeCount === 0" />
          <span class="font-arcade">{{ badgeCount }}/{{ BADGES.length }}</span>
          <span class="chip-label">Huy hiệu</span>
        </NuxtLink>
        <PixelButton to="/battle" variant="danger" size="lg">⚔ Thi đấu</PixelButton>
        <PixelButton to="/chain" variant="success" size="lg">🔗 Nối từ</PixelButton>
        <PixelButton variant="info" size="lg" @click="pickerOpen = true">🎨 Theme</PixelButton>
        <InstallApp />
      </div>
    </header>

    <SeasonBanner />
    <StudentClassPanel />

    <p v-if="loading" class="status" role="status">Đang tải<span class="blink">_</span></p>
    <p v-else-if="error" class="alert" role="alert">{{ error }}</p>
    <template v-else>
      <p v-if="deleteError" class="alert" role="alert">{{ deleteError }}</p>
      <h2 class="section-title font-arcade">SELECT STAGE</h2>
      <PixelPanel v-if="wordSets.length === 0 && folders.length === 0" tone="sunken">
        <p class="empty">Chưa có bài học nào. Bấm “Bài học mới” để bắt đầu nhập từ vựng.</p>
      </PixelPanel>
      <template v-else>
        <ul v-if="grouped.folders.length" class="folders" aria-label="Thư mục bài học">
          <li v-for="g in grouped.folders" :key="g.folder.id">
            <FolderCard :folder="g.folder" :count="g.lessons.length" />
          </li>
        </ul>
        <h3 v-if="grouped.folders.length && grouped.unfiled.length" class="unfiled-title">{{ UNFILED_LABEL }}</h3>
        <WordSetList
          v-if="grouped.unfiled.length"
          :word-sets="grouped.unfiled"
          :deleting-id="deletingId"
          :can-delete="isTeacher"
          :can-history="isTeacher"
          @delete="askDelete"
        />
      </template>
    </template>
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
  color: var(--color-highlight);
}
.logo-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-4);
}
.profile-chip {
  display: inline-flex;
  align-items: center;
  gap: var(--sp-2);
  max-width: 100%;
  min-height: 48px;
  padding: var(--sp-1) var(--sp-3) var(--sp-1) var(--sp-1);
  background: var(--color-surface-sunken);
  color: var(--color-text);
  border: var(--border) solid var(--color-border-dim);
  box-shadow: var(--shadow);
  text-decoration: none;
}
.profile-chip:hover,
.profile-chip:focus-visible {
  border-color: var(--color-accent);
}
.profile-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 14ch;
  font-size: var(--fs-md);
}
.theme-icons {
  display: inline-flex;
  gap: var(--sp-2);
}
.header-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-3);
}
.streak-chip {
  display: inline-flex;
  align-items: center;
  gap: var(--sp-2);
  min-height: 48px;
  padding: var(--sp-1) var(--sp-3);
  background: var(--color-surface-sunken);
  color: var(--color-highlight);
  border: var(--border) solid var(--color-border-dim);
  box-shadow: var(--shadow);
  font-size: var(--fs-arcade-sm);
  text-decoration: none;
}
.streak-chip:hover,
.streak-chip:focus-visible {
  border-color: var(--color-accent);
}
.chip-label {
  color: var(--color-text);
  font-size: var(--fs-md);
}
.tagline {
  font-size: var(--fs-md);
  color: var(--color-text-muted);
}
.section-title {
  margin: var(--sp-6) 0 var(--sp-4);
  font-size: var(--fs-arcade-md);
  color: var(--color-highlight);
}
.alert {
  margin-bottom: var(--sp-4);
}
.folders {
  list-style: none;
  margin: 0 0 var(--sp-8);
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: var(--sp-5);
}
.unfiled-title {
  margin: 0 0 var(--sp-4);
  color: var(--color-text-muted);
  font-size: var(--fs-lg);
}
.empty {
  font-size: var(--fs-md);
}
@media (max-width: 480px) {
  .logo {
    font-size: var(--fs-arcade-lg);
  }
}
</style>
