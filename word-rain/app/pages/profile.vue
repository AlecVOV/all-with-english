<script setup lang="ts">
/**
 * Profile, kept on this device (no account yet): name and pixel avatar,
 * classes, stats, badges, theme, recent rounds, a backup file to move to
 * another device, and "clear this device". A signed-in teacher also sees
 * their email and the classes they teach.
 */
import { computed, onMounted, ref } from 'vue';
import { BADGES, liveStreak, loadStats, loadStreak, loadUnlocked } from '../utils/achievements';
import { browserStore } from '../utils/localStore';
import { loadHistory, type HistoryEntry } from '../utils/history';
import { applyBackup, backupFileName, clearWordRainData, makeBackup, parseBackup, type BackupFile } from '../utils/backup';
import { AVATAR_COLORS, AVATAR_COLOR_NAMES, AVATAR_KINDS, AVATAR_NAMES } from '../utils/avatars';
import { classSummaries, type ClassSummary } from '../utils/classroom';
import { NAME_MAX } from '../composables/useGameResults';
import { sameProfile, type RemoteProfile } from '../composables/useAccountProfile';
import { SPEED_LABELS, type GameSpeed } from '../composables/useGameState';

const { profile, update, reload } = useProfile();
const teacher = useTeacher();
const { session, isTeacher } = teacher;
const { def: themeDef, pickerOpen } = useTheme();

const name = computed({ get: () => profile.value.name, set: (v: string) => update({ name: v }) });

// ---------- stats (this device) ----------
const stats = ref(loadStats(browserStore()));
const streak = ref(loadStreak(browserStore()));
const badges = ref(loadUnlocked(browserStore()).length);
const history = ref<HistoryEntry[]>([]);

const STYLE_LABELS: Record<string, string> = { type: 'Gõ từ', reverse: 'Chọn nghĩa', listen: 'Nghe chép', copy: 'Gõ theo' };
const fmtDate = (iso: string) => new Date(iso).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

function refresh() {
  const store = browserStore();
  stats.value = loadStats(store);
  streak.value = loadStreak(store);
  badges.value = loadUnlocked(store).length;
  history.value = loadHistory(store);
}

// ---------- teacher ----------
const teaching = ref<ClassSummary[]>([]);
const teacherError = ref('');
async function loadTeaching() {
  try {
    const [classes, assignments, results] = await Promise.all([useClassrooms().listClassrooms(), useAssignments().listAssignments(), useGameResults().listResults()]);
    const mine = classes.filter((c) => c.owner === session.value?.sub);
    teaching.value = classSummaries(mine, assignments, results);
  } catch (e) {
    teacherError.value = (e as Error).message;
  }
}

// ---------- profile on an account (round 8) ----------
const accountApi = useAccountProfile();
const { signedIn } = teacher;
const remote = ref<RemoteProfile | null>(null);
const remoteChecked = ref(false);
const accountBusy = ref(false);
const accountMsg = ref<{ ok: boolean; text: string } | null>(null);
/** on the account and on this device, and they differ: ask which to keep */
const conflict = computed(() => !!remote.value && !sameProfile(remote.value.profile, profile.value));

async function checkAccount() {
  accountMsg.value = null;
  try {
    remote.value = await accountApi.load();
  } catch (e) {
    accountMsg.value = { ok: false, text: (e as Error).message };
  } finally {
    remoteChecked.value = true;
  }
}

async function pushProfile() {
  accountBusy.value = true;
  accountMsg.value = null;
  try {
    await accountApi.save(profile.value, !!remote.value);
    remote.value = { profile: JSON.parse(JSON.stringify(profile.value)), updatedAt: new Date().toISOString() };
    accountMsg.value = { ok: true, text: 'Đã lưu profile lên tài khoản. Đăng nhập email này ở máy khác rồi bấm "Dùng bản trên tài khoản".' };
  } catch (e) {
    accountMsg.value = { ok: false, text: (e as Error).message };
  } finally {
    accountBusy.value = false;
  }
}

