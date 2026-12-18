<script setup lang="ts">
/**
 * Word chain (nối từ) against the computer: each word starts with the last
 * letter of the one before. Rules in utils/wordChain.ts; the word list is
 * loaded on demand (useWordList). Words from the chosen lesson score double.
 */
import { visibleFolders, visibleLessons } from '../../utils/folderAccess';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
  afterLookup,
  computerMove,
  costsHeart,
  DIFFICULTY_LABELS,
  lessonWordSet,
  longestWord,
  makeDictionary,
  newGame,
  normalizeWord,
  playWord,
  checkWord,
  rareFinish,
  rejectText,
  loadChainSeconds,
  saveChainSeconds,
  SECONDS_CHOICES,
  skippedText,
  timeOut,
  type ChainState,
  type ComputerWords,
  type Dictionary,
  type Difficulty,
} from '../../utils/wordChain';
import { loadWordList } from '../../composables/useWordList';
import { verifyWord } from '../../utils/dictionary';
import { browserStore } from '../../utils/localStore';

const route = useRoute();
const { listWordSets, getWordSetWithWords } = useWordSets();
const sound = useSound();
const music = useMusic();
const themeFx = useThemeFx();
const achievements = useAchievements();

const mode = ref<'cpu' | 'online'>(route.query.room ? 'online' : 'cpu');
/** online and in a room: the setup panel loses its frame, rules and tabs */
const onlineRoom = ref(false);
const inRoom = computed(() => mode.value === 'online' && onlineRoom.value);
const level = ref<Difficulty>('medium');
const seconds = ref<number>(loadChainSeconds(browserStore()));
watch(seconds, (s) => saveChainSeconds(browserStore(), s));
const lessonId = ref(typeof route.query.lesson === 'string' ? route.query.lesson : '');
const lessons = ref<Array<{ id: string; title: string; folderId?: string | null }>>([]);
const folders = ref<Array<{ id: string; title: string; order?: number | null }>>([]);
const { listFolders } = useFolders();

const phase = ref<'setup' | 'loading' | 'play' | 'over'>('setup');
const error = ref('');
const state = ref<ChainState>(newGame());
const typed = ref('');
const feedback = ref<{ ok: boolean; text: string } | null>(null);
const thinking = ref(false);
const shake = ref(false);
const picked = ref<string | null>(null);
const inputRef = ref<{ focus: () => void; commit: () => string } | null>(null);
const matchRef = ref<HTMLElement | null>(null);
/** a phrase is being looked up in the dictionary API */
const checking = ref(false);

let dict: Dictionary | null = null;
/** the computer's own (smaller) lists */
let cpuWords: ComputerWords | null = null;
let lessonSet = new Set<string>();
/** words and phrases an online dictionary found this game (see wordChain.ts) */
const verified = new Set<string>();
/** single words no dictionary has: refused without a heart, not looked up again */
const missing = new Set<string>();
const meanings = new Map<string, string>();
/** the lesson's parts of speech (round 11) */
const kinds = new Map<string, string>();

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
  else keepFocus();
}

/**
 * The answer field is rendered for the whole game and never disabled, so on
 * a phone the keyboard stays open between turns (a field focused from code,
 * outside a tap, does not open it again). The computer's turn only blocks
 * sending; the player may already type the next word.
 */
