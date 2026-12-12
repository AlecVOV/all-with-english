<script setup lang="ts">
/** Điền chữ: the word with some letters hidden plus its meaning; type the whole word. */
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { dealSpell, spellCorrect, type SpellQuestion } from '../../utils/miniGames';
import { recordScore } from '../../utils/highScore';
import { isTouchDevice } from '../../utils/inputModel';

const route = useRoute();
const wordSetId = computed(() => String(route.params.id));
const { title, words, loading, error, load } = useLessonWords(() => wordSetId.value);
const sound = useSound();
const music = useMusic();
const speech = useSpeech();
const achievements = useAchievements();
const themeFx = useThemeFx();
const quizRef = ref<{ $el?: Element } | null>(null);
const touch = isTouchDevice();

const questions = ref<SpellQuestion[]>([]);
const index = ref(0);
const typed = ref('');
/** feedback for the current question; null while answering */
const verdict = ref<'right' | 'wrong' | null>(null);
const score = ref(0);
const wrongWords = ref<SpellQuestion[]>([]);
const finished = ref(false);
const best = ref<number | null>(null);
const isNewBest = ref(false);
const inputRef = ref<{ focus: () => void; commit: () => string } | null>(null);
const nextRef = ref<{ focus: () => void } | null>(null);
const shake = ref(false);

const current = computed(() => questions.value[index.value] ?? null);
const total = computed(() => questions.value.length);

function deal() {
  questions.value = dealSpell(words.value);
  index.value = 0;
  typed.value = '';
  verdict.value = null;
  score.value = 0;
  wrongWords.value = [];
  finished.value = false;
  isNewBest.value = false;
  nextTick(() => inputRef.value?.focus());
}

function submit() {
  const q = current.value;
  // read the field itself: a phone keyboard may still be composing the word
  const answer = inputRef.value?.commit() ?? typed.value;
  if (!q || verdict.value || !answer.trim()) return;
  if (spellCorrect(q.term, answer)) {
    verdict.value = 'right';
    score.value++;
    sound.hit();
    themeFx.celebrateAt('correct', quizRef.value?.$el?.querySelector?.('.pattern'));
  } else {
    verdict.value = 'wrong';
    wrongWords.value.push(q);
    sound.wrong();
    shake.value = true;
    setTimeout(() => (shake.value = false), 250);
  }
  speech.speak(q.term);
  // phones: focus stays in the field so the keyboard stays open (Enter = next)
  if (!touch) nextTick(() => nextRef.value?.focus());
}

function next() {
  if (index.value + 1 >= total.value) {
    finished.value = true;
    const r = recordScore(wordSetId.value, 'spell', score.value);
    best.value = r.best;
    isNewBest.value = r.isNew;
    achievements.record({ kind: 'spell', score: score.value, total: total.value });
    if (score.value === total.value) {
      sound.clear();
      themeFx.celebrate('clear');
    }
    else sound.combo();
    return;
  }
  index.value++;
  typed.value = '';
  verdict.value = null;
  nextTick(() => inputRef.value?.focus());
}

onMounted(async () => {
  music.setScene('game');
  await load();
  deal();
});
onBeforeUnmount(() => music.setScene('menu'));
</script>

