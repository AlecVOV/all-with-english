<script setup lang="ts">
/**
 * Word chain (nối từ) against the computer: each word starts with the last
 * letter of the one before. Rules in utils/wordChain.ts; the word list is
 * loaded on demand (useWordList). Words from the chosen lesson score double.
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import {
  computerMove,
  DEFAULT_SECONDS,
  DIFFICULTY_LABELS,
  INVALID_TEXT,
  lessonWordSet,
  longestWord,
  makeDictionary,
  newGame,
  playWord,
  rareFinish,
  SECONDS_CHOICES,
  timeOut,
  type ChainState,
  type Dictionary,
  type Difficulty,
} from '../../utils/wordChain';
import { loadWordList } from '../../composables/useWordList';

const route = useRoute();
const { listWordSets, getWordSetWithWords } = useWordSets();
const sound = useSound();
const music = useMusic();
const themeFx = useThemeFx();
const achievements = useAchievements();

const mode = ref<'cpu' | 'online'>(route.query.room ? 'online' : 'cpu');
const level = ref<Difficulty>('medium');
const seconds = ref<number>(DEFAULT_SECONDS);
const lessonId = ref(typeof route.query.lesson === 'string' ? route.query.lesson : '');
const lessons = ref<Array<{ id: string; title: string }>>([]);

const phase = ref<'setup' | 'loading' | 'play' | 'over'>('setup');
const error = ref('');
const state = ref<ChainState>(newGame());
const typed = ref('');
const feedback = ref<{ ok: boolean; text: string } | null>(null);
const thinking = ref(false);
const shake = ref(false);
const picked = ref<string | null>(null);
const inputRef = ref<{ focus: () => void } | null>(null);

let dict: Dictionary | null = null;
let lessonSet = new Set<string>();
const meanings = new Map<string, string>();

const names = computed(() => ({ A: 'Em', B: `Máy (${DIFFICULTY_LABELS[level.value]})` }));
const myTurn = computed(() => phase.value === 'play' && state.value.turn === 'A' && !state.value.winner);

// ---------- turn clock ----------

const timeLeft = ref(0);
let deadline = 0;
let clock: ReturnType<typeof setInterval> | null = null;
let aiTimer: ReturnType<typeof setTimeout> | null = null;

function startTurn() {
  deadline = Date.now() + seconds.value * 1000;
  timeLeft.value = seconds.value;
  if (state.value.turn === 'B') computerTurn();
  else setTimeout(() => inputRef.value?.focus(), 50);
}

function tick() {
  if (phase.value !== 'play') return;
  timeLeft.value = Math.max(0, (deadline - Date.now()) / 1000);
  if (timeLeft.value > 0) return;
  if (aiTimer) clearTimeout(aiTimer);
  aiTimer = null;
  thinking.value = false;
  const who = state.value.turn;
  state.value = timeOut(state.value);
  sound.miss();
  feedback.value = { ok: false, text: who === 'A' ? 'Hết giờ! Em mất 1 tim.' : 'Máy hết giờ, mất 1 tim!' };
  afterMove();
}

function afterMove() {
  if (state.value.winner) return finish();
  startTurn();
}

// ---------- moves ----------

function submit() {
  if (!myTurn.value || !dict || !typed.value.trim()) return;
  const r = playWord(state.value, typed.value, dict, lessonSet);
  state.value = r.state;
  if (!r.ok) {
    sound.wrong();
    shake.value = true;
    setTimeout(() => (shake.value = false), 250);
    feedback.value = { ok: false, text: `“${typed.value.trim()}”: ${INVALID_TEXT[r.reason]}. Mất 1 tim.` };
    typed.value = '';
    if (state.value.winner) finish();
    return;
  }
  sound.hit();
  themeFx.celebrate('correct');
  feedback.value = { ok: true, text: r.entry.lesson ? `Từ bài học! +${r.entry.points}` : `+${r.entry.points}` };
  typed.value = '';
  afterMove();
}

function computerTurn() {
  if (!dict) return;
  const move = computerMove(state.value, dict, level.value, seconds.value);
  thinking.value = true;
  if (!move.word) return; // it never answers: the clock takes the heart
  aiTimer = setTimeout(() => {
    aiTimer = null;
    thinking.value = false;
    if (phase.value !== 'play' || state.value.turn !== 'B' || !dict) return;
    const r = playWord(state.value, move.word!, dict, lessonSet);
    state.value = r.state;
    sound.key();
    afterMove();
  }, move.thinkMs);
}

// ---------- game ----------

async function start() {
  error.value = '';
  phase.value = 'loading';
  try {
    const list = await loadWordList();
    lessonSet = new Set();
    meanings.clear();
    if (lessonId.value) {
      const { words } = await getWordSetWithWords(lessonId.value, { offlineCopy: true });
      lessonSet = lessonWordSet(words.map((w) => w.term));
      for (const w of words) meanings.set(w.term.trim().toLowerCase(), w.meaning);
    }
    dict = makeDictionary(list, lessonSet);
  } catch (e) {
    error.value = `Không tải được từ điển (${(e as Error).message}).`;
    phase.value = 'setup';
    return;
  }
  state.value = newGame('A');
  feedback.value = null;
  typed.value = '';
  phase.value = 'play';
  music.setScene('game');
  sound.start();
  if (clock) clearInterval(clock);
  clock = setInterval(tick, 200);
  startTurn();
}

function finish() {
  phase.value = 'over';
  thinking.value = false;
  if (clock) clearInterval(clock);
  if (aiTimer) clearTimeout(aiTimer);
  music.setScene('menu');
  const won = state.value.winner === 'A';
  if (won) {
    sound.clear();
    themeFx.celebrate('clear');
  } else sound.bossLose();
  achievements.record({
    kind: 'chain',
    mode: 'cpu',
    difficulty: level.value,
    won,
    chainLength: state.value.chain.length,
    longestWord: longestWord(state.value, 'A'),
    rareFinish: won && rareFinish(state.value),
  });
}

onMounted(async () => {
  try {
    lessons.value = (await listWordSets({ offlineCopy: true })).map((x) => ({ id: x.id, title: x.title }));
  } catch {
    // playing without a lesson still works
  }
});
onBeforeUnmount(() => {
  if (clock) clearInterval(clock);
  if (aiTimer) clearTimeout(aiTimer);
  music.setScene('menu');
});
</script>

<template>
  <main class="page">
    <NuxtLink :to="lessonId ? `/games/${lessonId}` : '/'" class="back-link">◄ {{ lessonId ? 'Chọn trò khác' : 'Danh sách bài học' }}</NuxtLink>
    <h1 class="page-title">Nối từ</h1>

    <!-- ===== setup ===== -->
    <PixelPanel v-if="phase === 'setup' || phase === 'loading'" class="setup">
      <p class="rule">
        Từ sau bắt đầu bằng <strong>chữ cái cuối</strong> của từ trước: apple → email → lick → kick → knife → egg…
        Mỗi bên 3 tim; mất tim khi hết giờ hoặc nhập từ không hợp lệ.
      </p>
      <div class="modes" role="tablist" aria-label="Chế độ">
        <PixelButton role="tab" :aria-selected="mode === 'cpu'" :variant="mode === 'cpu' ? 'info' : 'secondary'" @click="mode = 'cpu'">🤖 Đấu với máy</PixelButton>
        <PixelButton role="tab" :aria-selected="mode === 'online'" :variant="mode === 'online' ? 'info' : 'secondary'" @click="mode = 'online'">⚔ PK online</PixelButton>
      </div>

      <template v-if="mode === 'cpu'">
        <fieldset class="group">
          <legend>Máy chơi</legend>
          <PixelButton v-for="(label, l) in DIFFICULTY_LABELS" :key="l" :variant="level === l ? 'primary' : 'secondary'" :aria-pressed="level === l" @click="level = l as Difficulty">{{ label }}</PixelButton>
        </fieldset>
        <fieldset class="group">
          <legend>Mỗi lượt</legend>
          <PixelButton v-for="s in SECONDS_CHOICES" :key="s" :variant="seconds === s ? 'primary' : 'secondary'" :aria-pressed="seconds === s" @click="seconds = s">{{ s }} giây</PixelButton>
        </fieldset>
        <label class="field">
          <span>Bài học (từ trong bài được ×2 điểm)</span>
          <select v-model="lessonId" class="px-select px-sunken">
            <option value="">Không chọn bài</option>
            <option v-for="l in lessons" :key="l.id" :value="l.id">{{ l.title }}</option>
          </select>
        </label>
        <PixelButton variant="success" size="lg" :disabled="phase === 'loading'" @click="start">{{ phase === 'loading' ? 'Đang tải từ điển…' : '▶ Bắt đầu' }}</PixelButton>
      </template>
      <ChainOnline v-else :lesson-id="lessonId" :lessons="lessons" @update:lesson-id="(v: string) => (lessonId = v)" />
      <p v-if="error" class="alert" role="alert">{{ error }}</p>
    </PixelPanel>

    <!-- ===== play / over ===== -->
    <template v-else>
      <ChainBoard :state="state" :names="names" me="A" @pick="(w) => (picked = w)" />

      <div v-if="phase === 'play'" class="turn">
        <div class="timer" role="timer" :aria-label="`Còn ${Math.ceil(timeLeft)} giây`">
          <span class="timer-fill" :class="{ urgent: timeLeft <= 4 }" :style="{ width: `${(timeLeft / seconds) * 100}%` }" />
        </div>
        <p v-if="thinking" class="thinking" role="status">Máy đang nghĩ<span class="blink">…</span></p>
        <form v-else class="answer" :class="{ shake }" @submit.prevent="submit">
          <PixelInput
            ref="inputRef"
            v-model="typed"
            size="lg"
            class="answer-input"
            autocomplete="off"
            autocapitalize="off"
            autocorrect="off"
            spellcheck="false"
            enterkeyhint="send"
            :disabled="!myTurn"
            aria-label="Gõ một từ tiếng Anh"
            placeholder="Gõ một từ tiếng Anh..."
          />
          <PixelButton type="submit" variant="primary" size="lg" :disabled="!myTurn">Nối!</PixelButton>
        </form>
        <p v-if="feedback" class="feedback" :class="{ ok: feedback.ok }" role="status">{{ feedback.ok ? '✓' : '✗' }} {{ feedback.text }}</p>
      </div>

      <PixelPanel v-else tone="accent" class="over" role="status">
        <p class="over-head font-arcade" :class="{ win: state.winner === 'A' }">{{ state.winner === 'A' ? 'YOU WIN!' : 'GAME OVER' }}</p>
        <p>
          {{ state.winner === 'A' ? 'Em thắng máy' : 'Máy thắng' }} ở mức {{ DIFFICULTY_LABELS[level] }} ·
          chuỗi {{ state.chain.length }} từ · em được <strong>{{ state.scores.A }}</strong> điểm.
        </p>
        <p class="muted">Bấm vào một từ trong chuỗi để xem nghĩa và nghe phát âm.</p>
        <div class="actions">
          <PixelButton variant="primary" size="lg" @click="start">▶ Chơi lại</PixelButton>
          <PixelButton @click="phase = 'setup'">Đổi cài đặt</PixelButton>
        </div>
      </PixelPanel>
    </template>

    <WordInfoDialog :word="picked" :meaning="picked ? meanings.get(picked) : null" @close="picked = null" />
  </main>
</template>

<style scoped>
.setup {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--sp-4);
}
.rule {
  color: var(--color-text-muted);
}
.modes,
.group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-2);
  margin: 0;
  padding: 0;
  border: 0;
}
.group legend {
  margin-bottom: var(--sp-2);
  font-size: var(--fs-md);
}
.field {
  display: flex;
  flex-direction: column;
  gap: var(--sp-1);
  font-size: var(--fs-sm);
}
.px-select {
  min-height: 48px;
  min-width: 260px;
  padding: 0 var(--sp-2);
  background: var(--color-surface-sunken);
  color: var(--color-text);
  border: var(--border) solid var(--color-border-dim);
  font: inherit;
  font-size: var(--fs-md);
}
.turn {
  display: flex;
  flex-direction: column;
  gap: var(--sp-3);
  margin-top: var(--sp-4);
}
.timer {
  height: 16px;
  padding: 2px;
  background: var(--color-shadow);
  border: 2px solid var(--color-border-dim);
}
.timer-fill {
  display: block;
  height: 100%;
  background: var(--color-fill-success);
}
.timer-fill.urgent {
  background: var(--color-bar-danger);
}
.thinking {
  min-height: 56px;
  font-size: var(--fs-lg);
  text-align: center;
}
.answer {
  display: flex;
  gap: var(--sp-2);
}
.answer-input {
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
.feedback {
  color: var(--color-warm);
  font-size: var(--fs-md);
}
.feedback.ok {
  color: var(--color-success);
}
.over {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--sp-3);
  margin-top: var(--sp-4);
  text-align: center;
}
.over-head {
  color: var(--color-warm);
  font-size: var(--fs-arcade-lg);
  text-shadow: 3px 3px 0 var(--color-shadow);
}
.over-head.win {
  color: var(--color-success);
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
