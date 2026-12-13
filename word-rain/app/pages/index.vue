<script setup lang="ts">
import { computed, ref, onMounted } from 'vue';
import { BADGES, liveStreak, loadStreak, loadUnlocked } from '../utils/achievements';
import { browserStore } from '../utils/localStore';
import { UNFILED_LABEL } from '../utils/folders';
import { homeSections, visibleLessons } from '../utils/folderAccess';
import { isApproved, isInReview } from '../utils/lessonDiff';
import type { Folder } from '../composables/useFolders';

const { listWordSets, deleteWordSet } = useWordSets();
const { listFolders } = useFolders();
const { profile } = useProfile();
/** lessons waiting for a teacher (or rejected), shown on /cho-duyet */
const pendingCount = ref(0);
/** null: the folders could not be read (then only lessons in no folder are listed) */
const folders = ref<Folder[] | null>([]);
// round 9: class folders only for their classes (utils/folderAccess)
const { viewer, ready: viewerReady, classList } = useLessonViewer();
/** "Thư mục của lớp bạn", then "Cộng đồng" (community folders, then lessons in no folder) */
const sections = computed(() => homeSections(wordSets.value, folders.value, viewer.value, classList.value));
const hasClassFolders = computed(() => sections.value.classes.length > 0 || sections.value.otherClasses.length > 0);
const isEmpty = computed(() => !hasClassFolders.value && !sections.value.community.folders.length && !sections.value.community.unfiled.length);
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
    const [sets, list] = await Promise.all([listWordSets({ offlineCopy: true, status: 'all' }), listFolders().catch(() => null), viewerReady()]);
    // round 8: only approved lessons are on the main list; the rest wait on /cho-duyet
    wordSets.value = sets.filter(isApproved);
    // (pending lessons in a class folder count only for those who see that folder)
    pendingCount.value = visibleLessons(sets.filter(isInReview), list, viewer.value).length;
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
    await deleteWordSet(id, profile.value.name);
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
      <p v-if="folders === null" class="note" role="status">Chưa tải được thư mục: tạm thời chỉ hiện các bài không nằm trong thư mục nào.</p>
      <PixelPanel v-if="isEmpty" tone="sunken">
        <p class="empty">Chưa có bài học nào. Bấm “Bài học mới” để bắt đầu nhập từ vựng.</p>
      </PixelPanel>
      <template v-else>
        <section v-if="hasClassFolders" class="zone" aria-labelledby="zone-class">
          <h3 id="zone-class" class="zone-title">🏫 {{ sections.classes.length ? 'Thư mục của lớp bạn' : 'Thư mục của các lớp' }}</h3>
          <div v-for="c in sections.classes" :key="c.classId" class="class-group">
            <h4 v-if="sections.classes.length > 1 || sections.otherClasses.length" class="class-title">Lớp {{ c.className }}</h4>
            <ul class="folders" :aria-label="`Thư mục của lớp ${c.className}`">
              <li v-for="g in c.folders" :key="g.folder.id">
                <FolderCard :folder="g.folder" :count="g.lessons.length" />
              </li>
            </ul>
          </div>
          <div v-if="sections.otherClasses.length" class="class-group">
            <h4 class="class-title">Lớp khác (quản trị viên thấy hết)</h4>
            <ul class="folders" aria-label="Thư mục của các lớp khác">
              <li v-for="g in sections.otherClasses" :key="g.folder.id">
                <FolderCard :folder="g.folder" :count="g.lessons.length" />
              </li>
            </ul>
          </div>
        </section>
        <section class="zone" aria-labelledby="zone-community">
          <h3 v-if="hasClassFolders" id="zone-community" class="zone-title">🌐 Cộng đồng</h3>
          <ul v-if="sections.community.folders.length" class="folders" aria-label="Thư mục cộng đồng">
            <li v-for="g in sections.community.folders" :key="g.folder.id">
              <FolderCard :folder="g.folder" :count="g.lessons.length" />
            </li>
          </ul>
          <h3 v-if="sections.community.folders.length && sections.community.unfiled.length" class="unfiled-title">{{ UNFILED_LABEL }}</h3>
          <WordSetList
            v-if="sections.community.unfiled.length"
            :word-sets="sections.community.unfiled"
            :deleting-id="deletingId"
            :can-delete="isTeacher"
            :can-history="isTeacher"
            @delete="askDelete"
          />
        </section>
      </template>
    </template>
    <ConfirmDeleteDialog
      :title="pendingDelete?.title ?? null"
      detail="sẽ bị ẩn khỏi mọi danh sách và link chia sẻ. Giáo viên khôi phục được trong lịch sử của bài (khu giáo viên → Bài đã xoá)."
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
.zone + .zone {
  margin-top: var(--sp-6);
}
.zone-title {
  margin: 0 0 var(--sp-4);
  color: var(--color-highlight);
  font-size: var(--fs-lg);
}
.class-title {
  margin: 0 0 var(--sp-3);
  color: var(--color-text-muted);
  font-size: var(--fs-md);
}
.note {
  margin-bottom: var(--sp-4);
  color: var(--color-text-muted);
  font-size: var(--fs-sm);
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
