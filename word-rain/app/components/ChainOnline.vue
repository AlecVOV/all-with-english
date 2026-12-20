<script setup lang="ts">
/**
 * Word chain PK online: player A makes a room (code + QR), player B joins
 * with the code. Both devices check every move with the same rules and word
 * list; a move from the other side that breaks them is dropped (its player
 * loses a heart) and reported. A missed turn is penalised by whichever device
 * notices first (conditional write on turnNo).
 *
 * 2026-12-20: the watcher (useChainMatch.watchMatch) knows this device's
 * seat and reads often while waiting for the other player; the screen
 * coming back on / the network returning reads at once and subscribes again
 * (wake). ?debug=chain lists every row received: turnNo, how it came, when
 * the server wrote it, when this device got it, the delay.
 */
import { ROOM_NOT_KEPT } from '../utils/rooms';
import { serverNow } from '../utils/serverClock';
import type { ChainVia, WatchedMatch } from '../composables/useChainMatch';
import { createPenaltyGate } from '../utils/chainPenalty';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { verifyWord } from '../utils/dictionary';
import { browserStore } from '../utils/localStore';
import { loadProfile } from '../composables/useGameResults';
import { loadWordList } from '../composables/useWordList';
import { makeQr, type QrCode } from '../utils/qr';
import {
  afterLookup,
  checkWord,
  DEFAULT_SECONDS,
  INVALID_TEXT,
  normalizeWord,
  lessonWordSet,
  longestWord,
  makeDictionary,
  movePatch,
  playWord,
  rareFinish,
  reconcile,
  rejectText,
  rowToState,
  loadChainSeconds,
  saveChainSeconds,
  SECONDS_CHOICES,
  skippedText,
  statePatch,
  timeOut,
  type ChainState,
  type Dictionary,
  type MatchRow,
  type Side,
} from '../utils/wordChain';

const props = defineProps<{
  lessonId: string;
  lessons: Array<{ id: string; title: string; folderId?: string | null }>;
  folders?: Array<{ id: string; title: string; order?: number | null }>;
}>();
const emit = defineEmits<{ 'update:lessonId': [string]; room: [inRoom: boolean] }>();

const route = useRoute();
const api = useChainMatch();
const { getWordSetWithWords } = useWordSets();
const sound = useSound();
const themeFx = useThemeFx();
const achievements = useAchievements();

const SESSION_KEY = 'wordrain:chain-match';
/** a turn is only called "missed" this long after its deadline (devices' clocks differ a little) */
const GRACE_MS = 1500;

const name = ref(loadProfile().name);
const seconds = ref<number>(loadChainSeconds(browserStore()));
watch(seconds, (s) => saveChainSeconds(browserStore(), s));
const code = ref(typeof route.query.room === 'string' ? route.query.room : '');
const busy = ref(false);
const error = ref('');
const notice = ref('');
/** "+24" after this device's own move: on the status line only, never on the end screen */
const scored = ref('');

const row = ref<MatchRow | null>(null);
const me = ref<Side>('A');
const state = ref<ChainState | null>(null);
const typed = ref('');
const picked = ref<string | null>(null);
const qr = ref<QrCode | null>(null);
const shake = ref(false);
const inputRef = ref<{ focus: () => void; commit: () => string } | null>(null);
const matchRef = ref<HTMLElement | null>(null);
/** a phrase is being looked up before it is sent */
const checking = ref(false);
let dict: Dictionary | null = null;
let lessonSet = new Set<string>();
/** words and phrases an online dictionary found on this device (sent with `checked`) */
const verified = new Set<string>();
/** single words no dictionary has (refused without a heart, not looked up again) */
const missing = new Set<string>();
const meanings = new Map<string, string>();
/** the lesson's parts of speech (round 11) */
const kinds = new Map<string, string>();
let stop: WatchedMatch | null = null;
let clock: ReturnType<typeof setInterval> | null = null;
let recorded = false;

const names = computed(() => ({ A: row.value?.nameA ?? 'A', B: row.value?.nameB ?? '…' }));
const myTurn = computed(() => row.value?.status === 'playing' && state.value?.turn === me.value && !state.value?.winner);
const timeLeft = ref(0);
const link = computed(() => (row.value && typeof location !== 'undefined' ? `${location.origin}/chain?room=${row.value.code}` : ''));

