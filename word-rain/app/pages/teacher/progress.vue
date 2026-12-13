<script setup lang="ts">
/**
 * Teacher progress: every saved round the signed-in teacher may read (their
 * classes; an admin sees all), grouped per class + student + lesson.
 * Filters run in the browser on rows read once. A row opens the words that
 * student missed most. CSV export is built in the browser too.
 */
import { computed, onMounted, reactive, ref, watch } from 'vue';
import type { Classroom } from '../../composables/useClassrooms';
import type { GameResultRow } from '../../composables/useGameResults';
import { aggregate, dailyCounts, filterResults, missedTotals, NO_CLASS, roundsOfCell, toCsv, topMissed, type ProgressCell } from '../../utils/progress';
import { dayKey } from '../../utils/localStore';

const teacher = useTeacher();
const { session, isTeacher, isAdmin } = teacher;
const { listClassrooms } = useClassrooms();
const { listResults } = useGameResults();
const { listWordSets, getWordSetWithWords } = useWordSets();

const ready = ref(false);
const loading = ref(false);
const error = ref('');
const rows = ref<GameResultRow[]>([]);
const classes = ref<Classroom[]>([]);
const lessons = ref<Array<{ id: string; title: string }>>([]);
const filters = reactive({ classId: '', wordSetId: '', from: '', to: '' });
const openKey = ref<string | null>(null);
/** word id → term and meaning, filled per lesson on demand */
const words = reactive(new Map<string, { term: string; meaning: string }>());
const wordsLoaded = new Set<string>();
const wordsError = ref('');

const classById = computed(() => new Map(classes.value.map((c) => [c.id, c])));
const lessonById = computed(() => new Map(lessons.value.map((l) => [l.id, l])));

const className = (id: string | null) => (id ? (classById.value.get(id)?.name ?? '(lớp đã xoá)') : '(chưa có lớp)');
const lessonTitle = (id: string) => lessonById.value.get(id)?.title ?? '(bài đã xoá)';
const wordTerm = (id: string) => words.get(id)?.term ?? '(từ đã xoá)';

const filtered = computed(() =>
  filterResults(rows.value, {
    classId: filters.classId || null,
    wordSetId: filters.wordSetId || null,
    from: filters.from || null,
    to: filters.to || null,
  }),
);
const cells = computed(() =>
  aggregate(filtered.value).sort(
    (a, b) =>
      className(a.classId).localeCompare(className(b.classId), 'vi') ||
      a.student.localeCompare(b.student, 'vi') ||
      lessonTitle(a.wordSetId).localeCompare(lessonTitle(b.wordSetId), 'vi'),
  ),
);
const studentCount = computed(() => new Set(cells.value.map((c) => `${c.classId}|${c.student.toLowerCase()}`)).size);
const hasNoClassRows = computed(() => rows.value.some((r) => !r.classId));

// ---------- charts (on the filtered rows) ----------

const activity = computed(() =>
  dailyCounts(filtered.value, filters.to || dayKey()).map((d) => {
    const [, m, day] = d.day.split('-');
    return {
      key: d.day,
      label: day === '01' ? `${Number(day)}/${Number(m)}` : String(Number(day)),
      long: new Date(`${d.day}T12:00:00`).toLocaleDateString('vi-VN', { weekday: 'short', day: 'numeric', month: 'numeric' }),
      value: d.count,
    };
  }),
);
const hardest = computed(() =>
  missedTotals(filtered.value).map(([id, n]) => ({ key: id, label: wordTerm(id), sub: words.get(id)?.meaning, value: n })),
);
// the chart of hard words needs each lesson's words
watch(filtered, (rs) => void loadWordsOf(rs.map((r) => r.wordSetId)));

const pct = (x: number) => `${Math.round(x * 100)}%`;
const date = (iso: string | null) => (iso ? new Date(iso).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : '—');

async function loadWordsOf(wordSetIds: Iterable<string>) {
  const todo = [...new Set(wordSetIds)].filter((id) => !wordsLoaded.has(id) && lessonById.value.has(id));
  wordsError.value = '';
  await Promise.all(
    todo.map(async (id) => {
      try {
        // a deleted lesson's old results still name their words
        const { words: list } = await getWordSetWithWords(id, { withDeleted: true });
        for (const w of list) words.set(w.id, { term: w.term, meaning: w.meaning });
        wordsLoaded.add(id);
      } catch {
        wordsError.value = 'Chưa tải được danh sách từ của một số bài.';
      }
    }),
  );
}

