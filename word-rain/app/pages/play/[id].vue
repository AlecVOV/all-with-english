<script setup lang="ts">
import { ref, onMounted, computed } from 'vue';
import { GAME_STYLES, type GameStyle, type GameWord } from '../../composables/useGameState';
import type { GameResult } from '../../components/WordRainGame.vue';
import { recordScore, scoreVariant, type HighScoreResult } from '../../utils/highScore';
import { loadProfile, type SaveOutcome } from '../../composables/useGameResults';
import { markCleared } from '../../utils/classroom';
import { browserStore } from '../../utils/localStore';
import { activeClass } from '../../utils/profile';
import { addHistory } from '../../utils/history';

const route = useRoute();
const { getWordSetWithWords } = useWordSets();
const handoff = useLessonHandoff();

const title = ref('');
const words = ref<GameWord[]>([]);
const loading = ref(true);
const error = ref('');
const result = ref<GameResult | null>(null);
const record = ref<HighScoreResult | null>(null);
/** saving this round for the teacher: null while there is nothing to say */
const saveStatus = ref<SaveOutcome | 'saving' | null>(null);
const savedClass = ref<string | null>(null);
/** bumps every round, so a slow save never reports on a newer round */
let roundNo = 0;
const { saveRound } = useGameResults();
const gameKey = ref(0); // bump to force-remount the game component on replay
const achievements = useAchievements();

const wordSetId = computed(() => String(route.params.id));
/** ?style=copy (games page): preselected on the first screen only, a replay keeps the student's choice */
const initialStyle = computed(() => {
  const q = route.query.style;
  return gameKey.value === 0 && typeof q === 'string' && (GAME_STYLES as readonly string[]).includes(q) ? (q as GameStyle) : undefined;
});

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const { wordSet, words: fetched } = await getWordSetWithWords(wordSetId.value, { offlineCopy: true });
    title.value = wordSet.title;
    words.value = fetched.map((w) => ({ id: w.id, term: w.term, meaning: w.meaning, pos: w.pos ?? null }));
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
  if (r.completed) markCleared(browserStore(), wordSetId.value);
  // the student's own log of recent rounds (profile page); guests cannot read GameResult
  addHistory(browserStore(), {
    at: new Date().toISOString(),
    wordSetId: wordSetId.value,
    title: title.value,
    style: r.style,
    speed: r.speed,
    rule: r.rule,
    points: r.points,
    cleared: r.cleared,
    misses: r.misses + (r.wrong ?? 0),
    completed: r.completed,
    className: activeClass(loadProfile())?.className ?? null,
  });
  achievements.record({
    kind: 'round',
    cleared: r.cleared,
    maxCombo: r.maxCombo,
    completed: r.completed,
    // a "flawless" round has no word on the ground and no wrong answer
    misses: r.misses + (r.wrong ?? 0),
    rule: r.rule,
    style: r.style,
    bossWon: !!r.boss?.won,
    bossKind: r.boss?.kind,
    wordSetId: wordSetId.value,
  });
  void saveForTeacher(r);
}

/** One row per round for the progress page; never blocks the result screen. */
async function saveForTeacher(r: GameResult) {
  const mine = ++roundNo;
  saveStatus.value = 'saving';
  const profile = loadProfile();
  const cls = activeClass(profile);
  savedClass.value = cls ? cls.className || cls.code : null;
  const outcome = await saveRound(
    {
      wordSetId: wordSetId.value,
      rule: r.rule,
      style: r.style,
      speed: r.speed,
      points: r.points,
      cleared: r.cleared,
      // the teacher's "lần sai": words that hit the ground plus wrong answers
      misses: r.misses + (r.wrong ?? 0),
      seconds: r.seconds,
      completed: r.completed,
      missedIds: r.missedIds,
    },
    profile,
  );
  // a replay may have started meanwhile: only report on the round still shown
  if (mine === roundNo && result.value) saveStatus.value = outcome === 'skipped' ? null : outcome;
}

function playAgain() {
  roundNo++;
  result.value = null;
  saveStatus.value = null;
  gameKey.value += 1;
}

onMounted(load);
</script>

<template>
  <main class="page page-wide">
    <NuxtLink to="/" class="back-link">◄ Danh sách bài học</NuxtLink>

    <p v-if="loading" class="status" role="status">Đang tải<span class="blink">_</span></p>
    <p v-else-if="error" class="alert" role="alert">{{ error }}</p>

    <template v-else>
      <h1 class="page-title">{{ title }}</h1>

      <PixelPanel v-if="words.length === 0" tone="sunken" class="empty">
        <p>Bài học này chưa có từ nào nên chưa chơi được.</p>
        <PixelButton variant="primary" :to="`/edit/${wordSetId}`">Thêm từ cho bài này</PixelButton>
      </PixelPanel>

      <StageResult v-else-if="result" :result="result" :record="record" :save-status="saveStatus" :saved-class="savedClass" :word-set-id="wordSetId" @replay="playAgain" />

      <WordRainGame v-else :key="gameKey" :words="words" :initial-style="initialStyle" @finished="handleFinished">
        <template #before>
          <StudentCard />
        </template>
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