function keepFocus() {
  const input = matchRef.value?.querySelector('input');
  if (input && document.activeElement !== input) inputRef.value?.focus();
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

async function submit() {
  const raw = inputRef.value?.commit() ?? typed.value;
  if (!myTurn.value || !dict || !raw.trim() || checking.value) return;
  const word = normalizeWord(raw);
  // not in the word list or the lesson: ask the online dictionaries first (no heart at stake)
  if (checkWord(state.value, word, dict, new Set([...lessonSet, ...verified]), missing) === 'unverified') {
    checking.value = true;
    feedback.value = { ok: true, text: `Đang kiểm “${word}” trong từ điển…` };
    const verdict = await verifyWord(browserStore(), word).catch(() => 'error' as const);
    checking.value = false;
    if (afterLookup(word, verdict, verified, missing) === 'skip') {
      feedback.value = { ok: false, text: skippedText(word, verdict) };
      return;
    }
    if (!myTurn.value) return; // the clock ran out meanwhile
  }
  const r = playWord(state.value, word, dict, lessonSet, verified, missing);
  state.value = r.state;
  if (!r.ok) {
    feedback.value = { ok: false, text: rejectText(word, r.reason) };
    // not in any dictionary: no heart, the turn and the clock go on; keep the text to fix a typo
    if (!costsHeart(r.reason)) return;
    sound.wrong();
    shake.value = true;
    setTimeout(() => (shake.value = false), 250);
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
  if (!dict || !cpuWords) return;
  const move = computerMove(state.value, cpuWords, level.value, seconds.value);
  thinking.value = true;
  if (!move.word) return; // no word left in any list: the clock takes the heart
  aiTimer = setTimeout(() => {
    aiTimer = null;
    thinking.value = false;
    if (phase.value !== 'play' || state.value.turn !== 'B' || !dict) return;
    const r = playWord(state.value, move.word!, dict, lessonSet, verified, missing);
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
    const [full, common, basic] = await Promise.all([loadWordList('full'), loadWordList('common'), loadWordList('basic')]);
    lessonSet = new Set();
    meanings.clear();
    kinds.clear();
    if (lessonId.value) {
      const { words } = await getWordSetWithWords(lessonId.value, { offlineCopy: true });
      lessonSet = lessonWordSet(words.map((w) => w.term));
      for (const w of words) {
        meanings.set(normalizeWord(w.term), w.meaning);
        if (w.pos) kinds.set(normalizeWord(w.term), w.pos);
      }
    }
    dict = makeDictionary(full, lessonSet);
    cpuWords = { basic: makeDictionary(basic), common: makeDictionary(common), full: dict, lesson: [...lessonSet] };
    verified.clear();
    missing.clear();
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
  // the board fits the visible height: show all of it (the field sits at the bottom)
  void nextTick(() => matchRef.value?.scrollIntoView({ block: 'start' }));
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
    const { viewer, ready: viewerReady } = useLessonViewer();
    const [sets, f] = await Promise.all([listWordSets({ offlineCopy: true }), listFolders().catch(() => null), viewerReady()]);
    // round 9: class folders only for their classes (utils/folderAccess)
    lessons.value = visibleLessons(sets, f, viewer.value).map((x) => ({ id: x.id, title: x.title, folderId: x.folderId }));
    folders.value = visibleFolders(f ?? [], viewer.value);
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
    <PixelPanel v-if="phase === 'setup' || phase === 'loading'" class="setup" :tone="inRoom ? 'plain' : 'default'">
      <p v-if="!inRoom" class="rule">
        Từ sau bắt đầu bằng <strong>chữ cái cuối</strong> của từ trước: apple → email → lick → kick → knife → egg…
        Mỗi bên 3 tim; mất tim khi hết giờ, sai chữ đầu, dùng lại từ hoặc nhập sai quy cách. Từ chưa có trong từ điển thì không mất tim.
      </p>
      <div v-if="!inRoom" class="modes" role="tablist" aria-label="Chế độ">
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
            <LessonOptions :lessons="lessons" :folders="folders" />
          </select>
        </label>
        <PixelButton variant="success" size="lg" :disabled="phase === 'loading'" @click="start">{{ phase === 'loading' ? 'Đang tải từ điển…' : '▶ Bắt đầu' }}</PixelButton>
      </template>
      <ChainOnline v-else :lesson-id="lessonId" :lessons="lessons" :folders="folders" @update:lesson-id="(v: string) => (lessonId = v)" @room="(v: boolean) => (onlineRoom = v)" />
      <p v-if="error" class="alert" role="alert">{{ error }}</p>
    </PixelPanel>

    <!-- ===== play: score, chain (scrolls), answer field at the bottom; fits the visible height ===== -->
    <div v-else-if="phase === 'play'" ref="matchRef" class="match" data-fit-viewport>
      <ChainBoard class="match-board" :state="state" :names="names" me="A" fill @pick="(w) => (picked = w)" />
      <div class="turn">
        <div class="timer" role="timer" :aria-label="`Còn ${Math.ceil(timeLeft)} giây`">
          <span class="timer-fill" :class="{ urgent: timeLeft <= 4 }" :style="{ width: `${(timeLeft / seconds) * 100}%` }" />
        </div>
        <p class="status-line" :class="{ ok: !thinking && feedback?.ok, bad: !thinking && feedback && !feedback.ok }" role="status">
          <template v-if="thinking">Máy đang nghĩ<span class="blink">…</span></template>
          <template v-else-if="feedback">{{ feedback.ok ? '✓' : '✗' }} {{ feedback.text }}</template>
          <template v-else>Lượt của em!</template>
        </p>
        <form class="answer" :class="{ shake, waiting: !myTurn }" @submit.prevent="submit">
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
            :aria-disabled="!myTurn || undefined"
            aria-label="Gõ một từ hoặc cụm từ tiếng Anh"
            :placeholder="myTurn ? 'Gõ một từ hoặc cụm từ...' : 'Chờ máy...'"
          />
          <PixelButton type="submit" variant="primary" size="lg" :disabled="!myTurn || checking" @pointerdown.prevent>Nối!</PixelButton>
        </form>
      </div>
    </div>

    <!-- ===== over ===== -->
    <template v-else>
      <ChainBoard :state="state" :names="names" me="A" @pick="(w) => (picked = w)" />
      <PixelPanel tone="accent" class="over" role="status">
        <p class="over-head font-arcade" :class="{ win: state.winner === 'A' }">{{ state.winner === 'A' ? 'YOU WIN!' : 'GAME OVER' }}</p>
        <p>
          {{ state.winner === 'A' ? 'Em thắng máy' : 'Máy thắng' }} ở mức {{ DIFFICULTY_LABELS[level] }} ·
          chuỗi {{ state.chain.length }} từ · em được <strong>{{ state.scores.A }}</strong> điểm.
        </p>
        <div class="actions">
          <PixelButton variant="primary" size="lg" @click="start">▶ Chơi lại</PixelButton>
          <PixelButton @click="phase = 'setup'">Đổi cài đặt</PixelButton>
        </div>
      </PixelPanel>
      <ChainReview :key="state.turnNo" :chain="state.chain" :names="names" me="A" :meanings="meanings" :kinds="kinds" class="review" @pick="(w) => (picked = w)" />
    </template>

    <WordInfoDialog :word="picked" :meaning="picked ? meanings.get(normalizeWord(picked)) : null" :pos="picked ? kinds.get(normalizeWord(picked)) : null" @close="picked = null" />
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
/* the game: exactly the visible height (--vvh, keyboard excluded); the
   chain list takes what is left and scrolls, the field stays at the bottom */
.match {
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
  height: var(--vvh);
  padding: var(--sp-2) 0;
}
.match-board {
  flex: 1 1 auto;
}
.turn {
  flex: none;
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
}
.status-line {
  min-height: 1.2em;
  font-size: var(--fs-md);
  line-height: 1.1;
  text-align: center;
}
.status-line.ok {
  color: var(--color-success);
}
.status-line.bad {
  color: var(--color-warm);
}
.answer.waiting :deep(.px-input) {
  border-style: dashed;
}
.review {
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
