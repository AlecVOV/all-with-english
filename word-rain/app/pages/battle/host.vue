<script setup lang="ts">
/**
 * Live class battle, the teacher's (projector) screen: create a room from a
 * lesson, show its code and QR, start, move from question to question, and
 * show the boss, the answers and the ranking. The answers stay on this
 * device (sessionStorage), never in the Battle row.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { Battle, BattlePlayer } from '../../composables/useBattle';
import type { Classroom } from '../../composables/useClassrooms';
import { newRecordId } from '../../utils/mutationBatch';
import { makeQr, type QrCode } from '../../utils/qr';
import { bossKindFor, BOSS_NAMES } from '../../composables/useBoss';
import {
  answeredCount,
  bossHpFor,
  makeQuestions,
  parseQuestions,
  QUESTION_CHOICES,
  rankPlayers,
  SECONDS_CHOICES,
  totalHits,
} from '../../utils/battle';

const route = useRoute();
const router = useRouter();
const teacher = useTeacher();
const { session, isTeacher } = teacher;
const battleApi = useBattle();
const { listWordSets, getWordSetWithWords } = useWordSets();
const { listClassrooms } = useClassrooms();
const sound = useSound();
const music = useMusic();

const ready = ref(false);
const lessons = ref<Array<{ id: string; title: string }>>([]);
const classes = ref<Classroom[]>([]);
const form = ref({ wordSetId: '', classId: String(route.query.class ?? ''), count: 10, seconds: 20 });
const busy = ref(false);
const error = ref('');

const battle = ref<Battle | null>(null);
const players = ref<BattlePlayer[]>([]);
const answers = ref<string[]>([]);
const qr = ref<QrCode | null>(null);
let stopBattle: (() => void) | null = null;
let stopPlayers: (() => void) | null = null;

const ANSWERS_KEY = (id: string) => `wordrain:battle-answers:${id}`;

const questions = computed(() => parseQuestions(battle.value?.questions));
const status = computed(() => battle.value?.status ?? null);
const index = computed(() => battle.value?.questionIndex ?? 0);
const current = computed(() => questions.value[index.value] ?? null);
const ranked = computed(() => rankPlayers(players.value));
const hits = computed(() => totalHits(players.value));
const hpMax = computed(() => battle.value?.bossHp ?? 1);
const hpLeft = computed(() => Math.max(0, hpMax.value - hits.value));
const bossDown = computed(() => hpLeft.value === 0);
const answered = computed(() => answeredCount(players.value, index.value));
const rightNow = computed(() => players.value.filter((p) => p.answeredIndex === index.value && p.lastCorrect));
const joinLink = computed(() => (battle.value && typeof location !== 'undefined' ? `${location.origin}/battle?code=${battle.value.code}` : ''));
/** chosen from the lesson id, so a reload shows the same boss */
const bossKind = computed(() => bossKindFor([{ id: battle.value?.wordSetId ?? '', term: '', meaning: '' }]));

// ---------- question clock (this screen's own clock) ----------

const timeLeft = ref(0);
let clock: ReturnType<typeof setInterval> | null = null;
function startClock() {
  stopClock();
  const seconds = battle.value?.seconds ?? 20;
  const end = Date.now() + seconds * 1000;
  timeLeft.value = seconds;
  clock = setInterval(() => {
    timeLeft.value = Math.max(0, Math.ceil((end - Date.now()) / 1000));
    if (timeLeft.value <= 3 && timeLeft.value > 0) sound.tick();
    if (timeLeft.value === 0) void reveal();
  }, 250);
}
function stopClock() {
  if (clock) clearInterval(clock);
  clock = null;
}

// everyone answered: no need to wait for the clock
watch(answered, (n) => {
  if (status.value === 'question' && players.value.length > 0 && n >= players.value.length) void reveal();
});
watch(hits, (now, before) => {
  if (now > before && status.value === 'question') sound.bossHit();
});
watch(status, (s) => music.setScene(s === 'question' ? 'boss' : 'menu'));

// ---------- setup ----------

