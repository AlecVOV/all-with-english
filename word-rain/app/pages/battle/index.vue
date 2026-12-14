<script setup lang="ts">
/**
 * Live class battle, the student's phone: join with the room code and a name,
 * then answer each question (one try) while the class's shared boss loses
 * health. The answer is checked against a hash; the English word is never
 * sent to this device. At the end: the winner, the podium and the boss's fate.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { revealReadDelay, type Battle, type BattlePlayer } from '../../composables/useBattle';
import { loadProfile } from '../../composables/useGameResults';
import { bossKindFor } from '../../composables/useBoss';
import { answerPoints, battleNeedsUpdate, checkAnswer, parseQuestions, rankOf, rankPlayers, totalHits } from '../../utils/battle';

const route = useRoute();
const api = useBattle();
const sound = useSound();
const music = useMusic();
const themeFx = useThemeFx();
const achievements = useAchievements();

const SESSION_KEY = 'wordrain:battle';
const code = ref(typeof route.query.code === 'string' ? route.query.code : '');
const name = ref(loadProfile().name);
const busy = ref(false);
const error = ref('');

const battle = ref<Battle | null>(null);
const me = ref<BattlePlayer | null>(null);
/** every player of the battle (shared boss health, ranking), as read at the last reveal */
const players = ref<BattlePlayer[]>([]);
/** the result of my answer to the current question */
const verdict = ref<{ index: number; correct: boolean; points: number } | null>(null);
const sending = ref(false);
const hurt = ref(false);
/** my correct answer took the boss's last health */
const finalBlow = ref(false);
let stopBattle: (() => void) | null = null;
let playersTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * (audit 2) This phone does not follow every classmate's answer live: it
 * reads the players once per question, a moment after the reveal (and at the
 * end), so the boss's health and the ranking move then. Its own answer shows
 * at once (me). The host's screen still follows answers live.
 */
function readPlayersSoon() {
  const id = battle.value?.id;
  if (!id) return;
  if (playersTimer) clearTimeout(playersTimer);
  playersTimer = setTimeout(() => {
    playersTimer = null;
    api
      .listPlayers(id)
      .then((list) => {
        if (battle.value?.id === id) players.value = list;
      })
      .catch(() => {})
      // the end screen's podium and badges wait for this last read (or its failure)
      .finally(() => {
        if (battle.value?.id === id && status.value === 'ended') recordBattle();
      });
  }, revealReadDelay());
}
function stopReading() {
  if (playersTimer) clearTimeout(playersTimer);
  playersTimer = null;
}

const needsUpdate = computed(() => !!battle.value && battleNeedsUpdate(battle.value.questions));
const questions = computed(() => parseQuestions(battle.value?.questions));
const status = computed(() => battle.value?.status ?? null);
const index = computed(() => battle.value?.questionIndex ?? 0);
const current = computed(() => questions.value[index.value] ?? null);
const answeredThis = computed(() => (me.value?.answeredIndex ?? -1) >= index.value);
const bossKind = computed(() => bossKindFor([{ id: battle.value?.wordSetId ?? '', term: '', meaning: '' }]));
/** my own row may be ahead of the list (answered a moment ago) */
const allPlayers = computed(() => (me.value ? [...players.value.filter((p) => p.id !== me.value!.id), me.value] : players.value));
const hits = computed(() => totalHits(allPlayers.value));
const hpMax = computed(() => battle.value?.bossHp ?? 1);
const hpLeft = computed(() => Math.max(0, hpMax.value - hits.value));
const ranked = computed(() => rankPlayers(allPlayers.value));
const myRank = computed(() => (me.value ? rankOf(allPlayers.value, me.value.id) : 0));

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
    startClock();
    music.setScene('boss');
  } else music.setScene('menu');
  if (s === 'reveal' || s === 'ended') readPlayersSoon();
});


// ---------- joining ----------

function follow(b: Battle) {
  battle.value = b;
  stopBattle?.();
  stopReading();
  stopBattle = api.watchBattle(b.id, (fresh) => (battle.value = fresh));
  // who is in the room so far (a reload in the middle of a battle: the ranking)
  readPlayersSoon();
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

/** The app is older than this battle: get the new one past the offline cache. */
async function updateApp() {
  try {
    const regs = (await navigator.serviceWorker?.getRegistrations()) ?? [];
    await Promise.all(regs.map((r) => r.update().catch(() => {})));
    const names = (await caches?.keys()) ?? [];
    await Promise.all(names.map((n) => caches.delete(n)));
  } catch {
    // reload anyway
  }
  location.reload();
}

// ---------- answering (one try per question) ----------

async function answer(value: string | boolean) {
  const q = current.value;
  if (!q || !me.value || !battle.value || answeredThis.value || sending.value || timeLeft.value <= 0) return;
  sending.value = true;
  const correct = await checkAnswer(battle.value.id, index.value, q, value);
  const points = correct ? answerPoints(timeLeft.value, battle.value.seconds) : 0;
  const hitsBefore = hits.value;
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
    if (hitsBefore < hpMax.value && hitsBefore + 1 >= hpMax.value) finalBlow.value = true;
    sound.shoot();
    setTimeout(() => sound.bossHit(), 150);
    hurt.value = true;
    setTimeout(() => (hurt.value = false), 300);
    themeFx.celebrate('correct');
  } else sound.wrong();
  sessionStorage.setItem(SESSION_KEY, JSON.stringify({ battleId: battle.value.id, player: me.value }));
  try {
    await api.saveAnswer(next);
  } catch {
    error.value = 'Chưa gửi được câu trả lời (mạng?). Điểm của em vẫn được giữ trên máy này.';
  } finally {
    sending.value = false;
  }
}

