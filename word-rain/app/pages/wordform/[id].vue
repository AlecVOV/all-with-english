<script setup lang="ts">
/**
 * Word Form (round 11): "beauty (n) — vẻ đẹp → ? (adj)". One form of one word
 * per question (utils/wordForm.ts). Two levels: pick one of 4, or type it
 * (PixelInput, safe with phone keyboards). 3 hearts, a wrong answer costs
 * one. After each answer: the whole family (beauty (n) → beautiful (adj) →
 * beautifully (adv)), read aloud.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { FORM_SHORT, formLabel, isRightForm, loadFamilies, wordFormQuestions, type Families, type WordFormQuestion } from '../../utils/wordForm';
import { recordScore } from '../../utils/highScore';
import { isTouchDevice } from '../../utils/inputModel';

const HEARTS = 3;
const route = useRoute();
const wordSetId = computed(() => String(route.params.id));
const { title, words, loading, error, load } = useLessonWords(() => wordSetId.value);
const sound = useSound();
const music = useMusic();
const speech = useSpeech();
const achievements = useAchievements();
const themeFx = useThemeFx();
const touch = isTouchDevice();

const families = ref<Families | null>(null);
const level = ref<'choose' | 'type' | null>(null);
const questions = ref<WordFormQuestion[]>([]);
const index = ref(0);
const typed = ref('');
const verdict = ref<'right' | 'wrong' | null>(null);
const picked = ref<string | null>(null);
const score = ref(0);
const hearts = ref(HEARTS);
const finished = ref(false);
const best = ref<number | null>(null);
const isNewBest = ref(false);
const shake = ref(false);
const inputRef = ref<{ focus: () => void; commit: () => string } | null>(null);
const nextRef = ref<{ focus: () => void } | null>(null);

const current = computed(() => questions.value[index.value] ?? null);
const total = computed(() => questions.value.length);
/** how many questions the lesson can give (0: the game is hidden on the lesson page) */
const available = computed(() => wordFormQuestions(words.value, families.value, { max: 20, rand: () => 0.5 }).length);

function start(l: 'choose' | 'type') {
  level.value = l;
  questions.value = wordFormQuestions(words.value, families.value, { max: 10 });
  index.value = 0;
  score.value = 0;
  hearts.value = HEARTS;
  finished.value = false;
  isNewBest.value = false;
  reset();
}

function reset() {
  typed.value = '';
  verdict.value = null;
  picked.value = null;
  if (level.value === 'type') nextTick(() => inputRef.value?.focus());
}

function check(answer: string) {
  const q = current.value;
  if (!q || verdict.value || !answer.trim()) return;
  picked.value = answer;
  if (isRightForm(q, answer)) {
    verdict.value = 'right';
    score.value = score.value + 1;
    sound.hit();
    themeFx.celebrate('correct');
  } else {
    verdict.value = 'wrong';
    hearts.value = hearts.value - 1;
    sound.wrong();
    shake.value = true;
    setTimeout(() => (shake.value = false), 250);
  }
  // the right form, read aloud (the one typed when it was a right one)
  speech.speak(verdict.value === 'right' ? answer.trim() : q.shown);
  if (level.value === 'type' && !touch) nextTick(() => nextRef.value?.focus());
}

function submitTyped() {
  const answer = inputRef.value?.commit() ?? typed.value;
  if (verdict.value) next();
  else check(answer);
}

function finish() {
  finished.value = true;
  const r = recordScore(wordSetId.value, `wordform-${level.value}`, score.value);
  best.value = r.best;
  isNewBest.value = r.isNew;
  achievements.record({ kind: 'wordform', correct: score.value, total: total.value });
  if (score.value === total.value) {
    sound.clear();
    themeFx.celebrate('clear');
  } else sound.combo();
}

function next() {
  if (hearts.value <= 0 || index.value + 1 >= total.value) return finish();
  index.value = index.value + 1;
  reset();
}

onMounted(async () => {
  music.setScene('game');
  await load();
  families.value = await loadFamilies().catch(() => null);
});
onBeforeUnmount(() => music.setScene('menu'));
</script>

