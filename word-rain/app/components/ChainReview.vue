<script setup lang="ts">
/**
 * End of a word-chain game: one card per word of the chain.
 *   line 1: the word (big), part of speech, "bài học" tag; 🔊 and "Tra" on the right
 *   line 2: the meaning: its first sentence (2 lines at most), "Xem thêm" opens the rest
 *   line 3: who played it (small, muted)
 * Lesson words keep the lesson's Vietnamese meaning; other words get the
 * English definition from the dictionaries (utils/chainReview.ts: each word
 * has a time limit, so the counter never sticks). "Tải xuống (.txt)" writes
 * the full meanings. No machine translation (it would cost money and need AWS).
 */
import { computed, onMounted, reactive, ref } from 'vue';
import { chainFileName, chainToText, downloadText } from '../utils/chainExport';
import { fillMeanings, type MeaningRow } from '../utils/chainReview';
import { lookupWord, shortMeaning, SOURCE_LABELS } from '../utils/dictionary';
import { posShort } from '../utils/wordLine';
import { browserStore } from '../utils/localStore';
import { normalizeWord, type ChainEntry, type Side } from '../utils/wordChain';

const props = defineProps<{
  chain: ChainEntry[];
  names: Record<Side, string>;
  me: Side;
  /** lesson meanings, keyed by normalizeWord(term) */
  meanings: ReadonlyMap<string, string>;
  /** lesson parts of speech, keyed the same way (round 11) */
  kinds?: ReadonlyMap<string, string>;
}>();
const emit = defineEmits<{ pick: [word: string] }>();
const speech = useSpeech();

interface Row extends MeaningRow {
  by: Side;
  lesson: boolean;
  points: number;
}

const rows = reactive<Row[]>(
  props.chain.map((e) => ({
    word: e.word,
    by: e.by,
    lesson: e.lesson,
    points: e.points,
    pos: props.kinds?.get(normalizeWord(e.word)) ?? null,
    meaning: props.meanings.get(normalizeWord(e.word)) ?? null,
    source: null,
    loading: true,
  })),
);
const pending = computed(() => rows.filter((r) => r.loading).length);
const sources = computed(() => [...new Set(rows.map((r) => r.source).filter((s) => s !== null))].map((s) => SOURCE_LABELS[s]));
/** cards whose full meaning is open */
const open = ref(new Set<number>());

function toggle(i: number) {
  const next = new Set(open.value);
  if (next.has(i)) next.delete(i);
  else next.add(i);
  open.value = next;
}

onMounted(() => {
  const store = browserStore();
  void fillMeanings(rows, (w) => lookupWord(store, w));
});

function download() {
  downloadText(chainToText(rows), chainFileName());
}
</script>

