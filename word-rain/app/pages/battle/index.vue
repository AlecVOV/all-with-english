<script setup lang="ts">
/**
 * Live class battle, the student's phone: join with the room code and a name,
 * then answer each question (one try) while the teacher's screen shows the
 * boss. The answer is checked against a hash; the English word is never sent
 * to this device.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { Battle, BattlePlayer } from '../../composables/useBattle';
import { loadProfile } from '../../composables/useGameResults';
import { answerHash, answerPoints, parseQuestions, rankOf, totalHits } from '../../utils/battle';

const route = useRoute();
const api = useBattle();
const sound = useSound();
const music = useMusic();

const SESSION_KEY = 'wordrain:battle';
const code = ref(typeof route.query.code === 'string' ? route.query.code : '');
const name = ref(loadProfile().name);
const busy = ref(false);
const error = ref('');

const battle = ref<Battle | null>(null);
const me = ref<BattlePlayer | null>(null);
const typed = ref('');
const inputRef = ref<{ focus: () => void } | null>(null);
/** the result of my answer to the current question */
const verdict = ref<{ index: number; correct: boolean; points: number } | null>(null);
const standing = ref<{ rank: number; of: number; hits: number } | null>(null);
let stop: (() => void) | null = null;

const questions = computed(() => parseQuestions(battle.value?.questions));
const status = computed(() => battle.value?.status ?? null);
const index = computed(() => battle.value?.questionIndex ?? 0);
const current = computed(() => questions.value[index.value] ?? null);
const answeredThis = computed(() => (me.value?.answeredIndex ?? -1) >= index.value);

// ---------- local countdown, from when this device saw the question ----------

const timeLeft = ref(0);
let clock: ReturnType<typeof setInterval> | null = null;
let clockFor = -1;
function startClock() {
  if (clockFor === index.value) return;
  clockFor = index.value;
  if (clock) clearInterval(clock);
  const seconds = battle.value?.seconds ?? 20;
  const end = Date.now() + seconds * 1000;
  timeLeft.value = seconds;
  clock = setInterval(() => {
    timeLeft.value = Math.max(0, (end - Date.now()) / 1000);
    if (timeLeft.value === 0 && clock) clearInterval(clock);
  }, 200);
}

watch([status, index], ([s]) => {
  if (s === 'question') {
    if (verdict.value?.index !== index.value) verdict.value = null;
    typed.value = '';
    startClock();
    music.setScene('boss');
    nextTick(() => inputRef.value?.focus());
  } else music.setScene('menu');
  if (s === 'reveal' || s === 'ended') void loadStanding();
});

async function loadStanding() {
  if (!battle.value || !me.value) return;
  try {
    const list = await api.listPlayers(battle.value.id);
    standing.value = { rank: rankOf(list, me.value.id), of: list.length, hits: totalHits(list) };
  } catch {
    // the teacher's screen has the ranking anyway
  }
}

// ---------- joining ----------

function follow(b: Battle) {
  battle.value = b;
  stop?.();
  stop = api.watchBattle(b.id, (fresh) => (battle.value = fresh));
}

