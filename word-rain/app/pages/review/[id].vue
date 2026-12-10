<script setup lang="ts">
import { ref, onMounted, computed } from 'vue';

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
    const { wordSet, words } = await getWordSetWithWords(wordSetId.value);
    title.value = wordSet.title;
    cards.value = words.map((w) => ({ id: w.id, term: w.term, meaning: w.meaning }));
  } catch (e: any) {
    error.value = e.message ?? 'Không tải được bài học';
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<template>
  <main class="page">
    <NuxtLink to="/" class="back-link">◄ Danh sách bài học</NuxtLink>

    <p v-if="loading" class="status" role="status">Đang tải<span class="blink">_</span></p>
    <p v-else-if="error" class="alert" role="alert">{{ error }}</p>
    <template v-else>
      <h1 class="page-title">{{ title }}</h1>
      <PixelPanel v-if="filtered" tone="sunken" class="only-note">
        <p>Đang ôn <strong class="font-arcade num">{{ shownCards.length }}</strong> từ vừa trượt.</p>
        <NuxtLink :to="`/review/${wordSetId}`" class="all-link">Ôn cả bài ({{ cards.length }} từ)</NuxtLink>
      </PixelPanel>
      <FlashcardDeck v-if="shownCards.length" :key="filtered ? 'only' : 'all'" :cards="shownCards" />
      <PixelPanel v-else tone="sunken">
        <p>Bài học chưa có từ nào.</p>
      </PixelPanel>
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
  color: var(--color-accent);
  font-size: var(--fs-arcade-sm);
}
.all-link {
  color: var(--color-info);
  text-underline-offset: 4px;
}
</style>
