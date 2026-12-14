<script setup lang="ts">
/**
 * Teacher area: sign in (accounts are made by an admin, so the first sign-in
 * asks for a new password), then manage classes. Each class has a join code
 * students type at PRESS START; their rounds then show up in Tiến độ.
 */
import { computed, onMounted, ref, watch } from 'vue';
import type { Classroom } from '../../composables/useClassrooms';
import { sortAssignments, type Assignment } from '../../composables/useAssignments';
import type { GameResultRow } from '../../composables/useGameResults';
import type { Folder } from '../../composables/useFolders';
import { isApproved, isDeleted, lessonStatus } from '../../utils/lessonDiff';
import type { ClassMemberRow } from '../../composables/useAccountProfile';
import { leaderboardOf, parseBoard, sameBoard } from '../../utils/classroom';

const teacher = useTeacher();
const { session, isTeacher, isAdmin, sessionExpired } = teacher;
const { listClassrooms, createClassroom, deleteClassroom, updateLeaderboard } = useClassrooms();
const { listAssignments } = useAssignments();
const { listResults } = useGameResults();
const { listWordSets } = useWordSets();
const assignments = ref<Assignment[]>([]);
const results = ref<GameResultRow[]>([]);
const lessons = ref<Array<{ id: string; title: string; folderId?: string | null; createdAt?: string | null }>>([]);
const { listFolders } = useFolders();
const folders = ref<Folder[]>([]);
// round 9: which folders this account sees, and which classes it may give them to
const lessonViewer = useLessonViewer();
const { viewer } = lessonViewer;
/** classes this account may put on a folder: a teacher's own, every class for an admin */
const editableClasses = computed(() => (isAdmin.value ? classes.value : classes.value.filter((c) => c.owner === session.value?.sub)));
const editableClassIds = computed(() => editableClasses.value.map((c) => c.id));
const classNames = computed(() => new Map(classes.value.map((c) => [c.id, c.name])));
function patchFolderClasses(folderId: string, classIds: string[]) {
  folders.value = folders.value.map((f) => (f.id === folderId ? { ...f, classIds } : f));
}
const extrasError = ref('');
/** lessons waiting for review (badge on "Duyệt bài") */
const pendingCount = ref(0);
/** (audit D2) deleted lessons, newest first: each comes back from its history page */
const deletedLessons = ref<Array<{ id: string; title: string }>>([]);
/** students with an account, per class (ClassMember rows the teacher may read) */
const members = ref<ClassMemberRow[]>([]);
const membersOf = (classId: string) => members.value.filter((m) => m.classId === classId);

const ready = ref(false);
const email = ref('');
const password = ref('');
const newPassword = ref('');
const step = ref<'login' | 'new-password'>('login');
const busy = ref(false);
const authError = ref('');

const classes = ref<Classroom[]>([]);
const classesLoading = ref(false);
const classError = ref('');
const newClassName = ref('');
const pendingDelete = ref<Classroom | null>(null);

const roleLabel = computed(() => (isAdmin.value ? 'Quản trị viên' : 'Giáo viên'));
/** Before sign-in the page is for both roles; after, it names the one signed in. */
const pageTitle = computed(() => (isTeacher.value ? roleLabel.value : 'Đăng nhập cho quản trị viên và giáo viên'));

function authMessage(e: unknown): string {
  const name = (e as { name?: string })?.name ?? '';
  if (name === 'NotAuthorizedException') return 'Sai email hoặc mật khẩu.';
  if (name === 'UserNotFoundException') return 'Không có tài khoản với email này.';
  if (name === 'InvalidPasswordException')
    return 'Mật khẩu mới chưa đủ mạnh: ít nhất 8 ký tự, có chữ hoa, chữ thường, số và ký tự đặc biệt.';
  if (name === 'LimitExceededException' || name === 'TooManyRequestsException') return 'Thử quá nhiều lần, đợi một lúc rồi thử lại.';
  return (e as Error)?.message ?? 'Không đăng nhập được.';
}

async function submitLogin() {
  if (busy.value) return;
  busy.value = true;
  authError.value = '';
  try {
    const next = await teacher.login(email.value, password.value);
    if (next === 'new-password') step.value = 'new-password';
    else if (next === 'unsupported') authError.value = 'Tài khoản cần thêm một bước đăng nhập chưa hỗ trợ. Liên hệ quản trị viên.';
    else await afterLogin();
  } catch (e) {
    authError.value = authMessage(e);
  } finally {
    busy.value = false;
    password.value = '';
  }
}