async function loadDictionary(wordSetId: string | null | undefined) {
  const list = await loadWordList();
  lessonSet = new Set();
  meanings.clear();
    kinds.clear();
  if (wordSetId) {
    try {
      const { words } = await getWordSetWithWords(wordSetId, { offlineCopy: true });
      lessonSet = lessonWordSet(words.map((w) => w.term));
      for (const w of words) {
        meanings.set(normalizeWord(w.term), w.meaning);
        if (w.pos) kinds.set(normalizeWord(w.term), w.pos);
      }
    } catch {
      // the lesson is gone: play on without its bonus
    }
  }
  dict = makeDictionary(list, lessonSet);
  verified.clear();
  missing.clear();
}

// ---------- room ----------

async function create() {
  if (busy.value || !name.value.trim()) {
    error.value = name.value.trim() ? '' : 'Nhập tên của em.';
    return;
  }
  busy.value = true;
  error.value = '';
  try {
    await loadDictionary(props.lessonId || null);
    const r = await api.createMatch({ nameA: name.value, seconds: seconds.value, wordSetId: props.lessonId || null });
    me.value = 'A';
    enter(r);
    qr.value = null;
    void makeQr(link.value).then((q) => (qr.value = q), () => {});
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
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
    const open = await api.findOpenMatch(code.value);
    if (!open) throw new Error('Không thấy phòng đang chờ với mã này.');
    await loadDictionary(open.wordSetId);
    const r = await api.joinMatch(open.id, name.value, open.seconds);
    if (!r) throw new Error('Phòng vừa có người vào trước rồi.');
    me.value = 'B';
    if (open.wordSetId) emit('update:lessonId', open.wordSetId);
    enter(r);
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}

function enter(r: MatchRow) {
  row.value = r;
  state.value = rowToState(r);
  sessionStorage.setItem(SESSION_KEY, JSON.stringify({ id: r.id, me: me.value }));
  stop?.();
  penalty.reset();
  arrivals.value = [];
  stop = api.watchMatch(r.id, onRow, { me: me.value, onArrive: debugChain ? logArrival : undefined });
  if (clock) clearInterval(clock);
  clock = setInterval(tick, 250);
}

// ---------- ?debug=chain: how fast each row arrived ----------

const debugChain = route.query.debug === 'chain';
interface ChainArrival {
  turnNo: number;
  status: string;
  via: ChainVia;
  /** passed on (not an old copy or a repeat) */
  fresh: boolean;
  /** server time of the write (updatedAt) */
  wroteAt: number;
  /** server time this device got it */
  gotAt: number;
  delayMs: number;
}
const arrivals = ref<ChainArrival[]>([]);
function logArrival(r: MatchRow, via: ChainVia, fresh: boolean) {
  const wroteAt = r.updatedAt ? Date.parse(r.updatedAt) : NaN;
  const gotAt = serverNow();
  arrivals.value = [...arrivals.value.slice(-79), { turnNo: r.turnNo, status: r.status, via, fresh, wroteAt, gotAt, delayMs: Number.isFinite(wroteAt) ? gotAt - wroteAt : NaN }];
  (window as unknown as { __chainLog?: ChainArrival[] }).__chainLog = arrivals.value;
}
const clockText = (ms: number) => (Number.isFinite(ms) ? new Date(ms).toISOString().slice(11, 23) : '?');

// the screen comes back on, the page comes back from the cache, the network returns: read now, subscribe again
function wake() {
  if (document.visibilityState === 'visible') stop?.wake();
}

// the page drops its setup frame while this device is in a room (no frame around the game and the word list)
watch(
  () => !!row.value,
  (inRoom) => emit('room', inRoom),
);

// once the game starts, show the whole board (it fits the visible height)
watch(
  () => row.value?.status,
  (now, before) => {
    if (now === 'playing' && before !== 'playing') void nextTick(() => matchRef.value?.scrollIntoView({ block: 'start' }));
  },
);

/** A newer row from the other device (or our own echo). */
function onRow(next: MatchRow) {
  const prev = state.value;
  const wasWaiting = row.value?.status === 'waiting';
  row.value = next;
  const fresh = rowToState(next);
  if (wasWaiting && next.status === 'playing') sound.start();
  if (!prev || !dict) {
    state.value = fresh;
    return;
  }
  const r = reconcile(prev, fresh, dict, lessonSet);
  state.value = r.state;
  if (r.rejected) {
    notice.value = `Đối thủ gửi “${r.rejected.word}” không hợp lệ (${r.rejected.reason === 'points' ? 'sai điểm' : INVALID_TEXT[r.rejected.reason]}): bị bỏ qua, mất 1 tim.`;
    void api.writeTurn(next.id, fresh.turnNo, { ...statePatch(r.state) });
  } else if (fresh.chain.length > prev.chain.length && fresh.chain.at(-1)!.by !== me.value) {
    sound.key();
    notice.value = ''; // the status line goes back to "Lượt của em!"
    scored.value = '';
  }
  if (r.state.winner) finish();
}

// ---------- turns ----------

function tick() {
  const r = row.value;
  const s = state.value;
  if (!r || !s || r.status !== 'playing' || s.winner || !r.deadline) return;
  // the server's now (utils/serverClock.ts): both phones agree on whose time is up
  const left = new Date(r.deadline).getTime() - serverNow();
  timeLeft.value = Math.max(0, left / 1000);
  // whoever notices first takes the heart; the conditional write stops a second one
  if (left < -GRACE_MS) void penalise(s);
}

/** one penalty write per missed turn at a time; a failed one (network) is tried again 3 s later (utils/chainPenalty.ts) */
const penalty = createPenaltyGate();
async function penalise(s: ChainState) {
  if (!row.value || !penalty.canTry(s.turnNo, Date.now())) return;
  penalty.started(s.turnNo);
  const next = timeOut(s);
  try {
    const written = await api.writeTurn(row.value.id, s.turnNo, { ...statePatch(next), deadline: deadlineFrom(serverNow()) });
    // null: the other device wrote first; writeTurn has asked the watcher to read the row now
    penalty.done(s.turnNo);
    if (written) onRow(written);
  } catch {
    penalty.failed(s.turnNo, Date.now());
  }
}

const deadlineFrom = (now: number) => new Date(now + (row.value?.seconds ?? DEFAULT_SECONDS) * 1000).toISOString();

async function submit() {
  const raw = inputRef.value?.commit() ?? typed.value;
  if (!myTurn.value || !state.value || !dict || !row.value || busy.value || checking.value || !raw.trim()) return;
  const word = normalizeWord(raw);
  // not in the word list or the lesson: this device looks it up once and
  // marks the move `checked`; the other device trusts that mark (reconcile)
  if (checkWord(state.value, word, dict, new Set([...lessonSet, ...verified]), missing) === 'unverified') {
    checking.value = true;
    notice.value = `Đang kiểm “${word}” trong từ điển…`;
    const verdict = await verifyWord(browserStore(), word).catch(() => 'error' as const);
    checking.value = false;
    if (afterLookup(word, verdict, verified, missing) === 'skip') {
      notice.value = skippedText(word, verdict);
      return;
    }
    notice.value = '';
    if (!myTurn.value) return;
  }
  const s = state.value!;
  const r = playWord(s, word, dict, lessonSet, verified, missing);
  const fields = movePatch(s, r);
  // not in any dictionary: no heart and nothing to send; the turn and the clock go on
  if (!fields) {
    if (!r.ok) notice.value = rejectText(word, r.reason);
    return;
  }
  typed.value = '';
  busy.value = true;
  if (!r.ok) {
    sound.wrong();
    shake.value = true;
    setTimeout(() => (shake.value = false), 250);
    notice.value = rejectText(word, r.reason);
  } else {
    sound.hit();
    themeFx.celebrate('correct');
    notice.value = '';
    scored.value = r.entry.lesson ? `Từ bài học! +${r.entry.points}` : `+${r.entry.points}`;
  }
  // a valid move hands the turn over with a fresh clock; an invalid one keeps the clock running
  const patch = { ...fields, ...(r.ok ? { deadline: deadlineFrom(serverNow()) } : {}) };
  try {
    const written = await api.writeTurn(row.value.id, s.turnNo, patch);
    if (written) onRow(written);
    else notice.value = 'Lượt vừa đổi (hết giờ?), xem lại bàn nhé.';
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}

function finish() {
  if (clock) clearInterval(clock);
  scored.value = '';
  const s = state.value;
  if (!s || recorded) return;
  recorded = true;
  const won = s.winner === me.value;
  if (won) {
    sound.clear();
    themeFx.celebrate('clear');
  } else sound.bossLose();
  achievements.record({
    kind: 'chain',
    mode: 'online',
    won,
    chainLength: s.chain.length,
    longestWord: longestWord(s, me.value),
    rareFinish: won && rareFinish(s),
  });
}

function leave() {
  stop?.();
  stop = null;
  // turnNo starts again at 0 in the next match: a stale value would skip one of its timeouts
  penalty.reset();
  if (clock) clearInterval(clock);
  sessionStorage.removeItem(SESSION_KEY);
  row.value = null;
  state.value = null;
  notice.value = '';
  scored.value = '';
  recorded = false;
}

onMounted(async () => {
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('online', wake);
  window.addEventListener('pageshow', wake);
  // back after a reload: same room, same seat
  try {
    const saved = JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? 'null') as { id: string; me: Side } | null;
    if (!saved) return;
    const r = await api.getMatch(saved.id);
    if (!r || r.status === 'ended') return sessionStorage.removeItem(SESSION_KEY);
    await loadDictionary(r.wordSetId);
    me.value = saved.me;
    enter(r);
  } catch {
    // start fresh
  }
});
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', wake);
  window.removeEventListener('online', wake);
  window.removeEventListener('pageshow', wake);
  stop?.();
  if (clock) clearInterval(clock);
});
</script>