function pullProfile() {
  if (!remote.value) return;
  update({ ...remote.value.profile });
  accountMsg.value = { ok: true, text: 'Đã dùng profile trên tài khoản cho máy này.' };
}

async function onSignedIn() {
  await checkAccount();
}

// ---------- backup ----------
const backupMsg = ref<{ ok: boolean; text: string } | null>(null);
const pendingRestore = ref<BackupFile | null>(null);

function download() {
  const store = localStorage;
  const text = JSON.stringify(makeBackup(store), null, 1);
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = backupFileName();
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  backupMsg.value = { ok: true, text: 'Đã tải bản sao lưu. Mở trang này trên máy kia và bấm "Khôi phục từ file".' };
}

async function pickFile(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  const parsed = parseBackup(await file.text());
  if (!parsed.ok) {
    backupMsg.value = { ok: false, text: parsed.error };
    pendingRestore.value = null;
    return;
  }
  pendingRestore.value = parsed.backup;
  backupMsg.value = null;
}

function confirmRestore() {
  const b = pendingRestore.value;
  if (!b) return;
  applyBackup(localStorage, b);
  pendingRestore.value = null;
  // theme, settings and every page read their data at start: start again
  location.reload();
}

// ---------- clear ----------
const clearStep = ref<0 | 1 | 2>(0);
function clearDevice() {
  clearWordRainData(localStorage);
  clearStep.value = 0;
  reload();
  location.href = '/';
}

const restoreSummary = computed(() => {
  const b = pendingRestore.value;
  if (!b) return '';
  const when = b.exportedAt ? new Date(b.exportedAt).toLocaleString('vi-VN') : 'không rõ ngày';
  return `Bản sao lưu ngày ${when}, ${Object.keys(b.data).length} mục.`;
});

onMounted(async () => {
  refresh();
  await teacher.ensureSession();
  if (isTeacher.value) await loadTeaching();
});
</script>

