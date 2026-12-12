<script setup lang="ts">
/**
 * One class on the teacher page: its code, the lessons given to it (with who
 * has done each) and the leaderboard switch. Results are read by the parent
 * once and passed in.
 */
import { computed, ref } from 'vue';
import type { Classroom } from '../composables/useClassrooms';
import type { Assignment } from '../composables/useAssignments';
import type { GameResultRow } from '../composables/useGameResults';
import { assignmentStatus, dueLabel, leaderboardOf, parseBoard } from '../utils/classroom';

const props = defineProps<{
  classroom: Classroom;
  assignments: Assignment[];
  results: GameResultRow[];
  lessons: Array<{ id: string; title: string; folderId?: string | null }>;
  /** to group the lesson picker by folder */
  folders?: Array<{ id: string; title: string; order?: number | null }>;
  /** students of this class who signed in and saved their profile (round 8) */
  members?: Array<{ id: string; name: string }>;
  /** the class belongs to another teacher (admins see every class) */
  othersClass: boolean;
  /** this account may delete the assignment (its own, or any for an admin) */
  canManage: (a: Assignment) => boolean;
}>();

const emit = defineEmits<{
  delete: [];
  assigned: [Assignment];
  unassigned: [id: string];
  updated: [patch: Partial<Classroom>];
}>();

const { createAssignment, deleteAssignment } = useAssignments();
const { updateLeaderboard } = useClassrooms();

const formOpen = ref(false);
const lessonId = ref('');
const dueDate = ref('');
const note = ref('');
const busy = ref(false);
const error = ref('');
const openId = ref<string | null>(null);

const board = computed(() => parseBoard(props.classroom.leaderboard));
const freshBoard = computed(() => leaderboardOf(props.results, props.classroom.id));
const boardTime = computed(() =>
  props.classroom.leaderboardAt ? new Date(props.classroom.leaderboardAt).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : null,
);
const statusOf = (a: Assignment) => assignmentStatus(a, props.results);

async function assign() {
  const lesson = props.lessons.find((l) => l.id === lessonId.value);
  if (!lesson || busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    const a = await createAssignment({ classId: props.classroom.id, wordSetId: lesson.id, title: lesson.title, dueDate: dueDate.value || null, note: note.value });
    emit('assigned', a);
    lessonId.value = '';
    dueDate.value = '';
    note.value = '';
    formOpen.value = false;
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}

async function unassign(a: Assignment) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    await deleteAssignment(a.id);
    emit('unassigned', a.id);
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}