<template>
  <main class="page">
    <NuxtLink :to="`/games/${wordSetId}`" class="back-link">◄ Chọn trò khác</NuxtLink>
    <p v-if="loading" class="status" role="status">Đang tải<span class="blink">_</span></p>
    <p v-else-if="error" class="alert" role="alert">{{ error }}</p>
    <template v-else>
      <h1 class="page-title">Word Form · {{ title }}</h1>

      <PixelPanel v-if="!available" tone="sunken" class="empty">
        <p>Bài này chưa có cặp từ nào để biến đổi.</p>
        <p class="muted">Thêm loại từ cho các từ trong bài (ví dụ “beauty - noun - vẻ đẹp”) để mở Word Form.</p>
      </PixelPanel>

      <PixelPanel v-else-if="!level" class="setup">
        <p>Mỗi câu cho một từ và loại từ của nó, hỏi <strong>một</strong> dạng khác: <span class="font-arcade ex">beauty (n) → ? (adj)</span></p>
        <p class="muted">{{ available }} câu có thể hỏi trong bài này. Sai mất 1 tim, có {{ HEARTS }} tim.</p>
        <div class="actions">
          <PixelButton variant="primary" size="lg" @click="start('choose')">🅰 Chọn đáp án</PixelButton>
          <PixelButton variant="info" size="lg" @click="start('type')">⌨ Gõ đáp án</PixelButton>
        </div>
      </PixelPanel>

      <PixelPanel v-else-if="finished" tone="accent" class="done" role="status">
        <p class="headline font-arcade" :class="{ perfect: score === total }">{{ score === total ? 'PERFECT!' : hearts <= 0 ? 'GAME OVER' : 'FINISH!' }}</p>
        <p class="big font-arcade">{{ score }}/{{ total }}</p>
        <p v-if="isNewBest" class="new font-arcade blink">NEW HIGH SCORE!</p>
        <p v-else-if="best !== null" class="muted">Kỷ lục trên máy này: {{ best }}/{{ total }}</p>
        <div class="actions">
          <PixelButton variant="primary" size="lg" @click="start(level!)">▶ Chơi lại</PixelButton>
          <PixelButton @click="level = null">Đổi mức</PixelButton>
          <PixelButton :to="`/games/${wordSetId}`">Trò khác</PixelButton>
        </div>
      </PixelPanel>

      <PixelPanel v-else-if="current" class="quiz">
        <p class="count font-arcade">
          {{ index + 1 }}/{{ total }}
          <span class="hearts" :aria-label="`${hearts} tim`">{{ '♥'.repeat(Math.max(0, hearts)) }}<span class="lost">{{ '♥'.repeat(HEARTS - Math.max(0, hearts)) }}</span></span>
          <span class="score">★ {{ score }}</span>
        </p>
        <p class="ask">
          <span class="from font-arcade">{{ current.from.term }}</span>
          <span class="tag">({{ FORM_SHORT[current.from.pos] }})</span>
          <span v-if="current.from.meaning" class="meaning">— {{ current.from.meaning }}</span>
        </p>
        <p class="target">→ <span class="font-arcade q">?</span> <span class="tag big-tag">({{ FORM_SHORT[current.to] }}) {{ current.to }}</span></p>

        <div v-if="level === 'choose'" class="options" :class="{ shake }">
          <PixelButton
            v-for="o in current.options"
            :key="o"
            size="lg"
            :variant="verdict && current.answers.includes(o) ? 'success' : verdict && picked === o ? 'danger' : 'secondary'"
            :disabled="!!verdict"
            @click="check(o)"
            ><span class="opt-wrap"><span v-fit-text="{ min: 14 }" class="opt">{{ o }}</span></span></PixelButton
          >
        </div>
        <form v-else class="answer" :class="{ shake }" @submit.prevent="submitTyped">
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
            :aria-label="`Gõ dạng ${current.to} của ${current.from.term}`"
            placeholder="Gõ từ..."
          />
          <PixelButton v-if="!verdict" type="submit" variant="primary" size="lg" @pointerdown.prevent>Kiểm tra</PixelButton>
          <PixelButton v-else ref="nextRef" type="submit" variant="info" size="lg" @pointerdown.prevent>{{ hearts <= 0 || index + 1 >= total ? 'Xem kết quả' : 'Tiếp ►' }}</PixelButton>
        </form>

        <template v-if="verdict">
          <p v-if="verdict === 'right'" class="verdict right" role="status">Đúng rồi!<template v-if="current.answers.length > 1"> (cũng đúng: {{ current.answers.filter((a) => a !== picked?.trim().toLowerCase()).join(', ') }})</template></p>
          <p v-else class="verdict wrong" role="status">Chưa đúng. Đáp án: <strong>{{ current.answers.join(' / ') }}</strong></p>
          <p class="chain px-sunken" aria-label="Họ từ">
            <template v-for="(w, i) in current.chain" :key="w.term + w.pos">
              <span v-if="i" class="arrow" aria-hidden="true">→</span>
              <span class="link" :class="{ hit: current.answers.includes(w.term) && w.pos === current.to }">{{ formLabel(w) }}</span>
            </template>
          </p>
          <PixelButton v-if="level === 'choose'" ref="nextRef" variant="info" size="lg" @click="next">{{ hearts <= 0 || index + 1 >= total ? 'Xem kết quả' : 'Tiếp ►' }}</PixelButton>
        </template>
      </PixelPanel>
    </template>
  </main>
</template>

<style scoped>
.setup,
.quiz,
.done,
.empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--sp-4);
  padding: var(--sp-8) var(--sp-4);
  text-align: center;
}
.ex {
  color: var(--color-highlight);
  font-size: var(--fs-arcade-sm);
}
.count {
  align-self: stretch;
  display: flex;
  justify-content: space-between;
  color: var(--color-text-muted);
  font-size: var(--fs-arcade-sm);
}
.hearts {
  color: var(--color-danger);
  letter-spacing: 2px;
}
.hearts .lost {
  color: var(--color-border-dim);
}
.score {
  color: var(--color-highlight);
}
.ask {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: center;
  gap: var(--sp-2);
  font-size: var(--fs-xl);
}
.from {
  color: var(--color-highlight);
  font-size: var(--fs-arcade-md);
}
.tag {
  color: var(--color-info);
}
.meaning {
  color: var(--color-text-muted);
  font-size: var(--fs-lg);
}
.target {
  font-size: var(--fs-xl);
}
.q {
  color: var(--color-warm);
  font-size: var(--fs-arcade-lg);
}
.big-tag {
  font-size: var(--fs-lg);
}
.options {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--sp-3);
  width: min(100%, 560px);
}
/* a long word ("internationalization") shrinks to its button, never past it */
.options > * {
  min-width: 0;
}
.opt-wrap {
  min-width: 0;
  max-width: 100%;
  flex: 1 1 auto;
}
.opt {
  display: block;
  white-space: nowrap;
}
@media (max-width: 480px) {
  .options {
    grid-template-columns: 1fr;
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
  .shake {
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
.chain {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: var(--sp-1) var(--sp-2);
  padding: var(--sp-2) var(--sp-3);
  background: var(--color-surface-sunken);
  border: 2px solid var(--color-border-dim);
}
.chain .arrow {
  color: var(--color-text-muted);
}
.chain .link.hit {
  color: var(--color-highlight);
  text-decoration: underline;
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
.actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: var(--sp-3);
}
</style>
