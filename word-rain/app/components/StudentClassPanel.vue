<script setup lang="ts">
/**
 * Home page, student with a class code: lessons the teacher gave the class
 * (due date, and whether this browser cleared each since) and, when the
 * teacher turned it on, the class's top 10.
 */
import { computed, onMounted, ref } from 'vue';
import type { Classroom } from '../composables/useClassrooms';
import type { Assignment } from '../composables/useAssignments';
import { loadProfile } from '../composables/useGameResults';
import { dueLabel, loadCleared, parseBoard } from '../utils/classroom';
import { studentKey } from '../utils/progress';
import { browserStore } from '../utils/localStore';

const { getClassroom } = useClassrooms();
const { listAssignments } = useAssignments();
const { isTeacher } = useTeacher();

const profile = loadProfile();
const classroom = ref<Classroom | null>(null);
const assignments = ref<Assignment[]>([]);
const loaded = ref(false);
const cleared = loadCleared(browserStore());

const board = computed(() => (classroom.value?.showLeaderboard ? parseBoard(classroom.value.leaderboard) : []));
const me = studentKey(profile.name || ' ');
/** cleared in Word Rain on this browser since the lesson was given */
const isDone = (a: Assignment) => !!cleared[a.wordSetId] && cleared[a.wordSetId]! >= (a.createdAt ?? '');
const todo = computed(() => assignments.value.filter((a) => !isDone(a)).length);

onMounted(async () => {
  if (!profile.classId || isTeacher.value) return;
  try {
    const [c, a] = await Promise.all([getClassroom(profile.classId), listAssignments(profile.classId)]);
    classroom.value = c;
    assignments.value = a;
  } catch {
    // offline or the class was deleted: the panel just stays hidden
  } finally {
    loaded.value = true;
  }
});
</script>

<template>
  <PixelPanel v-if="loaded && classroom && (assignments.length || board.length)" tone="accent" class="panel"  label="MY CLASS">
    <p class="class-name">Lớp <strong>{{ classroom.name }}</strong></p>
    <section v-if="assignments.length" aria-labelledby="hw-title">
      <h2 id="hw-title" class="title">
        Bài được giao
        <span v-if="todo" class="todo font-arcade">{{ todo }}</span>
      </h2>
      <ul class="list">
        <li v-for="a in assignments" :key="a.id" class="item px-surface" :class="{ done: isDone(a) }">
          <span class="check font-arcade" aria-hidden="true">{{ isDone(a) ? '✓' : '!' }}</span>
          <span class="what">
            <strong>{{ a.title }}</strong>
            <span v-if="a.note" class="note">{{ a.note }}</span>
          </span>
          <span v-if="dueLabel(a.dueDate)" class="due" :class="{ late: !isDone(a) && dueLabel(a.dueDate)!.late }">{{ dueLabel(a.dueDate)!.text }}</span>
          <span class="sr-only">{{ isDone(a) ? 'đã xong' : 'chưa xong' }}</span>
          <PixelButton size="sm" :variant="isDone(a) ? 'secondary' : 'primary'" :to="`/play/${a.wordSetId}`">{{ isDone(a) ? 'Chơi lại' : '▶ Làm bài' }}</PixelButton>
        </li>
      </ul>
      <p class="hint">Xong một bài = hạ hết từ trong Word Rain. Nhớ nhập đúng tên và mã lớp để thầy cô thấy kết quả.</p>
    </section>

    <section v-if="board.length" aria-labelledby="top-title">
      <h2 id="top-title" class="title">Top 10 tuần này</h2>
      <ol class="board">
        <li v-for="(r, i) in board" :key="r.name" class="px-surface" :class="{ me: studentKey(r.name) === me, podium: i < 3 }">
          <span class="rank font-arcade">{{ i + 1 }}</span>
          <span class="name">{{ r.name }}<template v-if="studentKey(r.name) === me"> (em)</template></span>
          <span class="pts font-arcade">{{ r.points }}</span>
        </li>
      </ol>
    </section>
  </PixelPanel>
</template>

<style scoped>
.panel {
  display: flex;
  flex-direction: column;
  gap: var(--sp-5);
  margin-bottom: var(--sp-8);
}
.class-name {
  margin-bottom: calc(-1 * var(--sp-2));
  color: var(--color-text-muted);
}
.class-name strong {
  color: var(--color-highlight);
  font-weight: 400;
}
.title {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  margin-bottom: var(--sp-3);
  font-size: var(--fs-lg);
}
.todo {
  padding: 2px var(--sp-1);
  background: var(--color-fill-danger);
  color: var(--color-text-on-danger);
  font-size: var(--fs-arcade-xs);
}
.list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
}
.item {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-2) var(--sp-3);
  padding: var(--sp-2) var(--sp-3);
  background: var(--color-surface);
  border: 2px solid var(--color-border-dim);
}
.item.done {
  opacity: 0.8;
}
.check {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  background: var(--color-accent);
  color: var(--color-text-on-light);
  font-size: var(--fs-arcade-sm);
}
.done .check {
  background: var(--color-fill-success);
}
.what {
  flex: 1 1 160px;
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow-wrap: anywhere;
}
.note,
.hint {
  color: var(--color-text-muted);
  font-size: var(--fs-sm);
}
.hint {
  margin-top: var(--sp-2);
}
.due {
  color: var(--color-success);
  font-size: var(--fs-sm);
}
.due.late {
  color: var(--color-danger);
}
.board {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--sp-1);
}
.board li {
  display: flex;
  align-items: center;
  gap: var(--sp-3);
  padding: var(--sp-1) var(--sp-3);
  background: var(--color-surface);
}
.board li.podium .rank {
  color: var(--color-highlight);
}
.board li.me {
  outline: 2px solid var(--color-info);
}
.rank {
  min-width: 3ch;
  color: var(--color-text-muted);
  font-size: var(--fs-arcade-sm);
}
.name {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.pts {
  color: var(--color-highlight);
  font-size: var(--fs-arcade-sm);
}
</style>
