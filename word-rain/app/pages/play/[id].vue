<script setup lang="ts">
import { ref, onMounted, computed } from 'vue';
import type { GameWord } from '../../composables/useGameState';
import type { GameResult } from '../../components/WordRainGame.vue';
import { recordScore, scoreVariant, type HighScoreResult } from '../../utils/highScore';

const route = useRoute();
const { getWordSetWithWords } = useWordSets();
const handoff = useLessonHandoff();

const title = ref('');
const words = ref<GameWord[]>([]);
const loading = ref(true);
const error = ref('');
const result = ref<GameResult | null>(null);
const record = ref<HighScoreResult | null>(null);
const gameKey = ref(0); // bump to force-remount the game component on replay

const wordSetId = computed(() => String(route.params.id));

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const { wordSet, words: fetched } = await getWordSetWithWords(wordSetId.value);
    title.value = wordSet.title;
    words.value = fetched.map((w) => ({ id: w.id, term: w.term, meaning: w.meaning }));
    handoff.remember({ id: wordSetId.value, title: title.value, words: words.value });
  } catch (e: any) {
    error.value = e.message ?? 'Không tải được bài học';
  } finally {
    loading.value = false;
  }
}

function handleFinished(r: GameResult) {
  record.value = recordScore(wordSetId.value, scoreVariant(r.speed, r.rule, r.style), r.points);
  result.value = r;
}

function playAgain() {
  result.value = null;
  gameKey.value += 1;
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

      <PixelPanel v-if="words.length === 0" tone="sunken" class="empty">
        <p>Bài học này chưa có từ nào nên chưa chơi được.</p>
        <PixelButton variant="primary" :to="`/edit/${wordSetId}`">Thêm từ cho bài này</PixelButton>
      </PixelPanel>

      <StageResult v-else-if="result" :result="result" :record="record" :word-set-id="wordSetId" @replay="playAgain" />

      <WordRainGame v-else :key="gameKey" :words="words" @finished="handleFinished">
        <template #attract>
          <ShareLesson :word-set-id="wordSetId" :title="title" size="sm" />
        </template>
      </WordRainGame>
    </template>
  </main>
</template>

<style scoped>
.empty {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--sp-4);
}
</style>