async function create() {
  if (busy.value || !form.value.wordSetId) return;
  busy.value = true;
  error.value = '';
  try {
    const { wordSet, words } = await getWordSetWithWords(form.value.wordSetId);
    if (!words.length) throw new Error('Bài này chưa có từ nào.');
    const id = newRecordId();
    const plain = words.map((w) => ({ id: w.id, term: w.term, meaning: w.meaning }));
    const made = await makeQuestions(plain, form.value.count, id);
    const b = await battleApi.createBattle({
      id,
      wordSetId: wordSet.id,
      title: wordSet.title,
      classId: form.value.classId || null,
      questionCount: made.questions.length,
      seconds: form.value.seconds,
      questions: made.questions,
    });
    answers.value = made.answers;
    sessionStorage.setItem(ANSWERS_KEY(b.id), JSON.stringify(made.answers));
    await router.replace({ query: { id: b.id } });
    attach(b);
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}

function attach(b: Battle) {
  battle.value = b;
  stopBattle?.();
  stopPlayers?.();
  stopBattle = battleApi.watchBattle(b.id, (fresh) => (battle.value = fresh));
  stopPlayers = battleApi.watchPlayers(b.id, (list) => (players.value = list));
  qr.value = null;
  void makeQr(`${location.origin}/battle?code=${b.code}`).then((q) => (qr.value = q), () => {});
}

// ---------- running the battle ----------

async function setStatus(patch: Partial<Pick<Battle, 'status' | 'questionIndex' | 'bossHp'>>) {
  if (!battle.value) return;
  error.value = '';
  try {
    battle.value = await battleApi.updateBattle(battle.value.id, patch);
  } catch (e) {
    error.value = (e as Error).message;
  }
}

async function start() {
  if (!battle.value || busy.value) return;
  busy.value = true;
  sound.bossAppear();
  await setStatus({ status: 'question', questionIndex: 0, bossHp: bossHpFor(players.value.length, battle.value.questionCount) });
  startClock();
  busy.value = false;
}

let revealing = false;
async function reveal() {
  if (revealing || status.value !== 'question') return;
  revealing = true;
  stopClock();
  await setStatus({ status: 'reveal' });
  revealing = false;
}

async function next() {
  if (!battle.value || busy.value) return;
  busy.value = true;
  const last = index.value + 1 >= battle.value.questionCount;
  if (last) {
    await setStatus({ status: 'ended' });
    if (bossDown.value) sound.bossWin();
    else sound.bossLose();
  } else {
    await setStatus({ status: 'question', questionIndex: index.value + 1 });
    startClock();
  }
  busy.value = false;
}

function newBattle() {
  stopBattle?.();
  stopPlayers?.();
  battle.value = null;
  players.value = [];
  answers.value = [];
  void router.replace({ query: {} });
}

onMounted(async () => {
  await teacher.ensureSession();
  ready.value = true;
  if (!isTeacher.value) return;
  try {
    const [l, c] = await Promise.all([listWordSets(), listClassrooms()]);
    lessons.value = l.map((x) => ({ id: x.id, title: x.title }));
    classes.value = c;
  } catch (e) {
    error.value = (e as Error).message;
  }
  // back after a reload: pick the running battle up again
  const id = typeof route.query.id === 'string' ? route.query.id : null;
  if (id) {
    const b = await battleApi.getBattle(id).catch(() => null);
    if (b && b.status !== 'ended') {
      try {
        answers.value = JSON.parse(sessionStorage.getItem(ANSWERS_KEY(id)) ?? '[]');
      } catch {
        answers.value = [];
      }
      attach(b);
      if (b.status === 'question') startClock();
    }
  }
});

onBeforeUnmount(() => {
  stopBattle?.();
  stopPlayers?.();
  stopClock();
  music.setScene('menu');
});
</script>

<template>
  <main class="page page-wide host">
    <NuxtLink to="/teacher" class="back-link">◄ Trang giáo viên</NuxtLink>

    <p v-if="!ready" class="status" role="status">Đang tải<span class="blink">_</span></p>
    <PixelPanel v-else-if="!session || !isTeacher" tone="sunken" class="guard">
      <p>Chỉ giáo viên đã đăng nhập mới tạo được trận thi đấu.</p>
      <PixelButton to="/teacher" variant="primary">Đăng nhập</PixelButton>
    </PixelPanel>

    <!-- ===== setup ===== -->
    <template v-else-if="!battle">
      <h1 class="page-title">Thi đấu cả lớp</h1>
      <p class="lead">Chiếu màn hình này lên bảng. Học sinh vào <strong>/battle</strong> trên điện thoại (hoặc quét QR), nhập mã phòng và tên, rồi cùng nhau đánh boss.</p>
      <PixelPanel class="setup">
        <form class="setup-form" @submit.prevent="create">
          <label class="field">
            <span>Bài học</span>
            <select v-model="form.wordSetId" class="px-select px-sunken" required>
              <option value="" disabled>Chọn bài…</option>
              <option v-for="l in lessons" :key="l.id" :value="l.id">{{ l.title }}</option>
            </select>
          </label>
          <label class="field">
            <span>Lớp (không bắt buộc)</span>
            <select v-model="form.classId" class="px-select px-sunken">
              <option value="">Không gắn lớp</option>
              <option v-for="c in classes" :key="c.id" :value="c.id">{{ c.name }}</option>
            </select>
          </label>
          <fieldset class="field">
            <legend>Số câu</legend>
            <div class="seg">
              <PixelButton v-for="n in QUESTION_CHOICES" :key="n" :variant="form.count === n ? 'info' : 'secondary'" :aria-pressed="form.count === n" @click="form.count = n">{{ n }}</PixelButton>
            </div>
          </fieldset>
          <fieldset class="field">
            <legend>Giây mỗi câu</legend>
            <div class="seg">
              <PixelButton v-for="s in SECONDS_CHOICES" :key="s" :variant="form.seconds === s ? 'info' : 'secondary'" :aria-pressed="form.seconds === s" @click="form.seconds = s">{{ s }}</PixelButton>
            </div>
          </fieldset>
          <PixelButton type="submit" variant="success" size="lg" :disabled="busy || !form.wordSetId">{{ busy ? 'Đang tạo…' : '⚔ Tạo phòng' }}</PixelButton>
        </form>
      </PixelPanel>
    </template>

    <!-- ===== lobby ===== -->
    <template v-else-if="status === 'lobby'">
      <h1 class="page-title">{{ battle.title }}</h1>
      <div class="lobby">
        <PixelPanel tone="accent" class="join">
          <p class="join-k">Vào <strong>{{ joinLink.replace(/^https?:\/\//, '').replace(/\?.*$/, '') }}</strong> và nhập mã phòng:</p>
          <p class="room-code font-arcade" :aria-label="`Mã phòng ${battle.code.split('').join(' ')}`">{{ battle.code }}</p>
          <svg v-if="qr" class="qr" :viewBox="`-4 -4 ${qr.size + 8} ${qr.size + 8}`" shape-rendering="crispEdges" role="img" aria-label="Mã QR vào phòng">
            <rect fill="var(--px-paper)" x="-4" y="-4" :width="qr.size + 8" :height="qr.size + 8" />
            <path fill="var(--px-black)" :d="qr.path" />
          </svg>
        </PixelPanel>
        <PixelPanel class="roster">
          <p class="roster-head"><span class="font-arcade big-num">{{ players.length }}</span> học sinh đã vào</p>
          <ul class="names" aria-live="polite">
            <li v-for="p in players" :key="p.id" class="name-chip px-sunken">{{ p.name }}</li>
          </ul>
          <p v-if="!players.length" class="muted">Đang chờ học sinh vào phòng<span class="blink">_</span></p>
          <PixelButton variant="primary" size="lg" :disabled="busy || !players.length" @click="start">▶ Bắt đầu ({{ battle.questionCount }} câu)</PixelButton>
        </PixelPanel>
      </div>
    </template>

    <!-- ===== question / reveal / ended ===== -->
    <template v-else>
      <div class="arena">
        <div class="boss-side">
          <p class="boss-name font-arcade">{{ BOSS_NAMES[bossKind] }}</p>
          <div class="boss-sprite" :class="{ dead: status === 'ended' && bossDown }"><BossSprite :kind="bossKind" /></div>
          <div class="hp" role="meter" :aria-valuenow="hpLeft" aria-valuemin="0" :aria-valuemax="hpMax" :aria-label="`Máu boss ${hpLeft}/${hpMax}`">
            <span class="hp-fill" :style="{ width: `${(hpLeft / hpMax) * 100}%` }" />
          </div>
          <p class="hp-num font-arcade">HP {{ hpLeft }}/{{ hpMax }}</p>
        </div>

        <PixelPanel v-if="status !== 'ended' && current" tone="accent" class="q">
          <p class="q-count font-arcade">Q{{ index + 1 }}/{{ battle.questionCount }}</p>
          <p class="q-meaning">{{ current.meaning }}</p>
          <p class="q-pattern font-arcade" aria-hidden="true">
            <span v-for="(ch, i) in [...current.pattern]" :key="i" class="tile px-surface" :class="{ gap: ch === '_', space: ch === ' ' }">{{ ch === '_' || ch === ' ' ? '' : ch }}</span>
          </p>
          <template v-if="status === 'question'">
            <p class="q-time font-arcade" :class="{ urgent: timeLeft <= 5 }" role="timer">{{ timeLeft }}</p>
            <p class="q-answered"><span class="font-arcade">{{ answered }}</span>/{{ players.length }} em đã trả lời</p>
            <PixelButton @click="reveal">Hiện đáp án</PixelButton>
          </template>
          <template v-else>
            <p class="q-answer">Đáp án: <strong class="font-arcade">{{ answers[index] ?? '(không còn trên máy này)' }}</strong></p>
            <p class="q-answered">{{ rightNow.length }}/{{ players.length }} em trả lời đúng<template v-if="rightNow.length">: {{ rightNow.map((p) => p.name).join(', ') }}</template></p>
            <PixelButton variant="primary" size="lg" :disabled="busy" @click="next">{{ index + 1 >= battle.questionCount ? 'Kết thúc trận' : 'Câu tiếp ►' }}</PixelButton>
          </template>
        </PixelPanel>

        <PixelPanel v-else tone="accent" class="q final" role="status">
          <p class="final-head font-arcade" :class="{ win: bossDown }">{{ bossDown ? 'BOSS DEFEATED!' : 'BOSS ESCAPED!' }}</p>
          <p>{{ bossDown ? 'Cả lớp đã hạ boss! Tuyệt vời!' : `Còn ${hpLeft} máu nữa là hạ được boss. Lần sau cố lên!` }}</p>
          <ol class="podium">
            <li v-for="(p, i) in ranked.slice(0, 3)" :key="p.id" class="px-sunken" :class="`p${i + 1}`">
              <span class="medal font-arcade">{{ i + 1 }}</span>
              <span class="pname">{{ p.name }}</span>
              <span class="pscore font-arcade">{{ p.score }}</span>
            </li>
          </ol>
          <PixelButton variant="success" @click="newBattle">⚔ Trận mới</PixelButton>
        </PixelPanel>

        <PixelPanel class="ranking">
          <p class="rank-head font-arcade">TOP 5</p>
          <ol class="rank-list">
            <li v-for="(p, i) in ranked.slice(0, 5)" :key="p.id">
              <span class="r font-arcade">{{ i + 1 }}</span><span class="n">{{ p.name }}</span><span class="s font-arcade">{{ p.score }}</span>
            </li>
          </ol>
          <p v-if="!ranked.length" class="muted">Chưa có ai.</p>
        </PixelPanel>
      </div>
    </template>

    <p v-if="error" class="alert" role="alert">{{ error }}</p>
  </main>
</template>

<style scoped>
.lead {
  margin-bottom: var(--sp-5);
  color: var(--color-text-muted);
}
.setup-form {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--sp-4);
}
.field {
  display: flex;
  flex-direction: column;
  gap: var(--sp-1);
  margin: 0;
  padding: 0;
  border: 0;
  font-size: var(--fs-sm);
}
.px-select {
  min-height: 48px;
  min-width: 220px;
  padding: 0 var(--sp-2);
  background: var(--color-surface-sunken);
  color: var(--color-text);
  border: var(--border) solid var(--color-border-dim);
  font: inherit;
  font-size: var(--fs-md);
}
.seg {
  display: flex;
  gap: var(--sp-2);
}
.lobby {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: var(--sp-5);
}
@media (max-width: 800px) {
  .lobby {
    grid-template-columns: 1fr;
  }
}
.join {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--sp-4);
  text-align: center;
}
.join-k {
  font-size: var(--fs-lg);
}
.room-code {
  color: var(--color-highlight);
  font-size: clamp(40px, 7vw, 72px);
  letter-spacing: 8px;
  text-shadow: 4px 4px 0 var(--color-shadow);
}
.qr {
  width: min(240px, 60vw);
  height: auto;
  image-rendering: pixelated;
}
.roster {
  display: flex;
  flex-direction: column;
  gap: var(--sp-4);
}
.roster-head {
  font-size: var(--fs-lg);
}
.big-num {
  color: var(--color-highlight);
  font-size: var(--fs-arcade-lg);
}
.names {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-2);
}
.name-chip {
  padding: var(--sp-1) var(--sp-3);
  background: var(--color-surface-sunken);
  border: 2px solid var(--color-info);
  font-size: var(--fs-md);
}
@keyframes pop {
  from {
    transform: scale(0.4);
  }
}
@media (prefers-reduced-motion: no-preference) {
  .name-chip {
    animation: pop 0.25s steps(3);
  }
}
.muted {
  color: var(--color-text-muted);
}
.arena {
  display: grid;
  grid-template-columns: 220px minmax(0, 1fr) 240px;
  gap: var(--sp-5);
  align-items: start;
}
@media (max-width: 960px) {
  .arena {
    grid-template-columns: 1fr;
  }
}
.boss-side {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--sp-2);
}
.boss-name {
  color: var(--color-danger);
  font-size: var(--fs-arcade-sm);
}
.boss-sprite {
  width: 200px;
  height: 150px;
}
@keyframes boss-bob {
  50% {
    transform: translateY(-6px);
  }
}
@keyframes boss-die {
  to {
    transform: translateY(40px) scale(0.2);
    opacity: 0;
  }
}
@media (prefers-reduced-motion: no-preference) {
  .boss-sprite {
    animation: boss-bob 1s steps(2) infinite;
  }
  .boss-sprite.dead {
    animation: boss-die 1.2s steps(8) forwards;
  }
}
.hp {
  width: 100%;
  height: 20px;
  padding: 2px;
  background: var(--color-shadow);
  border: 2px solid var(--color-outline);
}
.hp-fill {
  display: block;
  height: 100%;
  background: var(--color-fill-danger);
  transition: width 0.3s steps(4);
}
.hp-num {
  color: var(--color-text-muted);
  font-size: var(--fs-arcade-sm);
}
.q {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--sp-4);
  padding: var(--sp-8) var(--sp-4);
  text-align: center;
}
.q-count {
  align-self: flex-start;
  color: var(--color-text-muted);
  font-size: var(--fs-arcade-sm);
}
.q-meaning {
  font-size: clamp(36px, 5vw, 64px);
  line-height: 1.1;
  overflow-wrap: anywhere;
}
.q-pattern {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 4px;
}
.tile {
  display: grid;
  place-items: center;
  width: 40px;
  height: 48px;
  background: var(--color-surface);
  color: var(--color-text-on-surface);
  border: 2px solid var(--color-shadow);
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
}
.q-time {
  color: var(--color-highlight);
  font-size: var(--fs-arcade-xl);
}
.q-time.urgent {
  color: var(--color-danger);
}
.q-answered {
  font-size: var(--fs-lg);
  color: var(--color-text-muted);
}
.q-answered .font-arcade {
  color: var(--color-highlight);
  font-size: var(--fs-arcade-md);
}
.q-answer {
  font-size: var(--fs-xl);
}
.q-answer strong {
  color: var(--color-success);
  font-size: var(--fs-arcade-lg);
}
.final-head {
  color: var(--color-warm);
  font-size: var(--fs-arcade-lg);
  text-shadow: 3px 3px 0 var(--color-shadow);
}
.final-head.win {
  color: var(--color-success);
}
.podium {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
  width: min(100%, 420px);
}
.podium li {
  display: flex;
  align-items: center;
  gap: var(--sp-3);
  padding: var(--sp-2) var(--sp-3);
  background: var(--color-surface-sunken);
  border: 2px solid var(--color-border-dim);
  font-size: var(--fs-lg);
}
.podium .p1 {
  border-color: var(--color-accent);
}
.medal {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  background: var(--color-fill-info);
  color: var(--color-text-on-accent);
  font-size: var(--fs-arcade-sm);
}
.p1 .medal {
  background: var(--color-accent);
}
.p3 .medal {
  background: var(--color-fill-success);
}
.pname {
  flex: 1;
  text-align: left;
}
.pscore {
  color: var(--color-highlight);
  font-size: var(--fs-arcade-sm);
}
.ranking {
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
}
.rank-head {
  color: var(--color-info);
  font-size: var(--fs-arcade-sm);
}
.rank-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--sp-1);
}
.rank-list li {
  display: flex;
  align-items: baseline;
  gap: var(--sp-2);
  font-size: var(--fs-lg);
}
.r {
  min-width: 2ch;
  color: var(--color-text-muted);
  font-size: var(--fs-arcade-sm);
}
.n {
  flex: 1;
  overflow-wrap: anywhere;
}
.s {
  color: var(--color-highlight);
  font-size: var(--fs-arcade-sm);
}
</style>