<template>
  <div class="online">
    <!-- ===== make or join a room ===== -->
    <template v-if="!row">
      <PixelInput v-model="name" label="Tên của em" maxlength="40" autocomplete="nickname" />
      <fieldset class="group">
        <legend>Mỗi lượt</legend>
        <PixelButton v-for="s in SECONDS_CHOICES" :key="s" :variant="seconds === s ? 'primary' : 'secondary'" :aria-pressed="seconds === s" @click="seconds = s">{{ s }} giây</PixelButton>
      </fieldset>
      <label class="field">
        <span>Bài học (từ trong bài được ×2 điểm)</span>
        <select :value="lessonId" class="px-select px-sunken" @change="emit('update:lessonId', ($event.target as HTMLSelectElement).value)">
          <option value="">Không chọn bài</option>
          <LessonOptions :lessons="lessons" :folders="folders" />
        </select>
      </label>
      <div class="row">
        <PixelButton variant="success" size="lg" :disabled="busy" @click="create">+ Tạo phòng</PixelButton>
      </div>
      <form class="row" @submit.prevent="join">
        <PixelInput v-model="code" label="Hoặc nhập mã phòng của bạn" maxlength="8" autocapitalize="characters" autocomplete="off" class="code" />
        <PixelButton type="submit" variant="primary" :disabled="busy">Vào phòng</PixelButton>
      </form>
    </template>

    <!-- ===== waiting for player B ===== -->
    <template v-else-if="row.status === 'waiting'">
      <p>Gửi mã này cho bạn của em (hoặc cho bạn quét QR):</p>
      <p class="room-code font-arcade">{{ row.code }}</p>
      <svg v-if="qr" class="qr" :viewBox="`-4 -4 ${qr.size + 8} ${qr.size + 8}`" shape-rendering="crispEdges" role="img" aria-label="Mã QR vào phòng">
        <rect fill="var(--px-paper)" x="-4" y="-4" :width="qr.size + 8" :height="qr.size + 8" />
        <path fill="var(--px-black)" :d="qr.path" />
      </svg>
      <p class="muted">Đang chờ bạn vào phòng<span class="blink">_</span></p>
      <PixelButton @click="leave">Huỷ</PixelButton>
    </template>

    <!-- ===== playing / over ===== -->
    <template v-else-if="state">
      <!-- the field stays on screen (and focused) through both players' turns -->
      <div v-if="row.status === 'playing' && !state.winner" ref="matchRef" class="match" data-fit-viewport>
        <ChainBoard class="match-board" :state="state" :names="names" :me="me" fill @pick="(w) => (picked = w)" />
        <div class="turn">
          <div class="timer" role="timer" :aria-label="`Còn ${Math.ceil(timeLeft)} giây`">
            <span class="timer-fill" :class="{ urgent: timeLeft <= 4 }" :style="{ width: `${(timeLeft / row.seconds) * 100}%` }" />
          </div>
          <p class="status-line" role="status">
            <template v-if="notice">{{ notice }}</template>
            <template v-else-if="scored && !myTurn">{{ scored }}</template>
            <template v-else-if="myTurn">Lượt của em!</template>
            <template v-else>{{ names[me === 'A' ? 'B' : 'A'] }} đang nghĩ<span class="blink">…</span></template>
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
              :placeholder="myTurn ? 'Lượt của em: gõ một từ...' : 'Chờ bạn...'"
            />
            <PixelButton type="submit" variant="primary" size="lg" :disabled="busy || checking || !myTurn" @pointerdown.prevent>Nối!</PixelButton>
          </form>
        </div>
      </div>
      <template v-else>
        <ChainBoard :state="state" :names="names" :me="me" @pick="(w) => (picked = w)" />
        <PixelPanel tone="accent" class="over" role="status">
          <p class="over-head font-arcade" :class="{ win: state.winner === me }">{{ state.winner === me ? 'YOU WIN!' : 'GAME OVER' }}</p>
          <p>{{ state.winner ? `${names[state.winner]} thắng` : 'Hết ván' }} · chuỗi {{ state.chain.length }} từ · em được <strong>{{ state.scores[me] }}</strong> điểm.</p>
          <p class="not-kept">{{ ROOM_NOT_KEPT }}</p>
          <PixelButton variant="primary" @click="leave">Ván mới</PixelButton>
        </PixelPanel>
        <p v-if="notice" class="notice" role="status">{{ notice }}</p>
        <ChainReview :key="state.turnNo" :chain="state.chain" :names="names" :me="me" :meanings="meanings" :kinds="kinds" @pick="(w) => (picked = w)" />
      </template>
    </template>

    <p v-if="error" class="alert" role="alert">{{ error }}</p>
    <WordInfoDialog :word="picked" :meaning="picked ? meanings.get(normalizeWord(picked)) : null" :pos="picked ? kinds.get(normalizeWord(picked)) : null" @close="picked = null" />

    <!-- ?debug=chain: every row received, when the server wrote it and when this device got it -->
    <details v-if="debugChain && row" class="debug px-sunken" open>
      <summary>debug=chain ({{ arrivals.length }})</summary>
      <table>
        <thead>
          <tr><th>turnNo</th><th>status</th><th>via</th><th>mới?</th><th>server ghi</th><th>máy nhận</th><th>trễ</th></tr>
        </thead>
        <tbody>
          <tr v-for="(a, i) in arrivals" :key="i">
            <td>{{ a.turnNo }}</td>
            <td>{{ a.status }}</td>
            <td>{{ a.via }}</td>
            <td>{{ a.fresh ? '✓' : 'trùng' }}</td>
            <td>{{ clockText(a.wroteAt) }}</td>
            <td>{{ clockText(a.gotAt) }}</td>
            <td>{{ Number.isFinite(a.delayMs) ? `${a.delayMs} ms` : '?' }}</td>
          </tr>
        </tbody>
      </table>
    </details>
  </div>