<template>
  <main class="page">
    <NuxtLink :to="`/games/${wordSetId}`" class="back-link">◄ Chọn trò khác</NuxtLink>
    <p v-if="loading" class="status" role="status">Đang tải<span class="blink">_</span></p>
    <p v-else-if="error" class="alert" role="alert">{{ error }}</p>
    <template v-else>
      <h1 class="page-title">Điền chữ · {{ title }}</h1>

      <PixelPanel v-if="!total" tone="sunken"><p>Bài này chưa có từ nào.</p></PixelPanel>

      <PixelPanel v-else-if="finished" tone="accent" class="done" role="status">
        <p class="headline font-arcade" :class="{ perfect: score === total }">{{ score === total ? 'PERFECT!' : 'FINISH!' }}</p>
        <p class="big font-arcade">{{ score }}/{{ total }}</p>
        <p v-if="isNewBest" class="new font-arcade blink">NEW HIGH SCORE!</p>
        <p v-else-if="best !== null" class="muted">Kỷ lục trên máy này: {{ best }}/{{ total }}</p>
        <div v-if="wrongWords.length" class="wrong-list">
          <p>Các từ cần ôn lại:</p>
          <ul>
            <li v-for="w in wrongWords" :key="w.id"><strong>{{ w.term }}</strong>: {{ w.meaning }}</li>
          </ul>
        </div>
        <div class="actions">
          <PixelButton variant="primary" size="lg" @click="deal">▶ Chơi lại</PixelButton>
          <PixelButton :to="`/games/${wordSetId}`">Trò khác</PixelButton>
        </div>
      </PixelPanel>

      <PixelPanel v-else-if="current" ref="quizRef" class="quiz">
        <p class="count font-arcade">{{ index + 1 }}/{{ total }} <span class="score">★ {{ score }}</span></p>
        <p class="meaning">{{ current.meaning }}</p>
        <p class="pattern font-arcade" :aria-label="`Gợi ý: ${current.pattern.replaceAll('_', ' gạch ')}`">
          <span
            v-for="(ch, i) in [...current.pattern]"
            :key="`${index}-${i}`"
            class="tile px-surface"
            :class="{ gap: ch === '_', space: ch === ' ' }"
            aria-hidden="true"
            >{{ ch === '_' || ch === ' ' ? '' : ch }}</span
          >
        </p>

        <form class="answer" :class="{ shake }" @submit.prevent="verdict ? next() : submit()">
          <PixelInput
            ref="inputRef"
            v-model="typed"
            size="lg"
            class="field"
            autocomplete="off"
            autocapitalize="off"
            autocorrect="off"
            spellcheck="false"
            enterkeyhint="next"
            :readonly="!!verdict && !touch"
            aria-label="Gõ cả từ tiếng Anh"
            placeholder="Gõ cả từ..."
          />
          <PixelButton v-if="!verdict" type="submit" variant="primary" size="lg" @pointerdown.prevent>Kiểm tra</PixelButton>
          <PixelButton v-else ref="nextRef" type="submit" variant="info" size="lg" @pointerdown.prevent>{{ index + 1 >= total ? 'Xem kết quả' : 'Tiếp ►' }}</PixelButton>
        </form>

        <p v-if="verdict === 'right'" class="verdict right" role="status">Đúng rồi! <strong>{{ current.term }}</strong></p>
        <p v-else-if="verdict === 'wrong'" class="verdict wrong" role="status">Chưa đúng. Từ đúng là <strong>{{ current.term }}</strong></p>
      </PixelPanel>
    </template>
  </main>
</template>

<style scoped>
.quiz,
.done {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--sp-4);
  padding: var(--sp-8) var(--sp-4);
  text-align: center;
}
.count {
  align-self: stretch;
  display: flex;
  justify-content: space-between;
  color: var(--color-text-muted);
  font-size: var(--fs-arcade-sm);
}
.score {
  color: var(--color-highlight);
}
.meaning {
  font-size: var(--fs-xl);
  overflow-wrap: anywhere;
}
.pattern {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 4px;
}
.tile {
  display: grid;
  place-items: center;
  width: 36px;
  height: 44px;
  background: var(--color-surface);
  color: var(--color-text-on-surface);
  border: 2px solid var(--color-shadow);
  box-shadow: 2px 2px 0 var(--color-shadow);
  font-size: var(--fs-arcade-md);
  text-transform: uppercase;
}
.tile.gap {
  background: var(--color-surface-sunken);
  border: 2px dashed var(--color-highlight);
}
.tile.space {
  width: 16px;
  background: none;
  border: 0;
  box-shadow: none;
}
@media (max-width: 480px) {
  .tile {
    width: 26px;
    height: 34px;
    font-size: var(--fs-arcade-sm);
  }
}
.answer {
  display: flex;
  gap: var(--sp-2);
  width: min(100%, 520px);
}
.field {
  flex: 1;
}
@keyframes shake-x {
  25% {
    transform: translateX(-4px);
  }
  75% {
    transform: translateX(4px);
  }
}
@media (prefers-reduced-motion: no-preference) {
  .answer.shake {
    animation: shake-x 0.25s steps(4);
  }
}
.verdict {
  font-size: var(--fs-lg);
}
.verdict.right {
  color: var(--color-success);
}
.verdict.wrong {
  color: var(--color-warm);
}
.verdict strong {
  color: var(--color-highlight);
}
.headline {
  color: var(--color-info);
  font-size: var(--fs-arcade-lg);
  text-shadow: 3px 3px 0 var(--color-shadow);
}
.headline.perfect {
  color: var(--color-success);
}
.big {
  color: var(--color-highlight);
  font-size: var(--fs-arcade-xl);
}
.new {
  color: var(--color-highlight);
  font-size: var(--fs-arcade-sm);
}
.muted {
  color: var(--color-text-muted);
  font-size: var(--fs-sm);
}
.wrong-list {
  text-align: left;
}
.wrong-list ul {
  margin: var(--sp-2) 0 0;
  padding-left: var(--sp-6);
}
.wrong-list strong {
  color: var(--color-highlight);
}
.actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: var(--sp-3);
}
</style>