<template>
  <main class="page">
    <NuxtLink to="/" class="back-link">◄ Danh sách bài học</NuxtLink>
    <h1 class="page-title">Profile</h1>
    <p class="note">Mọi thứ ở đây lưu trên máy này (chưa có tài khoản). Muốn chuyển sang máy khác thì dùng "Tải bản sao lưu".</p>

    <!-- ===== who ===== -->
    <PixelPanel label="PLAYER" class="block">
      <div class="who">
        <div class="big-avatar px-sunken">
          <PixelAvatar :avatar="profile.avatar" :size="96" />
        </div>
        <div class="who-fields">
          <PixelInput v-model="name" :label="session ? 'Tên hiển thị' : 'Tên của em'" :maxlength="NAME_MAX" autocomplete="off" />
          <p v-if="session" class="readonly">Email: <strong>{{ session.email }}</strong> <span class="muted">(chỉ đọc)</span></p>
        </div>
      </div>
      <fieldset class="pick">
        <legend>Nhân vật</legend>
        <button
          v-for="k in AVATAR_KINDS"
          :key="k"
          type="button"
          class="pick-btn px-sunken"
          :aria-pressed="profile.avatar.kind === k"
          :title="AVATAR_NAMES[k]"
          @click="update({ avatar: { ...profile.avatar, kind: k } })"
        >
          <PixelAvatar :avatar="{ kind: k, color: profile.avatar.color }" :size="40" />
          <span class="sr-only">{{ AVATAR_NAMES[k] }}</span>
        </button>
      </fieldset>
      <fieldset class="pick">
        <legend>Màu</legend>
        <button
          v-for="c in AVATAR_COLORS"
          :key="c"
          type="button"
          class="pick-btn px-sunken"
          :aria-pressed="profile.avatar.color === c"
          :title="AVATAR_COLOR_NAMES[c]"
          @click="update({ avatar: { ...profile.avatar, color: c } })"
        >
          <PixelAvatar :avatar="{ kind: profile.avatar.kind, color: c }" :size="40" />
          <span class="sr-only">{{ AVATAR_COLOR_NAMES[c] }}</span>
        </button>
      </fieldset>
    </PixelPanel>

    <!-- ===== teacher ===== -->
    <PixelPanel v-if="isTeacher" label="TEACHER" class="block">
      <h2 class="h2">Lớp đang dạy</h2>
      <p v-if="teacherError" class="alert" role="alert">{{ teacherError }}</p>
      <p v-else-if="!teaching.length" class="muted">Chưa có lớp nào.</p>
      <ul v-else class="rows">
        <li v-for="c in teaching" :key="c.id" class="row px-sunken">
          <span class="row-main">{{ c.name }} <span class="font-arcade code">{{ c.code }}</span></span>
          <span class="muted">{{ c.students }} học sinh · {{ c.assignments }} bài giao</span>
        </li>
      </ul>
      <PixelButton to="/teacher" variant="info">Trang giáo viên ►</PixelButton>
    </PixelPanel>

    <!-- ===== classes ===== -->
    <PixelPanel v-else label="CLASSES" class="block">
      <h2 class="h2">Các lớp của em</h2>
      <ClassManager />
    </PixelPanel>

    <!-- ===== account (round 8) ===== -->
    <PixelPanel label="ACCOUNT" class="block">
      <h2 class="h2">Profile trên tài khoản</h2>
      <p class="muted">Đăng nhập bằng email để mang profile (tên, avatar, các lớp) sang máy khác, và để thầy cô thấy em đã có tài khoản. Chơi game thì không cần đăng nhập.</p>
      <EmailCodeLogin why="Đăng nhập bằng email, không cần mật khẩu: máy sẽ gửi mã vào hộp thư." @done="onSignedIn" />
      <template v-if="signedIn && remoteChecked">
        <div v-if="conflict" class="confirm px-sunken" role="alertdialog" aria-labelledby="acc-q">
          <p id="acc-q">
            <strong>Profile trên tài khoản khác với máy này.</strong>
            Bản trên tài khoản: {{ remote!.profile.name || '(chưa có tên)' }}, {{ remote!.profile.classes.length }} lớp<template v-if="remote!.updatedAt">, lưu lúc {{ new Date(remote!.updatedAt).toLocaleString('vi-VN') }}</template>.
            Bản trên máy: {{ profile.name || '(chưa có tên)' }}, {{ profile.classes.length }} lớp. Giữ bản nào?
          </p>
          <div class="links">
            <PixelButton variant="info" :disabled="accountBusy" @click="pullProfile">Dùng bản trên tài khoản</PixelButton>
            <PixelButton variant="success" :disabled="accountBusy" @click="pushProfile">Giữ bản trên máy (ghi lên tài khoản)</PixelButton>
          </div>
        </div>
        <div v-else class="links">
          <PixelButton variant="success" :disabled="accountBusy" @click="pushProfile">{{ remote ? 'Cập nhật profile lên tài khoản' : 'Lưu profile lên tài khoản' }}</PixelButton>
          <span v-if="remote" class="muted">Tài khoản và máy này đang giống nhau.</span>
        </div>
      </template>
      <p v-if="accountMsg" :class="accountMsg.ok ? 'ok' : 'alert'" role="status">{{ accountMsg.text }}</p>
    </PixelPanel>

    <!-- ===== stats ===== -->
    <PixelPanel label="STATS" class="block">
      <dl class="stats">
        <div><dt>Tổng từ đã gõ đúng</dt><dd class="font-arcade">{{ stats.wordsCleared }}</dd></div>
        <div><dt>Chuỗi ngày hiện tại</dt><dd class="font-arcade">{{ liveStreak(streak) }}</dd></div>
        <div><dt>Chuỗi ngày dài nhất</dt><dd class="font-arcade">{{ streak.best }}</dd></div>
        <div><dt>Lượt Từ rơi đã xong</dt><dd class="font-arcade">{{ stats.roundsCleared }}</dd></div>
        <div><dt>Bài đã xong</dt><dd class="font-arcade">{{ stats.lessonIds.length }}</dd></div>
        <div><dt>Boss đã hạ</dt><dd class="font-arcade">{{ stats.bossesDefeated }}</dd></div>
        <div><dt>Trận thi đấu (thắng)</dt><dd class="font-arcade">{{ stats.battlesPlayed }} ({{ stats.battlesWon }})</dd></div>
        <div><dt>Chuỗi nối từ dài nhất</dt><dd class="font-arcade">{{ stats.chainBest }}</dd></div>
        <div><dt>Thắng PK nối từ</dt><dd class="font-arcade">{{ stats.chainPkWins }}</dd></div>
      </dl>
      <div class="links">
        <PixelButton to="/badges" variant="primary">🏅 Huy hiệu: {{ badges }}/{{ BADGES.length }}</PixelButton>
        <PixelButton variant="info" @click="pickerOpen = true">🎨 Theme: {{ themeDef.name }}</PixelButton>
      </div>
    </PixelPanel>

    <!-- ===== history ===== -->
    <PixelPanel label="HISTORY" class="block">
      <h2 class="h2">Lượt chơi gần đây (trên máy này)</h2>
      <p v-if="!history.length" class="muted">Chưa có lượt nào. Chơi Từ rơi xong một lượt là sẽ hiện ở đây.</p>
      <ul v-else class="rows">
        <li v-for="(h, i) in history" :key="i" class="row px-sunken">
          <span class="row-main">
            <NuxtLink :to="`/play/${h.wordSetId}`">{{ h.title || 'Bài học' }}</NuxtLink>
            <span class="muted"> · {{ STYLE_LABELS[h.style] ?? h.style }} · {{ SPEED_LABELS[h.speed as GameSpeed] ?? h.speed }}</span>
          </span>
          <span class="muted">{{ fmtDate(h.at) }}<template v-if="h.className"> · lớp {{ h.className }}</template></span>
          <span class="score font-arcade">{{ h.points }}</span>
          <span :class="h.completed ? 'ok' : 'muted'">{{ h.completed ? '✓ xong' : `${h.cleared} từ` }}</span>
        </li>
      </ul>
    </PixelPanel>

    <!-- ===== backup ===== -->
    <PixelPanel label="BACKUP" class="block">
      <h2 class="h2">Sao lưu / chuyển máy</h2>
      <p class="muted">
        File gồm: tên, avatar, các lớp, chuỗi ngày, thống kê, huy hiệu, kỷ lục, cài đặt, theme, lịch ôn tập và lịch sử chơi. Không có mật khẩu hay
        thông tin đăng nhập.
      </p>
      <div class="links">
        <PixelButton variant="success" @click="download">⬇ Tải bản sao lưu</PixelButton>
        <label class="file-btn px-btn-like">
          ⬆ Khôi phục từ file
          <input type="file" accept="application/json,.json" class="sr-only" @change="pickFile" />
        </label>
      </div>
      <div v-if="pendingRestore" class="confirm px-sunken" role="alertdialog" aria-labelledby="restore-q">
        <p id="restore-q"><strong>Ghi đè dữ liệu trên máy này?</strong> {{ restoreSummary }} Dữ liệu Word Rain hiện có trên máy sẽ bị thay bằng bản này.</p>
        <div class="links">
          <PixelButton variant="danger" @click="confirmRestore">Khôi phục</PixelButton>
          <PixelButton @click="pendingRestore = null">Huỷ</PixelButton>
        </div>
      </div>
      <p v-if="backupMsg" :class="backupMsg.ok ? 'ok' : 'alert'" role="status">{{ backupMsg.text }}</p>
    </PixelPanel>

    <!-- ===== clear ===== -->
    <PixelPanel label="DANGER" class="block">
      <h2 class="h2">Xoá dữ liệu trên máy này</h2>
      <p class="muted">Xoá tên, lớp, huy hiệu, chuỗi ngày, kỷ lục, cài đặt… của Word Rain trên máy này. Bài học trên mạng và kết quả đã gửi cho giáo viên không bị xoá.</p>
      <PixelButton v-if="clearStep === 0" variant="danger" @click="clearStep = 1">Xoá dữ liệu trên máy này…</PixelButton>
      <div v-else class="confirm px-sunken" role="alertdialog" aria-labelledby="clear-q">
        <p id="clear-q">
          <strong>{{ clearStep === 1 ? 'Chắc chắn chưa?' : 'Lần cuối: xoá hẳn, không lấy lại được (trừ khi có bản sao lưu).' }}</strong>
        </p>
        <div class="links">
          <PixelButton v-if="clearStep === 1" variant="danger" @click="clearStep = 2">Có, tiếp tục</PixelButton>
          <PixelButton v-else variant="danger" @click="clearDevice">Xoá hẳn</PixelButton>
          <PixelButton @click="clearStep = 0">Thôi, không xoá</PixelButton>
        </div>
      </div>
    </PixelPanel>
  </main>