async function toggle(cell: ProgressCell) {
  openKey.value = openKey.value === cell.key ? null : cell.key;
  if (openKey.value) await loadWordsOf([cell.wordSetId]);
}

async function exportCsv() {
  await loadWordsOf(cells.value.map((c) => c.wordSetId));
  const csv = toCsv(cells.value, { className, lessonTitle, wordTerm });
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `tien-do-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const [c, l, r] = await Promise.all([listClassrooms(), listWordSets({ status: 'all' }), listResults()]);
    classes.value = c;
    lessons.value = l.map((x) => ({ id: x.id, title: x.title }));
    rows.value = r;
  } catch (e) {
    error.value = (e as Error).message ?? 'Không tải được dữ liệu';
  } finally {
    loading.value = false;
  }
}

onMounted(async () => {
  await teacher.ensureSession();
  ready.value = true;
  if (isTeacher.value) await load();
});
</script>

<template>
  <main class="page wide">
    <NuxtLink to="/teacher" class="back-link">◄ Trang giáo viên</NuxtLink>
    <h1 class="page-title">Tiến độ học sinh</h1>

    <p v-if="!ready" class="status" role="status">Đang tải<span class="blink">_</span></p>
    <PixelPanel v-else-if="!session || !isTeacher" tone="sunken" class="guard">
      <p>Trang này chỉ dành cho giáo viên đã đăng nhập.</p>
      <PixelButton to="/teacher" variant="primary">Đăng nhập giáo viên</PixelButton>
    </PixelPanel>

    <template v-else>
      <p class="note">
        Tên học sinh do các em <strong>tự ghi</strong> khi chơi, không được xác thực.
        <template v-if="isAdmin"> Quản trị viên thấy kết quả của mọi lớp.</template>
      </p>

      <form class="filters" @submit.prevent>
        <label class="filter">
          <span>Lớp</span>
          <select v-model="filters.classId" class="px-select px-sunken">
            <option value="">{{ isAdmin ? 'Tất cả lớp' : 'Tất cả lớp của tôi' }}</option>
            <option v-for="c in classes" :key="c.id" :value="c.id">{{ c.name }}</option>
            <option v-if="hasNoClassRows" :value="NO_CLASS">(chưa có lớp)</option>
          </select>
        </label>
        <label class="filter">
          <span>Bài</span>
          <select v-model="filters.wordSetId" class="px-select px-sunken">
            <option value="">Tất cả bài</option>
            <option v-for="l in lessons" :key="l.id" :value="l.id">{{ l.title }}</option>
          </select>
        </label>
        <label class="filter">
          <span>Từ ngày</span>
          <input v-model="filters.from" type="date" class="px-select px-sunken" />
        </label>
        <label class="filter">
          <span>Đến ngày</span>
          <input v-model="filters.to" type="date" class="px-select px-sunken" />
        </label>
      </form>

      <p v-if="loading" class="status" role="status">Đang tải kết quả<span class="blink">_</span></p>
      <p v-else-if="error" class="alert" role="alert">{{ error }}</p>
      <template v-else>
        <div class="summary">
          <p>
            <span class="font-arcade num">{{ filtered.length }}</span> lượt chơi ·
            <span class="font-arcade num">{{ studentCount }}</span> học sinh
          </p>
          <span class="keep">
            Kết quả chỉ lưu 90 ngày — tải CSV nếu muốn giữ.
            <PixelButton size="sm" variant="info" :disabled="!cells.length" @click="exportCsv">Xuất CSV</PixelButton>
          </span>
        </div>

        <div v-if="filtered.length" class="charts">
          <ColumnChart :title="`Lượt chơi mỗi ngày (14 ngày đến ${filters.to ? 'ngày đã chọn' : 'hôm nay'})`" :points="activity" unit="lượt" />
          <HBarChart title="Từ bị trượt ở nhiều lượt nhất" :rows="hardest" unit="lượt trượt" empty="Chưa có từ nào bị trượt." />
        </div>

        <PixelPanel v-if="!cells.length" tone="sunken">
          <p>Chưa có lượt chơi nào khớp bộ lọc. Học sinh cần nhập mã lớp ở màn PRESS START thì kết quả mới hiện ở đây.</p>
        </PixelPanel>
        <div v-else class="table-wrap px-surface" tabindex="0" aria-label="Bảng tiến độ, cuộn ngang được">
          <table class="progress-table">
            <thead>
              <tr class="px-sunken">
                <th scope="col">Học sinh</th>
                <th scope="col">Lớp</th>
                <th scope="col">Bài</th>
                <th scope="col" class="n">Lượt</th>
                <th scope="col" class="n">Điểm cao</th>
                <th scope="col" class="n">Tỉ lệ trượt</th>
                <th scope="col">Lần gần nhất</th>
              </tr>
            </thead>
            <tbody>
              <template v-for="c in cells" :key="c.key">
                <tr :class="{ open: openKey === c.key }">
                  <th scope="row">
                    <button
                      type="button"
                      class="row-toggle"
                      :aria-expanded="openKey === c.key"
                      :aria-controls="`d-${c.key}`"
                      @click="toggle(c)"
                    >
                      <span aria-hidden="true">{{ openKey === c.key ? '▼' : '►' }}</span> {{ c.student }}
                    </button>
                  </th>
                  <td>{{ className(c.classId) }}</td>
                  <td>{{ lessonTitle(c.wordSetId) }}</td>
                  <td class="n">{{ c.plays }}</td>
                  <td class="n">{{ c.bestPoints }}</td>
                  <td class="n" :class="{ high: c.missRate >= 0.3 }">{{ pct(c.missRate) }}</td>
                  <td>{{ date(c.lastPlayed) }}</td>
                </tr>
                <tr v-if="openKey === c.key" :id="`d-${c.key}`" class="detail px-sunken">
                  <td colspan="7">
                    <p class="detail-head">
                      Hoàn thành {{ c.completedPlays }}/{{ c.plays }} lượt. Từ hay trượt nhất:
                    </p>
                    <p v-if="!topMissed(c).length" class="muted">Chưa trượt từ nào.</p>
                    <ol v-else class="missed">
                      <li v-for="[id, n] in topMissed(c)" :key="id">
                        <strong>{{ wordTerm(id) }}</strong>
                        <span v-if="words.get(id)" class="muted"> — {{ words.get(id)?.meaning }}</span>
                        <span class="times">trượt ở {{ n }} lượt</span>
                      </li>
                    </ol>
                    <PointsSparkline :rounds="roundsOfCell(filtered, c)" />
                    <p v-if="wordsError" class="muted">{{ wordsError }}</p>
                  </td>
                </tr>
              </template>
            </tbody>
          </table>
        </div>
      </template>
    </template>
  </main>
</template>

<style scoped>
.keep {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-2);
  color: var(--color-text-muted);
}
.charts {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--sp-4);
  margin-bottom: var(--sp-5);
}
@media (max-width: 720px) {
  .charts {
    grid-template-columns: 1fr;
  }
}
.wide {
  max-width: 1040px;
}
.guard {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--sp-4);
}
.note,
.muted {
  font-size: var(--fs-sm);
  color: var(--color-text-muted);
}
.filters {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-3);
  margin: var(--sp-4) 0;
}
.filter {
  display: flex;
  flex-direction: column;
  gap: var(--sp-1);
  flex: 1 1 180px;
  font-size: var(--fs-sm);
}
.px-select {
  min-height: 44px;
  padding: var(--sp-1) var(--sp-2);
  background: var(--color-surface-sunken);
  color: var(--color-text);
  border: var(--border) solid var(--color-border-dim);
  font-family: var(--font-pixel);
  font-size: var(--fs-md);
  color-scheme: dark;
}
.px-select:focus {
  border-color: var(--color-accent);
}
.summary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-3);
  margin-bottom: var(--sp-3);
}
.num {
  color: var(--color-highlight);
  font-size: var(--fs-arcade-sm);
}
.alert {
  margin-bottom: var(--sp-4);
}
.table-wrap {
  overflow-x: auto;
  border: var(--border) solid var(--color-border);
  box-shadow: var(--shadow-lg);
  background: var(--color-surface);
}
.progress-table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--fs-sm);
}
.progress-table th,
.progress-table td {
  padding: var(--sp-2) var(--sp-3);
  border-bottom: 2px solid var(--color-border-dim);
  text-align: left;
  vertical-align: top;
  white-space: nowrap;
}
.progress-table thead th {
  background: var(--color-surface-sunken);
  color: var(--color-highlight);
  font-weight: 400;
}
.progress-table .n {
  text-align: right;
}
.progress-table td.high {
  color: var(--color-danger);
}
tr.open,
tr.detail {
  background: var(--color-surface-sunken);
}
.row-toggle {
  padding: 0;
  background: none;
  border: 0;
  color: var(--color-info);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.detail td {
  white-space: normal;
}
.detail-head {
  margin-bottom: var(--sp-2);
}
.missed {
  margin: 0;
  padding-left: var(--sp-6);
}
.missed li {
  margin-bottom: var(--sp-1);
}
.times {
  margin-left: var(--sp-2);
  color: var(--color-warm);
}
</style>