<template>
  <section class="review" aria-labelledby="review-title">
    <div class="head">
      <h2 id="review-title" class="title">Các từ trong ván ({{ rows.length }})</h2>
      <PixelButton variant="info" size="sm" :disabled="!rows.length" @click="download">⬇ Tải xuống (.txt)</PixelButton>
    </div>
    <p class="note" role="status">
      <template v-if="pending">Đang tra nghĩa {{ rows.length - pending }}/{{ rows.length }}…</template>
      <template v-else>
        Từ trong bài học có nghĩa tiếng Việt của bài<template v-if="sources.length">; từ khác lấy định nghĩa tiếng Anh từ {{ sources.join(', ') }}</template>.
      </template>
    </p>
    <ol class="cards">
      <li v-for="(r, i) in rows" :key="i" class="card px-surface" :class="{ mine: r.by === me }">
        <div class="top">
          <p class="word-line">
            <span class="word font-arcade">{{ r.word }}</span>
            <span v-if="r.pos" class="pos">{{ r.pos }} {{ posShort(r.pos) }}</span>
            <span v-if="r.lesson" class="lesson">bài học</span>
          </p>
          <div class="acts">
            <button type="button" class="mini px-sunken" :title="`Nghe ${r.word}`" @click="speech.speak(r.word, { force: true })">
              <svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true" shape-rendering="crispEdges">
                <path fill="currentColor" d="M1 6h3v4H1zM4 5h2v6H4zM6 3h2v10H6zM8 1h2v14H8zM12 5h1v6h-1zM14 3h1v10h-1z" />
              </svg>
              <span class="sr-only">Nghe {{ r.word }}</span>
            </button>
            <button type="button" class="mini px-sunken" @click="emit('pick', r.word)">Tra<span class="sr-only"> {{ r.word }}</span></button>
          </div>
        </div>
        <p v-if="r.meaning" class="meaning" :class="{ clamp: !open.has(i) }">{{ open.has(i) ? r.meaning : shortMeaning(r.meaning) }}</p>
        <p v-else class="meaning none">{{ r.loading ? 'Đang tra…' : '—' }}</p>
        <button v-if="r.meaning && shortMeaning(r.meaning) !== r.meaning" type="button" class="more" :aria-expanded="open.has(i)" @click="toggle(i)">
          {{ open.has(i) ? 'Thu gọn' : 'Xem thêm' }}
        </button>
        <p class="by"><span class="side" aria-hidden="true">{{ r.by }}</span> {{ names[r.by] }}<template v-if="r.by === me"> (em)</template> · +{{ r.points }}</p>
      </li>
    </ol>
  </section>
</template>

<style scoped>
.review {
  display: flex;
  flex-direction: column;
  gap: var(--sp-3);
  width: 100%;
  min-width: 0;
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
.note {
  color: var(--color-text-muted);
  font-size: var(--fs-sm);
}
.cards {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr));
  gap: var(--sp-3);
}
.card {
  display: flex;
  flex-direction: column;
  gap: var(--sp-1);
  min-width: 0;
  padding: var(--sp-2) var(--sp-3);
  background: var(--color-surface);
  border: 2px solid var(--color-outline);
  box-shadow: var(--shadow);
}
.card.mine {
  border-left: 6px solid var(--color-accent);
}
.top {
  display: flex;
  align-items: flex-start;
  gap: var(--sp-2);
}
.word-line {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--sp-1) var(--sp-2);
}
.word {
  color: var(--color-highlight);
  font-size: var(--fs-arcade-sm);
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.pos {
  color: var(--color-info);
  font-size: var(--fs-sm);
}
.lesson {
  padding: 0 var(--sp-1);
  background: var(--color-fill-success);
  color: var(--color-text-on-accent);
  font-size: var(--fs-sm);
}
/* the buttons never shrink or get cut: the word wraps instead */
.acts {
  flex: none;
  display: flex;
  gap: var(--sp-1);
}
.mini {
  display: inline-grid;
  place-items: center;
  min-width: 44px;
  min-height: 40px;
  padding: 0 var(--sp-2);
  background: var(--color-surface-sunken);
  color: var(--color-info);
  border: 2px solid var(--color-outline);
  font: inherit;
  font-size: var(--fs-md);
  white-space: nowrap;
  cursor: pointer;
}
.meaning {
  font-size: var(--fs-md);
  line-height: 1.15;
  overflow-wrap: anywhere;
}
.meaning.clamp {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  overflow: hidden;
}
.meaning.none {
  color: var(--color-text-muted);
}
.more {
  align-self: flex-start;
  padding: 0;
  background: none;
  border: 0;
  color: var(--color-info);
  font: inherit;
  font-size: var(--fs-sm);
  text-decoration: underline;
  cursor: pointer;
}
.by {
  color: var(--color-text-muted);
  font-size: var(--fs-sm);
}
.side {
  display: inline-grid;
  place-items: center;
  min-width: 18px;
  padding: 0 2px;
  background: var(--color-shadow);
  color: var(--color-on-shadow);
  font-size: var(--fs-sm);
}
.mine .side {
  background: var(--color-accent);
  color: var(--color-text-on-accent);
}
</style>