async function submitNewPassword() {
  if (busy.value) return;
  busy.value = true;
  authError.value = '';
  try {
    const next = await teacher.completeNewPassword(newPassword.value);
    if (next === 'done') {
      step.value = 'login';
      await afterLogin();
    } else authError.value = 'Tài khoản cần thêm một bước đăng nhập chưa hỗ trợ. Liên hệ quản trị viên.';
  } catch (e) {
    authError.value = authMessage(e);
  } finally {
    busy.value = false;
    newPassword.value = '';
  }
}

async function afterLogin() {
  if (isTeacher.value) await loadClasses();
}

async function logout() {
  await teacher.logout();
  classes.value = [];
}

async function loadClasses() {
  classesLoading.value = true;
  classError.value = '';
  try {
    classes.value = await listClassrooms();
    void fillOwnerEmails();
  } catch (e) {
    classError.value = (e as Error).message;
  } finally {
    classesLoading.value = false;
  }
  await loadExtras();
}

/** Assignments, results (for who-did-what and the leaderboard) and the lesson list. */
async function loadExtras() {
  extrasError.value = '';
  try {
    const [a, r, all, f] = await Promise.all([listAssignments(), listResults(), listWordSets({ status: 'all' }), listFolders().catch(() => [] as Folder[])]);
    assignments.value = a;
    results.value = r;
    // only approved lessons can be given or filed; the rest wait on /teacher/duyet
    lessons.value = all.filter(isApproved).map((x) => ({ id: x.id, title: x.title, folderId: x.folderId, createdAt: x.createdAt }));
    pendingCount.value = all.filter((x) => lessonStatus(x) === 'pending').length;
    deletedLessons.value = all
      .filter(isDeleted)
      .sort((x, y) => (y.updatedAt ?? '').localeCompare(x.updatedAt ?? ''))
      .map((x) => ({ id: x.id, title: x.title }));
    // who has an account: a nice-to-have, never blocks the page
    void useAccountProfile()
      .listMembers()
      .then((m) => (members.value = m), () => {});
    folders.value = f;
  } catch (e) {
    extrasError.value = (e as Error).message;
    return;
  }
  void refreshBoards();
}

/** round 9: classes made before ownerEmail was stored get it now (so an admin can tell whose they are) */
async function fillOwnerEmails() {
  const me = session.value;
  if (!me?.email) return;
  for (const c of classes.value) {
    if (c.owner !== me.sub || c.ownerEmail) continue;
    try {
      await useClassrooms().setOwnerEmail(c.id, me.email);
      patchClass(c.id, { ownerEmail: me.email });
    } catch {
      // next visit tries again
    }
  }
}

/** Publish a new top 10 for classes showing one, when it changed (one write per class at most). */
async function refreshBoards() {
  for (const c of classes.value) {
    if (!c.showLeaderboard || !canEdit(c)) continue;
    const fresh = leaderboardOf(results.value, c.id);
    if (sameBoard(fresh, parseBoard(c.leaderboard))) continue;
    try {
      await updateLeaderboard(c.id, { board: fresh });
      patchClass(c.id, { leaderboard: fresh, leaderboardAt: new Date().toISOString() });
    } catch {
      // the next visit tries again
    }
  }
}

/** A teacher edits their own classes; an admin every class. */
const canEdit = (c: Classroom) => isAdmin.value || c.owner === session.value?.sub;
// (audit 1.4) an admin sees every class: a filter by the teacher's email
const ownerFilter = ref('');
const ownerEmails = computed(() => [...new Set(classes.value.map((c) => c.ownerEmail || '(chưa rõ email)'))].sort());
const shownClasses = computed(() => (isAdmin.value && ownerFilter.value ? classes.value.filter((c) => (c.ownerEmail || '(chưa rõ email)') === ownerFilter.value) : classes.value));
const canManage = (a: Assignment) => isAdmin.value || a.owner === session.value?.sub;
const assignmentsOf = (classId: string) => assignments.value.filter((a) => a.classId === classId);
const resultsOf = (classId: string) => results.value.filter((r) => r.classId === classId);

function patchClass(id: string, patch: Partial<Classroom>) {
  classes.value = classes.value.map((c) => (c.id === id ? { ...c, ...patch } : c));
}