</template>

<style scoped>
.debug {
  margin-top: var(--sp-4);
  padding: var(--sp-2);
  background: var(--color-surface-sunken);
  font-size: var(--fs-sm);
  overflow-x: auto;
}
.debug table {
  border-collapse: collapse;
}
.debug th,
.debug td {
  padding: 0 var(--sp-2);
  text-align: left;
  white-space: nowrap;
}
.not-kept {
  color: var(--color-text-muted);
}
.online {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: var(--sp-4);
  width: 100%;
}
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
}
.field {
  display: flex;
  flex-direction: column;
  gap: var(--sp-1);
  font-size: var(--fs-sm);
}
.px-select {
  min-height: 48px;
  padding: 0 var(--sp-2);
  background: var(--color-surface-sunken);
  color: var(--color-text);
  border: var(--border) solid var(--color-border-dim);
  font: inherit;
  font-size: var(--fs-md);
}
.row {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--sp-3);
}
.code {
  flex: 1 1 200px;
}
.room-code {
  color: var(--color-highlight);
  font-size: clamp(32px, 8vw, 56px);
  letter-spacing: 6px;
  text-align: center;
}
.qr {
  width: min(220px, 60vw);
  height: auto;
  align-self: center;
}
.muted {
  color: var(--color-text-muted);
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
.answer.waiting :deep(.px-input) {
  border-style: dashed;
}
.notice {
  color: var(--color-warm);
}
.over {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--sp-3);
  text-align: center;
}
.over-head {
  color: var(--color-warm);
  font-size: var(--fs-arcade-lg);
}
.over-head.win {
  color: var(--color-success);
}
</style>