/** Switch the leaderboard; turning it on publishes this week's top 10 right away. */
async function toggleBoard() {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  const show = !props.classroom.showLeaderboard;
  try {
    const b = show ? freshBoard.value : undefined;
    await updateLeaderboard(props.classroom.id, { show, board: b });
    emit('updated', { showLeaderboard: show, ...(b ? { leaderboard: b, leaderboardAt: new Date().toISOString() } : {}) });
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}

async function refreshBoard() {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    await updateLeaderboard(props.classroom.id, { board: freshBoard.value });
    emit('updated', { leaderboard: freshBoard.value, leaderboardAt: new Date().toISOString() });
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <PixelPanel class="class">
    <div class="head">
      <div class="class-info">
        <h3 class="class-name">{{ classroom.name }}</h3>
        <p class="meta">
          <template v-if="classroom.createdAt">Tạo ngày {{ new Date(classroom.createdAt).toLocaleDateString('vi-VN') }}</template>
          <template v-if="othersClass"> · lớp của giáo viên khác</template>
        </p>
        <p v-if="members?.length" class="meta">
          Có tài khoản ({{ members.length }}): {{ members.map((m) => m.name).join(', ') }}
        </p>
      </div>
      <p class="code">
        <span class="code-label">Mã lớp</span>
        <span class="code-value font-arcade px-sunken">{{ classroom.code }}</span>
      </p>
      <PixelButton size="sm" variant="info" :to="`/battle/host?class=${classroom.id}`">⚔ Thi đấu</PixelButton>
      <PixelButton variant="danger" size="sm" :aria-label="`Xoá lớp ${classroom.name}`" @click="emit('delete')">Xoá lớp</PixelButton>
    </div>

    <!-- ===== assignments ===== -->
    <section class="block" :aria-label="`Bài giao cho lớp ${classroom.name}`">
      <div class="block-head">
        <h4 class="block-title font-arcade">HOMEWORK</h4>
        <PixelButton size="sm" variant="success" :aria-expanded="formOpen" @click="formOpen = !formOpen">+ Giao bài</PixelButton>
      </div>

      <form v-if="formOpen" class="assign-form px-sunken" @submit.prevent="assign">
        <label class="field">
          <span>Bài học</span>
          <select v-model="lessonId" class="px-select px-sunken" required>
            <option value="" disabled>Chọn bài…</option>
            <LessonOptions :lessons="lessons" :folders="folders" />
          </select>
        </label>
        <label class="field">
          <span>Hạn (không bắt buộc)</span>
          <input v-model="dueDate" type="date" class="px-select px-sunken" />
        </label>
        <label class="field grow">
          <span>Ghi chú (không bắt buộc)</span>
          <input v-model="note" type="text" maxlength="120" class="px-select px-sunken" placeholder="Ví dụ: chơi chế độ 3 mạng" />
        </label>
        <PixelButton type="submit" variant="primary" :disabled="busy || !lessonId">Giao</PixelButton>
      </form>

      <p v-if="!assignments.length" class="muted">Chưa giao bài nào. Học sinh có mã lớp sẽ thấy bài được giao ở trang chủ.</p>
      <ul v-else class="assignments">
        <li v-for="a in assignments" :key="a.id" class="assignment px-sunken">
          <div class="a-main">
            <button type="button" class="a-toggle" :aria-expanded="openId === a.id" @click="openId = openId === a.id ? null : a.id">
              <span aria-hidden="true">{{ openId === a.id ? '▼' : '►' }}</span>
              <strong>{{ a.title }}</strong>
            </button>
            <span v-if="dueLabel(a.dueDate)" class="due" :class="{ late: dueLabel(a.dueDate)!.late }">{{ dueLabel(a.dueDate)!.text }}</span>
            <span class="done-count"><span class="font-arcade">{{ statusOf(a).done.length }}</span> đã xong</span>
            <PixelButton v-if="canManage(a)" size="sm" :disabled="busy" :aria-label="`Bỏ giao bài ${a.title}`" @click="unassign(a)">Bỏ giao</PixelButton>
          </div>
          <p v-if="a.note" class="note">{{ a.note }}</p>
          <div v-if="openId === a.id" class="who">
            <p><span class="tag ok">Đã xong</span> {{ statusOf(a).done.join(', ') || '—' }}</p>
            <p><span class="tag mid">Đang làm</span> {{ statusOf(a).started.join(', ') || '—' }}</p>
            <p><span class="tag no">Chưa làm</span> {{ statusOf(a).notYet.join(', ') || '—' }}</p>
            <p class="muted">"Chưa làm": các em đã từng chơi trong lớp này nhưng chưa chơi bài này từ lúc giao. Em nào chưa chơi lần nào thì không có trong danh sách.</p>
          </div>
        </li>
      </ul>
    </section>

    <!-- ===== leaderboard ===== -->
    <section class="block" :aria-label="`Bảng xếp hạng lớp ${classroom.name}`">
      <div class="block-head">
        <h4 class="block-title font-arcade">TOP 10</h4>
        <button type="button" class="switch px-sunken" role="switch" :aria-checked="!!classroom.showLeaderboard" :disabled="busy" @click="toggleBoard">
          <span class="knob" aria-hidden="true" />
          <span>{{ classroom.showLeaderboard ? 'Học sinh đang thấy' : 'Đang ẩn với học sinh' }}</span>
        </button>
      </div>
      <p class="muted">
        Tổng điểm 7 ngày gần nhất. Học sinh chỉ thấy top 10 của lớp mình, cập nhật mỗi khi thầy cô mở trang này hoặc bấm "Cập nhật".
      </p>
      <template v-if="classroom.showLeaderboard">
        <ol v-if="board.length" class="board">
          <li v-for="(r, i) in board" :key="r.name"><span class="rank font-arcade">{{ i + 1 }}</span> {{ r.name }} <span class="pts font-arcade">{{ r.points }}</span></li>
        </ol>
        <p v-else class="muted">Tuần này chưa có điểm.</p>
        <p class="muted">
          <template v-if="boardTime">Cập nhật lúc {{ boardTime }}.</template>
          <button type="button" class="link" :disabled="busy" @click="refreshBoard">Cập nhật</button>
        </p>
      </template>
    </section>

    <p v-if="error" class="alert" role="alert">{{ error }}</p>
  </PixelPanel>
</template>

<style scoped>
.class {
  display: flex;
  flex-direction: column;
  gap: var(--sp-4);
}
.head {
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
.meta,
.muted {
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
.block {
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
  padding-top: var(--sp-3);
  border-top: 2px dashed var(--color-border-dim);
}
.block-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-2);
}
.block-title {
  color: var(--color-info);
  font-size: var(--fs-arcade-sm);
}
.assign-form {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--sp-3);
  padding: var(--sp-3);
  background: var(--color-surface-sunken);
}
.field {
  display: flex;
  flex-direction: column;
  gap: var(--sp-1);
  font-size: var(--fs-sm);
}
.field.grow {
  flex: 1 1 200px;
}
.px-select {
  min-height: 44px;
  padding: 0 var(--sp-2);
  background: var(--color-surface-sunken);
  color: var(--color-text);
  border: var(--border) solid var(--color-border-dim);
  font: inherit;
  font-size: var(--fs-md);
}
.assignments {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
}
.assignment {
  padding: var(--sp-2) var(--sp-3);
  background: var(--color-surface-sunken);
  border: 2px solid var(--color-border-dim);
}
.a-main {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-2) var(--sp-4);
}
.a-toggle {
  flex: 1 1 200px;
  display: flex;
  gap: var(--sp-2);
  padding: 0;
  background: none;
  border: 0;
  color: var(--color-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.due {
  color: var(--color-success);
  font-size: var(--fs-sm);
}
.due.late {
  color: var(--color-danger);
}
.done-count {
  font-size: var(--fs-sm);
  color: var(--color-text-muted);
}
.done-count .font-arcade {
  color: var(--color-highlight);
  font-size: var(--fs-arcade-sm);
}
.note {
  margin-top: var(--sp-1);
  color: var(--color-text-muted);
  font-size: var(--fs-sm);
}
.who {
  display: flex;
  flex-direction: column;
  gap: var(--sp-1);
  margin-top: var(--sp-2);
  font-size: var(--fs-sm);
}
.tag {
  display: inline-block;
  min-width: 84px;
  margin-right: var(--sp-2);
  padding: 0 var(--sp-1);
  color: var(--color-text-on-light);
  text-align: center;
}
.tag.ok {
  background: var(--color-fill-success);
}
.tag.mid {
  background: var(--color-accent);
}
.tag.no {
  background: var(--color-fill-info);
}
.switch {
  display: inline-flex;
  align-items: center;
  gap: var(--sp-2);
  min-height: 40px;
  padding: 0 var(--sp-2);
  background: var(--color-surface-sunken);
  color: var(--color-text);
  border: 2px solid var(--color-border-dim);
  font: inherit;
  font-size: var(--fs-sm);
  cursor: pointer;
}
.knob {
  position: relative;
  width: 36px;
  height: 20px;
  background: var(--color-border-dim);
  border: 2px solid var(--color-shadow);
}
.knob::after {
  content: '';
  position: absolute;
  top: 2px;
  left: 2px;
  width: 12px;
  height: 12px;
  background: var(--color-text-muted);
}
.switch[aria-checked='true'] .knob {
  background: var(--color-fill-success);
}
.switch[aria-checked='true'] .knob::after {
  left: 18px;
  background: var(--color-surface);
}
.board {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: var(--sp-1) var(--sp-4);
}
.board li {
  display: flex;
  align-items: baseline;
  gap: var(--sp-2);
}
.rank {
  min-width: 2ch;
  color: var(--color-text-muted);
  font-size: var(--fs-arcade-xs);
}
.pts {
  margin-left: auto;
  color: var(--color-highlight);
  font-size: var(--fs-arcade-xs);
}
.link {
  margin-left: var(--sp-2);
  padding: 0;
  background: none;
  border: 0;
  color: var(--color-info);
  font: inherit;
  text-decoration: underline;
  text-underline-offset: 4px;
  cursor: pointer;
}
</style>