async function join() {
  if (busy.value) return;
  error.value = '';
  if (!name.value.trim()) {
    error.value = 'Nhập tên của em.';
    return;
  }
  busy.value = true;
  try {
    const b = await api.findBattleByCode(code.value);
    if (!b) throw new Error('Không tìm thấy phòng với mã này, hoặc trận đã kết thúc.');
    me.value = await api.joinBattle(b.id, name.value);
    sessionStorage.setItem(SESSION_KEY, JSON.stringify({ battleId: b.id, player: me.value }));
    sound.coin();
    follow(b);
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}

// ---------- answering (one try per question) ----------

async function answer() {
  const q = current.value;
  if (!q || !me.value || !battle.value || answeredThis.value || !typed.value.trim() || timeLeft.value <= 0) return;
  const correct = (await answerHash(battle.value.id, typed.value)) === q.hash;
  const points = correct ? answerPoints(timeLeft.value, battle.value.seconds) : 0;
  const next = {
    id: me.value.id,
    score: me.value.score + points,
    hits: me.value.hits + (correct ? 1 : 0),
    answeredIndex: index.value,
    lastCorrect: correct,
    lastPoints: points,
  };
  me.value = { ...me.value, ...next };
  verdict.value = { index: index.value, correct, points };
  if (correct) {
    sound.shoot();
    setTimeout(() => sound.bossHit(), 150);
  } else sound.wrong();
  sessionStorage.setItem(SESSION_KEY, JSON.stringify({ battleId: battle.value.id, player: me.value }));
  try {
    await api.saveAnswer(next);
  } catch {
    error.value = 'Chưa gửi được câu trả lời (mạng?). Điểm của em vẫn được giữ trên máy này.';
  }
}

function leave() {
  stop?.();
  sessionStorage.removeItem(SESSION_KEY);
  battle.value = null;
  me.value = null;
  verdict.value = null;
  standing.value = null;
}

onMounted(async () => {
  // back after a reload: same battle, same player
  try {
    const saved = JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? 'null') as { battleId: string; player: BattlePlayer } | null;
    if (saved) {
      const b = await api.getBattle(saved.battleId);
      if (b && b.status !== 'ended') {
        me.value = saved.player;
        follow(b);
      } else sessionStorage.removeItem(SESSION_KEY);
    }
  } catch {
    // start fresh
  }
});
onBeforeUnmount(() => {
  stop?.();
  if (clock) clearInterval(clock);
  music.setScene('menu');
});
</script>

<template>
  <main class="page battle">
    <NuxtLink to="/" class="back-link">◄ Danh sách bài học</NuxtLink>

    <!-- ===== join ===== -->
    <PixelPanel v-if="!battle" tone="accent" class="card">
      <h1 class="title font-arcade">BATTLE!</h1>
      <p class="sub">Thi đấu cả lớp: nhập mã phòng trên màn hình của thầy cô.</p>
      <form class="join" @submit.prevent="join">
        <PixelInput v-model="code" label="Mã phòng" size="lg" maxlength="8" autocapitalize="characters" autocomplete="off" class="code-input" />
        <PixelInput v-model="name" label="Tên của em" size="lg" maxlength="40" autocomplete="nickname" />
        <PixelButton type="submit" variant="primary" size="lg" :disabled="busy">{{ busy ? 'Đang vào…' : '⚔ Vào phòng' }}</PixelButton>
      </form>
    </PixelPanel>

    <!-- ===== lobby ===== -->
    <PixelPanel v-else-if="status === 'lobby'" tone="accent" class="card">
      <p class="title font-arcade blink">READY?</p>
      <p class="big">Em đã vào phòng, <strong>{{ me?.name }}</strong>!</p>
      <p class="sub">Nhìn lên màn hình. Thầy cô bấm bắt đầu là có câu hỏi.</p>
    </PixelPanel>

    <!-- ===== question ===== -->
    <PixelPanel v-else-if="status === 'question' && current" class="card q">
      <div class="q-top">
        <span class="font-arcade muted">Q{{ index + 1 }}/{{ battle.questionCount }}</span>
        <span class="font-arcade score">★ {{ me?.score ?? 0 }}</span>
      </div>
      <div class="timer" role="timer" :aria-label="`Còn ${Math.ceil(timeLeft)} giây`">
        <span class="timer-fill" :class="{ urgent: timeLeft <= 5 }" :style="{ width: `${(timeLeft / battle.seconds) * 100}%` }" />
      </div>
      <p class="meaning">{{ current.meaning }}</p>
      <p class="pattern font-arcade" aria-hidden="true">
        <span v-for="(ch, i) in [...current.pattern]" :key="`${index}-${i}`" class="tile px-surface" :class="{ gap: ch === '_', space: ch === ' ' }">{{ ch === '_' || ch === ' ' ? '' : ch }}</span>
      </p>

      <template v-if="verdict && verdict.index === index">
        <p v-if="verdict.correct" class="verdict ok" role="status">ĐÚNG! <span class="font-arcade">+{{ verdict.points }}</span></p>
        <p v-else class="verdict no" role="status">Sai rồi, chờ đáp án trên màn hình nhé.</p>
      </template>
      <p v-else-if="answeredThis" class="verdict" role="status">Đã trả lời câu này.</p>
      <p v-else-if="timeLeft <= 0" class="verdict no" role="status">Hết giờ!</p>
      <form v-else class="answer" @submit.prevent="answer">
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
          aria-label="Gõ từ tiếng Anh"
          placeholder="Gõ từ tiếng Anh..."
        />
        <PixelButton type="submit" variant="primary" size="lg">Bắn!</PixelButton>
      </form>
      <p class="muted small">Mỗi câu chỉ được trả lời một lần. Càng nhanh càng nhiều điểm.</p>
    </PixelPanel>

    <!-- ===== reveal / ended ===== -->
    <PixelPanel v-else tone="accent" class="card">
      <template v-if="status === 'ended'">
        <p class="title font-arcade">GAME OVER</p>
        <p v-if="standing" class="big">Em đứng hạng <strong class="font-arcade">{{ standing.rank }}</strong>/{{ standing.of }}</p>
        <p class="big">Điểm: <strong class="font-arcade">{{ me?.score ?? 0 }}</strong> · đúng {{ me?.hits ?? 0 }}/{{ battle.questionCount }} câu</p>
        <p v-if="standing && battle.bossHp" class="sub">{{ standing.hits >= battle.bossHp ? 'Cả lớp đã hạ được boss!' : 'Boss đã trốn thoát, lần sau cố lên!' }}</p>
        <PixelButton variant="primary" @click="leave">Xong</PixelButton>
      </template>
      <template v-else>
        <p class="title font-arcade">{{ verdict?.index === index && verdict.correct ? 'NICE!' : 'LOOK UP!' }}</p>
        <p class="sub">Đáp án đang hiện trên màn hình của thầy cô.</p>
        <p v-if="standing" class="big">Hạng hiện tại: <strong class="font-arcade">{{ standing.rank }}</strong>/{{ standing.of }} · ★ {{ me?.score ?? 0 }}</p>
        <p class="sub">Chờ câu tiếp<span class="blink">_</span></p>
      </template>
    </PixelPanel>

    <p v-if="error" class="alert" role="alert">{{ error }}</p>
  </main>