</template>

<style scoped>
.note {
  margin-bottom: var(--sp-6);
  color: var(--color-text-muted);
}
.block {
  display: flex;
  flex-direction: column;
  gap: var(--sp-4);
  margin-bottom: var(--sp-8);
}
.h2 {
  font-size: var(--fs-lg);
}
.muted {
  color: var(--color-text-muted);
}
.who {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-4);
}
.big-avatar {
  display: grid;
  place-items: center;
  width: 112px;
  height: 112px;
  background: var(--color-surface-sunken);
  border: var(--border) solid var(--color-border-dim);
}
.who-fields {
  flex: 1 1 220px;
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
}
.readonly strong {
  color: var(--color-highlight);
  font-weight: 400;
  overflow-wrap: anywhere;
}
.pick {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-2);
  margin: 0;
  padding: 0;
  border: 0;
}
.pick legend {
  margin-bottom: var(--sp-2);
  font-size: var(--fs-md);
}
.pick-btn {
  display: grid;
  place-items: center;
  width: 56px;
  height: 56px;
  padding: 0;
  background: var(--color-surface-sunken);
  border: var(--border) solid var(--color-border-dim);
  cursor: pointer;
}
.pick-btn[aria-pressed='true'] {
  border-color: var(--color-accent);
  box-shadow: 0 0 0 2px var(--color-focus);
}
.rows {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
}
.row {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--sp-1) var(--sp-3);
  padding: var(--sp-2) var(--sp-3);
  background: var(--color-surface-sunken);
  border: 2px solid var(--color-border-dim);
}
.row-main {
  flex: 1 1 200px;
  min-width: 0;
}
.code {
  color: var(--color-text-muted);
  font-size: var(--fs-arcade-xs);
}
.score {
  color: var(--color-highlight);
  font-size: var(--fs-arcade-sm);
}
.ok {
  color: var(--color-success);
}
.stats {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
  gap: var(--sp-3);
  margin: 0;
}
.stats div {
  padding: var(--sp-2) var(--sp-3);
  background: var(--color-surface-sunken);
  border: 2px solid var(--color-border-dim);
}
.stats dt {
  color: var(--color-text-muted);
  font-size: var(--fs-sm);
}
.stats dd {
  margin: 0;
  color: var(--color-highlight);
  font-size: var(--fs-arcade-md);
}
.links {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-3);
}
/* a file picker that looks like the other pixel buttons */
.file-btn {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  padding: var(--sp-1) var(--sp-4);
  background: var(--color-fill-info);
  color: var(--color-text-on-accent);
  border: var(--border) solid var(--color-shadow);
  box-shadow: var(--shadow);
  cursor: pointer;
}
.file-btn:focus-within {
  outline: 3px solid var(--color-focus);
  outline-offset: 2px;
}
.confirm {
  display: flex;
  flex-direction: column;
  gap: var(--sp-3);
  padding: var(--sp-3);
  background: var(--color-surface-sunken);
  border: 2px solid var(--color-danger);
}
</style>
