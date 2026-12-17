<script setup lang="ts">
import { ref, onMounted, computed, watch } from 'vue';
import { dueWords, grade, loadSrs, saveSrs, type SrsState } from '../../utils/srs';
import { browserStore, dayKey } from '../../utils/localStore';

const route = useRoute();
const { getWordSetWithWords } = useWordSets();
const handoff = useLessonHandoff();

const title = ref('');
const cards = ref<Array<{ id: string; term: string; meaning: string }>>([]);
const loading = ref(true);
const error = ref('');

const wordSetId = computed(() => String(route.params.id));
/** ?only=<ids>: review just these words (the ones missed in the last round). */
const onlyIds = computed(() => parseOnlyIds(route.query.only));
const shownCards = computed(() => {
  if (!onlyIds.value) return cards.value;
  const keep = new Set(onlyIds.value);
  const picked = cards.value.filter((c) => keep.has(c.id));
  return picked.length ? picked : cards.value; // lesson edited since: show everything
});
const filtered = computed(() => shownCards.value.length < cards.value.length);

async function load() {
  loading.value = true;
  error.value = '';
  // Coming from the result screen: the play page already has the words.
  const cached = onlyIds.value ? handoff.recall(wordSetId.value) : null;
  if (cached) {
    title.value = cached.title;
    cards.value = cached.words.map((w) => ({ ...w }));
    loading.value = false;
    return;
  }
  try {
    const { wordSet, words } = await getWordSetWithWords(wordSetId.value, { offlineCopy: true });
    title.value = wordSet.title;
    cards.value = words.map((w) => ({ id: w.id, term: w.term, meaning: w.meaning, pos: w.pos ?? null }));
  } catch (e: any) {
    error.value = e.message ?? 'Không tải được bài học';
  } finally {
    loading.value = false;
  }
}

// ---------- "Ôn hôm nay": spaced repetition ----------

type Card = { id: string; term: string; meaning: string };
const store = browserStore();
const today = dayKey();
const srs = ref<SrsState>({});
/** ?due=1: review only the cards due today, grading each one */
const dueMode = computed(() => route.query.due === '1');
const dueCount = computed(() => dueWords(cards.value, srs.value, today).length);
const queue = ref<Card[]>([]);
const reviewed = ref(0);
const remembered = ref(0);
const sessionDone = ref(false);
const achievements = useAchievements();

function startDue() {
  const due = dueWords(cards.value, srs.value, today);
  for (let i = due.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [due[i], due[j]] = [due[j]!, due[i]!];
  }
  queue.value = due;
  reviewed.value = 0;
  remembered.value = 0;
  sessionDone.value = false;
}

function onGrade(card: Card, ok: boolean) {
  srs.value = { ...srs.value, [card.id]: grade(srs.value[card.id], ok, today) };
  saveSrs(store, wordSetId.value, srs.value);
  reviewed.value++;
  if (ok) remembered.value++;
  const rest = queue.value.filter((c) => c.id !== card.id);
  // forgotten cards come back at the end of today's queue
  queue.value = ok ? rest : [...rest, card];
  if (!queue.value.length) {
    sessionDone.value = true;
    achievements.record({ kind: 'review', cards: reviewed.value });
  }
}

watch(dueMode, (on) => on && startDue());

onMounted(async () => {
  await load();
  srs.value = loadSrs(store, wordSetId.value);
  if (dueMode.value) startDue();
});
</script>

<template>
  <main class="page">
    <NuxtLink to="/" class="back-link">◄ Danh sách bài học</NuxtLink>

    <p v-if="loading" class="status" role="status">Đang tải<span class="blink">_</span></p>
    <p v-else-if="error" class="alert" role="alert">{{ error }}</p>
    <template v-else>
      <h1 class="page-title">{{ title }}</h1>

      <!-- ===== Ôn hôm nay ===== -->
      <template v-if="dueMode && cards.length">
        <PixelPanel tone="sunken" class="only-note">
          <p><strong class="font-arcade num">TODAY</strong> Ôn hôm nay: tự chấm từng thẻ.</p>
          <NuxtLink :to="`/review/${wordSetId}`" class="all-link">Xem cả bài ({{ cards.length }} từ)</NuxtLink>
        </PixelPanel>
        <PixelPanel v-if="sessionDone || !queue.length" tone="accent" class="due-done" role="status">
          <p class="due-head font-arcade">{{ sessionDone ? 'REVIEW CLEAR!' : 'ALL DONE' }}</p>
          <p v-if="sessionDone">Đã ôn {{ reviewed }} lượt thẻ, nhớ ngay {{ remembered }} lần. Hẹn gặp lại các thẻ này vào ngày đến hạn!</p>
          <p v-else>Hôm nay không còn thẻ nào đến hạn. Quay lại vào ngày mai nhé!</p>
          <div class="due-actions">
            <PixelButton :to="`/games/${wordSetId}`" variant="primary">Chơi trò khác</PixelButton>
            <PixelButton :to="`/review/${wordSetId}`">Xem cả bài</PixelButton>
          </div>
        </PixelPanel>
        <FlashcardDeck v-else grading :cards="queue" @grade="onGrade" />
      </template>

      <template v-else>
      <PixelPanel v-if="!filtered && cards.length" tone="sunken" class="only-note">
        <p v-if="dueCount">
          <strong class="font-arcade num">{{ dueCount }}</strong> từ đến hạn ôn hôm nay (ôn ngắt quãng: nhớ thì lâu sau mới gặp lại).
        </p>
        <p v-else>Hôm nay đã ôn xong các từ đến hạn.</p>
        <PixelButton v-if="dueCount" :to="`/review/${wordSetId}?due=1`" variant="success">Ôn hôm nay</PixelButton>
      </PixelPanel>
      <PixelPanel v-if="filtered" tone="sunken" class="only-note">
        <p>Đang ôn <strong class="font-arcade num">{{ shownCards.length }}</strong> từ vừa trượt.</p>
        <NuxtLink :to="`/review/${wordSetId}`" class="all-link">Ôn cả bài ({{ cards.length }} từ)</NuxtLink>
      </PixelPanel>
      <FlashcardDeck v-if="shownCards.length" :key="filtered ? 'only' : 'all'" :cards="shownCards" />
      <PixelPanel v-else tone="sunken">
        <p>Bài học chưa có từ nào.</p>
      </PixelPanel>
      </template>
    </template>
  </main>
</template>

<style scoped>
.only-note {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-2) var(--sp-4);
  margin-bottom: var(--sp-6);
  padding: var(--sp-3) var(--sp-4);
}
.num {
  font-weight: 400;
  color: var(--color-highlight);
  font-size: var(--fs-arcade-sm);
}
.due-done {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--sp-4);
  padding: var(--sp-8) var(--sp-4);
  text-align: center;
}
.due-head {
  color: var(--color-success);
  font-size: var(--fs-arcade-lg);
  text-shadow: 3px 3px 0 var(--color-shadow);
}
.due-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: var(--sp-3);
}
.all-link {
  color: var(--color-info);
  text-underline-offset: 4px;
}
</style>
