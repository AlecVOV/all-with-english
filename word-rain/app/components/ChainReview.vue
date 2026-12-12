<script setup lang="ts">
/**
 * End of a word-chain game: every word of the chain with its part of speech,
 * its meaning and who played it, a speaker button and "Tra" (WordInfoDialog),
 * plus "Tải xuống (.txt)". Lesson words keep the lesson's Vietnamese meaning;
 * other words get the English definition from dictionaryapi.dev, looked up 3
 * at a time through the shared cache. No machine translation (it would cost
 * money and need AWS).
 */
import { computed, onMounted, ref } from 'vue';
import { chainFileName, chainToText, downloadText, type ChainReviewEntry } from '../utils/chainExport';
import { lookupWord, mapLimit } from '../utils/dictionary';
import { browserStore } from '../utils/localStore';
import { normalizeWord, type ChainEntry, type Side } from '../utils/wordChain';

const props = defineProps<{
  chain: ChainEntry[];
  names: Record<Side, string>;
  me: Side;
  /** lesson meanings, keyed by normalizeWord(term) */
  meanings: ReadonlyMap<string, string>;
}>();
const emit = defineEmits<{ pick: [word: string] }>();
const speech = useSpeech();

interface Row extends ChainReviewEntry {
  by: Side;
  lesson: boolean;
  /** still being looked up */
  loading: boolean;
}

const rows = ref<Row[]>(
  props.chain.map((e) => {
    const lessonMeaning = props.meanings.get(normalizeWord(e.word)) ?? null;
    return { word: e.word, by: e.by, lesson: e.lesson, pos: null, meaning: lessonMeaning, loading: true };
  }),
);
const pending = computed(() => rows.value.filter((r) => r.loading).length);

onMounted(async () => {
  const store = browserStore();
  await mapLimit(rows.value, 3, async (row) => {
    const info = await lookupWord(store, row.word).catch(() => null);
    row.pos = info?.partOfSpeech ?? null;
    if (!row.meaning) row.meaning = info?.gloss ?? info?.definition ?? null;
    row.loading = false;
  });
});

function download() {
  downloadText(chainToText(rows.value), chainFileName());
}
</script>

<template>
  <section class="review px-sunken" aria-labelledby="review-title">
    <div class="head">
      <h2 id="review-title" class="title">Các từ trong ván ({{ rows.length }})</h2>
      <PixelButton variant="info" size="sm" :disabled="!rows.length" @click="download">⬇ Tải xuống (.txt)</PixelButton>
    </div>
    <p v-if="pending" class="muted" role="status">Đang tra nghĩa {{ rows.length - pending }}/{{ rows.length }}…</p>
    <p class="muted small">Từ trong bài học có nghĩa tiếng Việt của bài; từ khác lấy định nghĩa tiếng Anh từ từ điển (dictionaryapi.dev).</p>
    <div class="table-wrap">
      <table class="table">
        <thead>
          <tr>
            <th scope="col">Từ</th>
            <th scope="col">Loại từ</th>
            <th scope="col">Nghĩa</th>
            <th scope="col">Người nối</th>
            <th scope="col"><span class="sr-only">Nghe, tra</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(r, i) in rows" :key="i" :class="{ mine: r.by === me }">
            <th scope="row" class="word font-arcade">
              {{ r.word }}<span v-if="r.lesson" class="lesson">bài học</span>
            </th>
            <td class="pos">{{ r.loading ? '…' : (r.pos ?? '—') }}</td>
            <td class="meaning">{{ r.meaning ?? (r.loading ? '…' : '—') }}</td>
            <td class="by">{{ names[r.by] }}</td>
            <td class="acts">
              <button type="button" class="mini px-surface" :title="`Nghe ${r.word}`" @click="speech.speak(r.word, { force: true })">
                <svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true" shape-rendering="crispEdges">
                  <path fill="currentColor" d="M1 6h3v4H1zM4 5h2v6H4zM6 3h2v10H6zM8 1h2v14H8zM12 5h1v6h-1zM14 3h1v10h-1z" />
                </svg>
                <span class="sr-only">Nghe {{ r.word }}</span>
              </button>
              <button type="button" class="mini px-surface" @click="emit('pick', r.word)">Tra</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<style scoped>
.review {
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
  width: 100%;
  padding: var(--sp-3);
  background: var(--color-surface-sunken);
  border: var(--border) solid var(--color-border-dim);
  text-align: left;
}
.head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-2);
}
.title {
  font-size: var(--fs-lg);
}
.muted {
  color: var(--color-text-muted);
}
.small {
  font-size: var(--fs-sm);
}
.table-wrap {
  min-width: 0;
  max-width: 100%;
  overflow-x: auto;
}
.table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--fs-md);
}
.table th,
.table td {
  padding: var(--sp-1) var(--sp-2);
  border-bottom: 2px solid var(--color-border-dim);
  text-align: left;
  vertical-align: top;
}
.table thead th {
  color: var(--color-text-muted);
  font-size: var(--fs-sm);
  font-weight: normal;
}
.word {
  color: var(--color-highlight);
  font-size: var(--fs-arcade-sm);
  line-height: 1.6;
  white-space: nowrap;
}
.lesson {
  display: inline-block;
  margin-left: var(--sp-1);
  padding: 0 var(--sp-1);
  background: var(--color-fill-success);
  color: var(--color-text-on-accent);
  font-family: var(--font-pixel);
  font-size: var(--fs-sm);
}
.pos {
  color: var(--color-info);
  white-space: nowrap;
}
.meaning {
  min-width: 160px;
  line-height: 1.1;
}
.by {
  white-space: nowrap;
}
.mine .by {
  color: var(--color-accent);
}
.acts {
  display: flex;
  gap: var(--sp-1);
}
.mini {
  display: inline-grid;
  place-items: center;
  min-width: 40px;
  min-height: 40px;
  padding: 0 var(--sp-2);
  background: var(--color-surface);
  color: var(--color-info);
  border: 2px solid var(--color-outline);
  font: inherit;
  font-size: var(--fs-md);
  cursor: pointer;
}
/* phones: each word is a small card (word · part of speech / meaning / who + buttons) */
@media (max-width: 560px) {
  .table thead {
    display: none;
  }
  .table tr {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 2px var(--sp-2);
    padding: var(--sp-2) 0;
    border-bottom: 2px solid var(--color-border-dim);
  }
  .table th,
  .table td {
    padding: 0;
    border: 0;
  }
  .word {
    grid-column: 1;
    white-space: normal;
  }
  .pos {
    grid-column: 2;
    grid-row: 1;
    text-align: right;
  }
  .meaning {
    grid-column: 1 / -1;
    min-width: 0;
  }
  .by {
    grid-column: 1;
    align-self: center;
    color: var(--color-text-muted);
  }
  .acts {
    grid-column: 2;
  }
}
</style>