let recorded = false;
function recordBattle() {
  if (recorded || !me.value || !battle.value) return;
  recorded = true;
  achievements.record({
    kind: 'battle',
    rank: myRank.value,
    players: allPlayers.value.length,
    correct: me.value.hits,
    questions: battle.value.questionCount,
    bossDefeated: hpLeft.value === 0,
    finalBlow: finalBlow.value,
    bossKind: bossKind.value,
  });
}

function leave() {
  stopBattle?.();
  stopReading();
  sessionStorage.removeItem(SESSION_KEY);
  battle.value = null;
  me.value = null;
  players.value = [];
  verdict.value = null;
  finalBlow.value = false;
  recorded = false;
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
  stopBattle?.();
  stopReading();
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

    <!-- ===== this app is too old for the battle ===== -->
    <PixelPanel v-else-if="needsUpdate" tone="accent" class="card" role="alert">
      <p class="title font-arcade">UPDATE!</p>
      <p class="big">Cần cập nhật app để chơi trận này.</p>
      <PixelButton variant="primary" size="lg" @click="updateApp">Bấm để tải lại</PixelButton>
    </PixelPanel>

    <!-- ===== lobby ===== -->
    <PixelPanel v-else-if="status === 'lobby'" tone="accent" class="card">
      <p class="title font-arcade blink">READY?</p>
      <p class="big">Em đã vào phòng, <strong>{{ me?.name }}</strong>!</p>
      <p class="sub">Nhìn lên màn hình. Thầy cô bấm bắt đầu là có câu hỏi.</p>
      <BattleBoss :kind="bossKind" :hp-left="1" :hp-max="1" size="sm" />
    </PixelPanel>

    <!-- ===== ended ===== -->
    <PixelPanel v-else-if="status === 'ended'" tone="accent" class="card">
      <BattleEnd :ranked="ranked" :boss-kind="bossKind" :boss-down="hpLeft === 0" :hp-left="hpLeft" :hp-max="hpMax" :me-id="me?.id" />
      <p class="big">Em đứng hạng <strong class="font-arcade">{{ myRank }}</strong>/{{ allPlayers.length }}</p>
      <p class="big">Điểm: <strong class="font-arcade">{{ me?.score ?? 0 }}</strong> · đúng {{ me?.hits ?? 0 }}/{{ battle.questionCount }} câu</p>
      <p v-if="finalBlow && hpLeft === 0" class="sub">Em là người tung đòn cuối hạ boss!</p>
      <PixelButton variant="primary" @click="leave">Xong</PixelButton>
    </PixelPanel>

    <!-- ===== question / reveal ===== -->
    <PixelPanel v-else class="card q">
      <div class="q-top">
        <span class="font-arcade muted">Q{{ index + 1 }}/{{ battle.questionCount }}</span>
        <span class="font-arcade score">★ {{ me?.score ?? 0 }}</span>
      </div>
      <BattleBoss :kind="bossKind" :hp-left="hpLeft" :hp-max="hpMax" :hurt="hurt" size="sm" />

      <template v-if="status === 'question' && current">
        <div class="timer" role="timer" :aria-label="`Còn ${Math.ceil(timeLeft)} giây`">
          <span class="timer-fill" :class="{ urgent: timeLeft <= 5 }" :style="{ width: `${(timeLeft / battle.seconds) * 100}%` }" />
        </div>
        <BattlePrompt :q="current" />

        <template v-if="verdict && verdict.index === index">
          <p v-if="verdict.correct" class="verdict ok" role="status">✓ ĐÚNG! <span class="font-arcade">+{{ verdict.points }}</span></p>
          <p v-else class="verdict no" role="status">✗ Sai rồi, chờ đáp án trên màn hình nhé.</p>
        </template>
        <p v-else-if="answeredThis" class="verdict" role="status">Đã trả lời câu này.</p>
        <p v-else-if="timeLeft <= 0" class="verdict no" role="status">Hết giờ!</p>
        <BattleAnswer v-else :key="index" :q="current" :disabled="sending" @answer="answer" />
        <p class="muted small">Mỗi câu chỉ được trả lời một lần. Càng nhanh càng nhiều điểm.</p>
      </template>

      <template v-else>
        <p class="title font-arcade">{{ verdict?.index === index && verdict.correct ? 'NICE!' : 'LOOK UP!' }}</p>
        <p class="sub">Đáp án đang hiện trên màn hình của thầy cô.</p>
        <p class="big">Hạng hiện tại: <strong class="font-arcade">{{ myRank }}</strong>/{{ allPlayers.length }} · ★ {{ me?.score ?? 0 }}</p>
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
.q {
  gap: var(--sp-3);
  padding-top: var(--sp-5);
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
  background: var(--color-bar-danger);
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