async function addClass() {
  const name = newClassName.value.trim();
  if (!name || busy.value) return;
  busy.value = true;
  classError.value = '';
  try {
    classes.value = [await createClassroom(name), ...classes.value];
    newClassName.value = '';
  } catch (e) {
    classError.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}

async function confirmDelete() {
  const c = pendingDelete.value;
  pendingDelete.value = null;
  if (!c) return;
  classError.value = '';
  try {
    await deleteClassroom(c.id);
    classes.value = classes.value.filter((x) => x.id !== c.id);
  } catch (e) {
    classError.value = (e as Error).message;
  }
}

// every page shares this account's classes (useLessonViewer), kept in step with this list
watch(classes, (list) => lessonViewer.setTeacherClasses(list));

onMounted(async () => {
  await teacher.ensureSession();
  ready.value = true;
  await afterLogin();
});
</script>

<template>
  <main class="page">
    <NuxtLink to="/" class="back-link">◄ Danh sách bài học</NuxtLink>
    <h1 class="page-title">{{ ready ? pageTitle : 'Đăng nhập' }}</h1>

    <p v-if="!ready" class="status" role="status">Đang tải<span class="blink">_</span></p>

    <!-- ===== sign in ===== -->
    <PixelPanel v-else-if="!session" class="auth">
      <form v-if="step === 'login'" class="form" @submit.prevent="submitLogin">
        <p v-if="sessionExpired" class="alert" role="status">Phiên đăng nhập đã hết hạn, đăng nhập lại nhé.</p>
        <PixelInput v-model="email" label="Email" type="email" autocomplete="username" required />
        <PixelInput v-model="password" label="Mật khẩu" type="password" autocomplete="current-password" required />
        <PixelButton type="submit" variant="primary" :disabled="busy">{{ busy ? 'Đang đăng nhập…' : 'Đăng nhập' }}</PixelButton>
        <p class="note">Tài khoản do quản trị viên tạo. Học sinh không cần đăng nhập.</p>
      </form>
      <form v-else class="form" @submit.prevent="submitNewPassword">
        <p>Lần đầu đăng nhập: đặt mật khẩu mới thay cho mật khẩu tạm.</p>
        <PixelInput
          v-model="newPassword"
          label="Mật khẩu mới"
          type="password"
          autocomplete="new-password"
          hint="Ít nhất 8 ký tự, có chữ hoa, chữ thường, số và ký tự đặc biệt."
          required
        />
        <PixelButton type="submit" variant="primary" :disabled="busy">Lưu mật khẩu</PixelButton>
      </form>
      <p v-if="authError" class="alert" role="alert">{{ authError }}</p>
    </PixelPanel>

    <!-- ===== signed in, but not a teacher ===== -->
    <PixelPanel v-else-if="!isTeacher" class="auth">
      <p>Đã đăng nhập bằng {{ session.email }}, nhưng tài khoản này chưa được thêm vào nhóm giáo viên. Nhờ quản trị viên thêm vào nhóm <strong>teachers</strong>.</p>
      <PixelButton @click="logout">Đăng xuất</PixelButton>
    </PixelPanel>

    <!-- ===== teacher ===== -->
    <template v-else>
      <PixelPanel class="who">
        <p>
          <span class="role" :class="{ admin: isAdmin }">{{ roleLabel }}</span>
          {{ session.email }}
        </p>
        <div class="who-actions">
          <PixelButton to="/teacher/duyet" variant="success">
            Duyệt bài<span v-if="pendingCount" class="pending-badge font-arcade">{{ pendingCount }}</span>
          </PixelButton>
          <PixelButton to="/teacher/progress" variant="info">Xem tiến độ học sinh</PixelButton>
          <PixelButton to="/battle/host" variant="danger">⚔ Thi đấu cả lớp</PixelButton>
          <PixelButton @click="logout">Đăng xuất</PixelButton>
        </div>
        <details v-if="deletedLessons.length" class="deleted-lessons">
          <summary>🗑 Bài đã xoá ({{ deletedLessons.length }}): mở lịch sử để khôi phục</summary>
          <ul>
            <li v-for="l in deletedLessons" :key="l.id">
              <NuxtLink :to="`/lich-su/${l.id}`">{{ l.title }}</NuxtLink>
            </li>
          </ul>
        </details>
      </PixelPanel>

      <h2 class="section-title font-arcade">CLASSES</h2>
      <p class="note">
        Học sinh nhập <strong>mã lớp</strong> và tên ở màn PRESS START; kết quả các lượt chơi sẽ hiện ở trang tiến độ.
        <template v-if="isAdmin"> Quản trị viên thấy lớp của mọi giáo viên.</template>
      </p>
      <label v-if="isAdmin && ownerEmails.length > 1" class="owner-filter">
        Lớp của giáo viên
        <select v-model="ownerFilter" class="px-select px-sunken">
          <option value="">(tất cả)</option>
          <option v-for="e in ownerEmails" :key="e" :value="e">{{ e }}</option>
        </select>
      </label>

      <form class="new-class" @submit.prevent="addClass">
        <PixelInput v-model="newClassName" label="Tên lớp mới" placeholder="Ví dụ: 7A – sáng thứ Hai" maxlength="60" />
        <PixelButton type="submit" variant="success" :disabled="busy || !newClassName.trim()">+ Tạo lớp</PixelButton>
      </form>
      <p v-if="classError" class="alert" role="alert">{{ classError }}</p>

      <p v-if="classesLoading" class="status" role="status">Đang tải lớp<span class="blink">_</span></p>
      <PixelPanel v-else-if="classes.length === 0" tone="sunken">
        <p>Chưa có lớp nào. Tạo một lớp để lấy mã cho học sinh.</p>
      </PixelPanel>
      <p v-if="extrasError" class="alert" role="alert">{{ extrasError }}</p>
      <ul v-if="!classesLoading && classes.length" class="classes">
        <li v-for="c in shownClasses" :key="c.id">
          <TeacherClassCard
            :classroom="c"
            :assignments="assignmentsOf(c.id)"
            :results="resultsOf(c.id)"
            :lessons="lessons"
            :folders="folders"
            :viewer="viewer"
            :editable-class-ids="editableClassIds"
            :members="membersOf(c.id)"
            :others-class="isAdmin && c.owner !== session.sub"
            :can-manage="canManage"
            @delete="pendingDelete = c"
            @assigned="(a) => (assignments = sortAssignments([a, ...assignments]))"
            @unassigned="(id) => (assignments = assignments.filter((x) => x.id !== id))"
            @updated="(patch) => patchClass(c.id, patch)"
            @folder-classes="patchFolderClasses"
          />
        </li>
      </ul>

      <ConfirmDeleteDialog
        :title="pendingDelete?.name ?? null"
        noun="lớp"
        detail="sẽ bị xoá; học sinh không vào được bằng mã này nữa. Kết quả đã lưu của lớp vẫn còn ở trang tiến độ."
        @confirm="confirmDelete"
        @cancel="pendingDelete = null"
      />

      <h2 class="section-title font-arcade">FOLDERS</h2>
      <TeacherFolders
        :folders="folders"
        :lessons="lessons"
        :viewer="viewer"
        :classes="editableClasses"
        :class-names="classNames"
        :me="session.sub"
        @update:folders="(f) => (folders = f)"
        @update:lessons="(l) => (lessons = l)"
      />
    </template>
  </main>
</template>

<style scoped>
.owner-filter {
  display: inline-flex;
  align-items: center;
  gap: var(--sp-2);
  margin-bottom: var(--sp-3);
}
.pending-badge {
  margin-left: var(--sp-1);
  padding: 2px var(--sp-1);
  background: var(--color-bar-danger);
  color: var(--color-text-on-accent);
  font-size: var(--fs-arcade-xs);
}
.auth,
.form {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: var(--sp-4);
}
.auth {
  max-width: 480px;
}
.note {
  font-size: var(--fs-sm);
  color: var(--color-text-muted);
}
.who {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-4);
}
.deleted-lessons {
  margin-top: var(--sp-3);
  color: var(--color-text-muted);
}
.deleted-lessons a {
  color: var(--color-info);
}
.who-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-3);
}
.role {
  margin-right: var(--sp-2);
  padding: 0 var(--sp-2);
  background: var(--color-fill-success);
  color: var(--color-text-on-light);
  font-size: var(--fs-md);
}
/* admin badge in yellow, teacher in green */
.role.admin {
  background: var(--color-accent);
}
.section-title {
  margin: var(--sp-8) 0 var(--sp-2);
  font-size: var(--fs-arcade-md);
  color: var(--color-highlight);
}
.new-class {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--sp-3);
  margin: var(--sp-4) 0;
}
.new-class > :first-child {
  flex: 1 1 240px;
}
.alert {
  margin-bottom: var(--sp-4);
}
.classes {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--sp-4);
}
.class {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-4);
}
.class-info {
  flex: 1 1 200px;
  min-width: 0;
}
.class-name {
  font-size: var(--fs-lg);
  overflow-wrap: anywhere;
}
.meta {
  color: var(--color-text-muted);
  font-size: var(--fs-sm);
}
.code {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--sp-1);
}
.code-label {
  font-size: var(--fs-sm);
  color: var(--color-text-muted);
}
.code-value {
  padding: var(--sp-2) var(--sp-3);
  background: var(--color-surface-sunken);
  border: 2px solid var(--color-border-dim);
  color: var(--color-highlight);
  font-size: var(--fs-arcade-md);
  letter-spacing: 4px;
}
</style>