</template>

<style scoped>
.card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--sp-4);
  padding: var(--sp-8) var(--sp-4);
  text-align: center;
}
.title {
  color: var(--color-highlight);
  font-size: var(--fs-arcade-xl);
  text-shadow: 4px 4px 0 var(--color-shadow);
}
.sub,
.muted {
  color: var(--color-text-muted);
}
.small {
  font-size: var(--fs-sm);
}
.big {
  font-size: var(--fs-lg);
}
.big strong {
  color: var(--color-highlight);
}
.join {
  display: flex;
  flex-direction: column;
  gap: var(--sp-4);
  width: min(100%, 360px);
  text-align: left;
}
.code-input :deep(input) {
  font-family: var(--font-arcade);
  letter-spacing: 6px;
  text-transform: uppercase;
}
.q-top {
  display: flex;
  justify-content: space-between;
  align-self: stretch;
  font-size: var(--fs-arcade-sm);
}
.score {
  color: var(--color-highlight);
}
.timer {
  align-self: stretch;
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
  background: var(--color-fill-danger);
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
  width: 30px;
  height: 38px;
  background: var(--color-surface);
  color: var(--color-text-on-surface);
  border: 2px solid var(--color-shadow);
  font-size: var(--fs-arcade-sm);
  text-transform: uppercase;
}
.tile.gap {
  background: var(--color-surface-sunken);
  border: 2px dashed var(--color-highlight);
}
.tile.space {
  width: 12px;
  background: none;
  border: 0;
}
.answer {
  display: flex;
  gap: var(--sp-2);
  align-self: stretch;
}
.answer-input {
  flex: 1;
}
.verdict {
  font-size: var(--fs-lg);
}
.verdict.ok {
  color: var(--color-success);
}
.verdict.ok .font-arcade {
  color: var(--color-highlight);
}
.verdict.no {
  color: var(--color-warm);
}
</style>
