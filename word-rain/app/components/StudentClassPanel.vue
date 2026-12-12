<script setup lang="ts">
/**
 * Home page, student in one or more classes: for every class, the lessons
 * the teacher gave (due date, and whether this browser cleared each since)
 * and, when that teacher turned it on, the class's top 10. The class the
 * results go to is marked.
 */
import { computed, onMounted, ref } from 'vue';
import type { Classroom } from '../composables/useClassrooms';
import type { Assignment } from '../composables/useAssignments';
import { dueLabel, loadCleared, parseBoard } from '../utils/classroom';
import { studentKey } from '../utils/progress';
import { browserStore } from '../utils/localStore';

const { getClassroom } = useClassrooms();
const { listAssignments } = useAssignments();
const { isTeacher } = useTeacher();
const { profile } = useProfile();

interface ClassView {
  classroom: Classroom;
  assignments: Assignment[];
  board: ReturnType<typeof parseBoard>;
}
const views = ref<ClassView[]>([]);
const loaded = ref(false);
const cleared = loadCleared(browserStore());

const me = computed(() => studentKey(profile.value.name || ' '));
/** cleared in Word Rain on this browser since the lesson was given */
const isDone = (a: Assignment) => !!cleared[a.wordSetId] && cleared[a.wordSetId]! >= (a.createdAt ?? '');
const todo = (v: ClassView) => v.assignments.filter((a) => !isDone(a)).length;
const shown = computed(() => views.value.filter((v) => v.assignments.length || v.board.length));

onMounted(async () => {
  const classes = profile.value.classes;
  if (!classes.length || isTeacher.value) return;
  const settled = await Promise.allSettled(
    classes.map(async (m) => {
      const [c, a] = await Promise.all([getClassroom(m.classId), listAssignments(m.classId)]);
      return c ? { classroom: c, assignments: a, board: c.showLeaderboard ? parseBoard(c.leaderboard) : [] } : null;
    }),
  );
  // a class that was deleted, or offline: that class is just left out
  views.value = settled.flatMap((r) => (r.status === 'fulfilled' && r.value ? [r.value] : []));
  loaded.value = true;
});
</script>

<template>
  <PixelPanel v-if="loaded && shown.length" tone="accent" class="panel" :label="shown.length > 1 ? 'MY CLASSES' : 'MY CLASS'">
    <article v-for="v in shown" :key="v.classroom.id" class="class" :aria-labelledby="`cls-${v.classroom.id}`">
      <h2 :id="`cls-${v.classroom.id}`" class="class-name">
        Lớp <strong>{{ v.classroom.name }}</strong>
        <span v-if="v.classroom.id === profile.activeClassId" class="active-tag">đang tính điểm</span>
      </h2>
      <section v-if="v.assignments.length">
        <h3 class="title">
          Bài được giao
          <span v-if="todo(v)" class="todo font-arcade">{{ todo(v) }}</span>
        </h3>
        <ul class="list">
          <li v-for="a in v.assignments" :key="a.id" class="item px-surface" :class="{ done: isDone(a) }">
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
      </section>

      <section v-if="v.board.length">
        <h3 class="title">Top 10 tuần này</h3>
        <ol class="board">
          <li v-for="(r, i) in v.board" :key="r.name" class="px-surface" :class="{ me: studentKey(r.name) === me, podium: i < 3 }">
            <span class="rank font-arcade">{{ i + 1 }}</span>
            <span class="name">{{ r.name }}<template v-if="studentKey(r.name) === me"> (em)</template></span>
            <span class="pts font-arcade">{{ r.points }}</span>
          </li>
        </ol>
      </section>
    </article>
    <p class="hint">
      Xong một bài = hạ hết từ trong Word Rain. Điểm chỉ vào lớp <strong>đang tính điểm</strong> (chọn ở màn PRESS START hoặc trang
      <NuxtLink to="/profile">Profile</NuxtLink>).
    </p>
  </PixelPanel>
</template>

<style scoped>
.panel {
  display: flex;
  flex-direction: column;
  gap: var(--sp-5);
  margin-bottom: var(--sp-8);
}
.class {
  display: flex;
  flex-direction: column;
  gap: var(--sp-3);
}
.class + .class {
  padding-top: var(--sp-4);
  border-top: 2px solid var(--color-border-dim);
}
.class-name {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-2);
  color: var(--color-text-muted);
  font-size: var(--fs-lg);
}
.active-tag {
  padding: 0 var(--sp-1);
  background: var(--color-fill-success);
  color: var(--color-text-on-accent);
  font-size: var(--fs-sm);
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
  background: var(--color-bar-danger);
  color: var(--color-text-on-accent);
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
