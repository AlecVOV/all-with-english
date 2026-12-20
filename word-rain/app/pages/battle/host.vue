<script setup lang="ts">
/**
 * Live class battle, the teacher's (projector) screen: create a room from a
 * lesson, show its code and QR, start, move from question to question, and
 * show the boss, the answers and the ranking. The answers stay on this
 * device (sessionStorage), never in the Battle row.
 */
import { visibleFolders, visibleLessons } from '../../utils/folderAccess';
import { filterOptionGroups, lessonOptionGroups } from '../../utils/folders';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { Battle, BattlePlayer } from '../../composables/useBattle';
import type { Classroom } from '../../composables/useClassrooms';
import { newRecordId } from '../../utils/mutationBatch';
import { makeQr, type QrCode } from '../../utils/qr';
import { bossKindFor } from '../../composables/useBoss';
import { serverNow } from '../../utils/serverClock';
import { optionsLayout } from '../../utils/fitText';
import { createHostFlow, type HostPatch, type HostStep } from '../../utils/hostFlow';
import { FORM_SHORT, loadFamilies, wordFormQuestions } from '../../utils/wordForm';
import type { BattleForm } from '../../utils/battle';
import {
  activePlayers,
  answeredCount,
  battleTitle,
  MAX_BATTLE_LESSONS,
  mergeLessonWords,
  spreadAcrossLessons,
  AUTO_NEXT_CHOICES,
  AUTO_NEXT_SECONDS,
  DEFAULT_QUESTIONS,
  maxQuestions,
  SPEAK_AT_LABELS,
  speaksOnHost,
  type SpeakAt,
  bossHpFor,
  KIND_LABELS,
  makeQuestions,
  parseQuestions,
  QUESTION_CHOICES,
  QUESTION_KINDS,
  rankPlayers,
  SECONDS_CHOICES,
  totalHits,
  type QuestionKey,
  type QuestionKind,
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
const speech = useSpeech();
/** the projector reads "listen" questions aloud: without text-to-speech that kind is left out */
const canSpeak = speech.supported();

const ready = ref(false);
const lessons = ref<Array<{ id: string; title: string; folderId?: string | null }>>([]);
const { listFolders } = useFolders();
const folders = ref<Array<{ id: string; title: string; order?: number | null }>>([]);
const classes = ref<Classroom[]>([]);
const form = ref({
  /** (multi-lesson) the lessons (units) of the battle, in the order picked: questions mix their words */
  wordSetIds: [] as string[],
  classId: String(route.query.class ?? ''),
  count: DEFAULT_QUESTIONS as number,
  seconds: 20,
  mix: true,
  kinds: ['type'] as QuestionKind[],
  /** (round 11) who reads "listen" questions; phones by default (online classes, projectors without speakers) */
  say: 'phone' as SpeakAt,
  /** (round 11) seconds from the answer to the next question */
  auto: AUTO_NEXT_SECONDS as number,
});
/** (round 11) Word Form questions the chosen lesson can give, by word id: one right answer each (a battle checks one hash) */
const battleForms = ref(new Map<string, BattleForm>());
/** "listen" needs a voice where it is read: the projector's only matters when it reads; "wordform" needs word forms */
const usableKinds = computed(() =>
  QUESTION_KINDS.filter((k) => (k !== 'listen' || form.value.say !== 'host' || canSpeak) && (k !== 'wordform' || battleForms.value.size > 0)),
);
type LessonWord = { id: string; term: string; meaning: string; pos: string | null };
/** words of each picked lesson, loaded once (undefined: still loading; null: could not load) */
const lessonWords = ref(new Map<string, LessonWord[] | null>());
const titleOf = (id: string) => lessons.value.find((l) => l.id === id)?.title ?? '…';
/** the lesson checkboxes, grouped by folder, filtered by the search box */
const lessonQuery = ref('');
const lessonGroups = computed(() => filterOptionGroups(lessonOptionGroups(lessons.value, folders.value), lessonQuery.value));
function wordCountText(id: string): string {
  if (!lessonWords.value.has(id)) return '…';
  const w = lessonWords.value.get(id);
  return w ? `${w.length} từ` : 'lỗi tải';
}
/** every picked lesson's words as one pool (a word in two lessons once) */
const pool = computed(() => mergeLessonWords(form.value.wordSetIds.map((id) => lessonWords.value.get(id) ?? [])));
const allLoaded = computed(() => form.value.wordSetIds.every((id) => lessonWords.value.has(id)));
/** words in the chosen lessons: the question counts above 2 × that are greyed out */
const lessonWordCount = computed<number | null>(() => (form.value.wordSetIds.length && allLoaded.value ? pool.value.length : null));
const kindCount = computed(() => (form.value.mix ? usableKinds.value.length : form.value.kinds.filter((k) => usableKinds.value.includes(k)).length));
const maxCount = computed(() => (lessonWordCount.value === null ? Infinity : maxQuestions(lessonWordCount.value, kindCount.value)));
async function loadLessonWords(id: string) {
  const { words } = await getWordSetWithWords(id).catch(() => ({ words: null }));
  const next = new Map(lessonWords.value);
  next.set(id, words ? words.map((w) => ({ id: w.id, term: w.term, meaning: w.meaning, pos: w.pos ?? null })) : null);
  lessonWords.value = next;
}
watch(
  () => form.value.wordSetIds,
  (ids) => {
    for (const id of ids) if (!lessonWords.value.has(id)) void loadLessonWords(id);
  },
);
watch(
  pool,
  async (words) => {
    if (!words.length) {
      battleForms.value = new Map();
      return;
    }
    const families = await loadFamilies().catch(() => null);
    if (pool.value !== words) return;
    const byTerm = new Map(words.map((w) => [w.term.trim().toLowerCase(), w.id]));
    const forms = new Map<string, BattleForm>();
    for (const q of wordFormQuestions(words, families, { max: 1000 })) {
      const wordId = byTerm.get(q.from.term);
      if (wordId && q.answers.length === 1) forms.set(wordId, { from: FORM_SHORT[q.from.pos], to: FORM_SHORT[q.to], answer: q.answers[0]! });
    }
    battleForms.value = forms;
  },
);
const busy = ref(false);
const error = ref('');

const battle = ref<Battle | null>(null);
const players = ref<BattlePlayer[]>([]);
/** answers for this screen only (sessionStorage), never sent to phones */
const keys = ref<QuestionKey[]>([]);
const qr = ref<QrCode | null>(null);
let stopBattle: (() => void) | null = null;
let stopPlayers: ReturnType<typeof battleApi.watchPlayers> | null = null;

const ANSWERS_KEY = (id: string) => `wordrain:battle-answers:${id}`;

/** saved keys; round-4 saved plain English words */
function loadKeys(id: string): QuestionKey[] {
  try {
    const v = JSON.parse(sessionStorage.getItem(ANSWERS_KEY(id)) ?? '[]') as unknown[];
    return v.map((k) => (typeof k === 'string' ? { term: k, meaning: '' } : (k as QuestionKey)));
  } catch {
    return [];
  }
}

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
/** (round 11) server time each question began on this screen; who still plays is judged from it */
const startedAt = ref<number[]>([]);
const active = computed(() => activePlayers(players.value, index.value, startedAt.value));
const autoSeconds = computed(() => questions.value[0]?.auto ?? AUTO_NEXT_SECONDS);
/** long options: one column (and a smaller font for very long ones), utils/fitText optionsLayout */
const optLayout = computed(() => optionsLayout(current.value?.options));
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
// (round 11) only players still playing count: someone who left or dropped out stops holding the class up after two questions
watch(
  () => answeredCount(active.value, index.value),
  (n) => {
    if (status.value === 'question' && active.value.length > 0 && n >= active.value.length) void reveal();
  },
);
const hurt = ref(false);
watch(hits, (now, before) => {
  if (now > before && status.value === 'question') {
    sound.bossHit();
    hurt.value = true;
    setTimeout(() => (hurt.value = false), 300);
  }
});
watch(status, (s) => {
  music.setScene(s === 'question' ? 'boss' : 'menu');
  // the battle is over: one last look at the players, then stop polling (the screen may stay on the board)
  if (s === 'ended') stopPlayers?.settle();
});

// ---------- setup ----------

async function create() {
  if (busy.value || !form.value.wordSetIds.length) return;
  busy.value = true;
  error.value = '';
  try {
    // read every lesson again: what is played is what is saved now
    const loaded = await Promise.all(form.value.wordSetIds.map((x) => getWordSetWithWords(x)));
    const lists = loaded.map(({ words }) => words.map((w) => ({ id: w.id, term: w.term, meaning: w.meaning, pos: w.pos ?? null })));
    const all = mergeLessonWords(lists);
    if (!all.length) throw new Error(loaded.length > 1 ? 'Các bài này chưa có từ nào.' : 'Bài này chưa có từ nào.');
    const id = newRecordId();
    const kinds = form.value.mix ? usableKinds.value : form.value.kinds.filter((k) => usableKinds.value.includes(k));
    if (!kinds.length) throw new Error('Chọn ít nhất một kiểu câu hỏi.');
    const count = Math.min(form.value.count, maxQuestions(all.length, kinds.length));
    // several lessons: each one gets its share of the questions
    const plain = spreadAcrossLessons(lists, count);
    const made = await makeQuestions(plain, count, id, { kinds, say: form.value.say, auto: form.value.auto, forms: battleForms.value });
    const b = await battleApi.createBattle({
      id,
      // the first lesson stands for the battle (its boss); the title names them all
      wordSetId: loaded[0]!.wordSet.id,
      title: battleTitle(loaded.map(({ wordSet }) => wordSet.title)),
      classId: form.value.classId || null,
      questionCount: made.questions.length,
      seconds: form.value.seconds,
      questions: made.questions,
    });
    keys.value = made.keys;
    sessionStorage.setItem(ANSWERS_KEY(b.id), JSON.stringify(made.keys));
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
  void keepAwake();
}

// ---------- keep the projector awake: this screen runs the battle ----------

let wakeLock: { release: () => Promise<void> } | null = null;
/** the tab was hidden during a battle (its timers slow down there) */
const wasHidden = ref(false);
async function keepAwake() {
  try {
    const wl = (navigator as unknown as { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock;
    if (wl && !wakeLock) wakeLock = await wl.request('screen');
  } catch {
    wakeLock = null; // not allowed or not supported: the warning below still helps
  }
}
function onVisibility() {
  if (!battle.value || status.value === 'ended') return;
  if (document.hidden) wasHidden.value = true;
  else {
    wakeLock = null; // the browser drops the lock when the tab is hidden
    void keepAwake();
    // a step that could not be written: try it again now the tab is back
    flow.retry();
  }
}
/** the network is back: a step that could not be written is tried again */
function onOnline() {
  flow.retry();
}

// ---------- moving the battle along (utils/hostFlow.ts): retries, "Thử lại", next question by itself ----------

const autoLeft = ref(0);
const autoPaused = ref(false);
/** the step that still failed after its retries (the "Thử lại" box) */
const pendingStep = ref<HostStep | null>(null);
const retryingStep = ref(false);
const flow = createHostFlow({
  current: () => (battle.value ? { status: battle.value.status, index: battle.value.questionIndex, count: battle.value.questionCount } : null),
  write: (patch) => setStatus(patch),
  bossHp: () => bossHpFor(players.value.length, battle.value?.questionCount ?? 0),
  questionBegins: (i) => (startedAt.value = [...startedAt.value.slice(0, i), serverNow()]),
  startClock: () => startClock(),
  stopClock: () => stopClock(),
  autoSeconds: () => autoSeconds.value,
  onAutoTick: (left) => (autoLeft.value = left),
  onState: (st) => {
    busy.value = st.busy;
    pendingStep.value = st.pending;
    retryingStep.value = st.retrying;
    autoPaused.value = st.autoPaused;
  },
});
const auto = flow.auto;
const startAuto = () => flow.startAuto();
const toggleAuto = () => flow.toggleAuto();
const PENDING_TEXT: Record<HostStep, string> = {
  start: 'Chưa bắt đầu được trận',
  reveal: 'Chưa lật được đáp án',
  next: 'Chưa qua được câu tiếp',
};

// ---------- "listen" questions: the projector reads the word ----------

function sayCurrent() {
  const k = keys.value[index.value];
  // (round 11) only when this screen is one of the readers
  if (current.value?.kind === 'listen' && speaksOnHost(current.value) && k) speech.speak(k.term, { force: true });
}
watch([status, index], ([s]) => {
  if (s === 'question') setTimeout(sayCurrent, 600);
});
/** what the answer is, in words, for the reveal */
const answerText = computed(() => {
  const q = current.value;
  const k = keys.value[index.value];
  if (!q || !k) return '(không còn trên máy này)';
  if (q.kind === 'truefalse') return k.truth ? 'ĐÚNG' : `SAI — ${q.term} = ${k.meaning || '…'}`;
  if (q.kind === 'choice-meaning') return `${k.term} = ${k.meaning}`;
  if (q.kind === 'wordform') return k.meaning || k.term;
  return k.term;
});

// ---------- running the battle ----------

// ?debug=battle: when this screen asked for each change and when the server wrote it
const debugBattle = route.query.debug === 'battle';
const hostLog = ref<Array<{ status: string; index: number; sentAt: number; wroteAt: number; rttMs: number }>>([]);

/** Write one change of the battle; false when it failed (utils/hostFlow tries again). */
async function setStatus(patch: HostPatch): Promise<boolean> {
  if (!battle.value) return false;
  error.value = '';
  try {
    const sentAt = serverNow();
    const started = performance.now();
    battle.value = await battleApi.updateBattle(battle.value.id, patch);
    if (debugBattle && battle.value.updatedAt) {
      hostLog.value = [
        ...hostLog.value.slice(-59),
        { status: battle.value.status, index: battle.value.questionIndex, sentAt, wroteAt: Date.parse(battle.value.updatedAt), rttMs: Math.round(performance.now() - started) },
      ];
      (window as unknown as { __battleHostLog?: unknown }).__battleHostLog = hostLog.value;
    }
    return true;
  } catch (e) {
    error.value = (e as Error).message;
    return false;
  }
}

function start() {
  if (!battle.value || busy.value) return;
  sound.bossAppear();
  void flow.start();
}

function reveal() {
  return flow.reveal();
}

function next() {
  return flow.next();
}

function newBattle() {
  // drops a step waiting to be tried again, stops the auto advance
  flow.cancel();
  // nothing of this battle may carry into the next one made on this page (its clock, its question start times)
  stopClock();
  timeLeft.value = 0;
  startedAt.value = [];
  hostLog.value = [];
  wasHidden.value = false;
  void wakeLock?.release().catch(() => {});
  wakeLock = null;
  stopBattle?.();
  stopPlayers?.();
  battle.value = null;
  players.value = [];
  keys.value = [];
  void router.replace({ query: {} });
}

onMounted(async () => {
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('online', onOnline);
  await teacher.ensureSession();
  ready.value = true;
  if (!isTeacher.value) return;
  try {
    const { viewer, ready: viewerReady, setTeacherClasses } = useLessonViewer();
    const [l, c, f] = await Promise.all([listWordSets(), listClassrooms(), listFolders().catch(() => null)]);
    setTeacherClasses(c);
    await viewerReady();
    // round 9: community lessons + those in folders of this teacher's classes (utils/folderAccess)
    lessons.value = visibleLessons(l, f, viewer.value).map((x) => ({ id: x.id, title: x.title, folderId: x.folderId }));
    folders.value = visibleFolders(f ?? [], viewer.value);
    classes.value = c;
  } catch (e) {
    error.value = (e as Error).message;
  }
  // back after a reload: pick the running battle up again
  const id = typeof route.query.id === 'string' ? route.query.id : null;
  if (id) {
    const b = await battleApi.getBattle(id).catch(() => null);
    if (b && b.status !== 'ended') {
      keys.value = loadKeys(id);
      attach(b);
      if (b.status === 'question') startClock();
      if (b.status === 'reveal') startAuto();
    }
  }
});

onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', onVisibility);
  window.removeEventListener('online', onOnline);
  flow.cancel();
  void wakeLock?.release().catch(() => {});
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
          <fieldset class="field lessons">
            <legend>Bài học <span class="muted small">(tick 1–{{ MAX_BATTLE_LESSONS }} bài; nhiều bài thì câu hỏi chia đều cho các bài)</span></legend>
            <p class="picked-line" aria-live="polite">
              <template v-if="form.wordSetIds.length">
                Đã chọn {{ form.wordSetIds.length }}/{{ MAX_BATTLE_LESSONS }}:
                <strong>{{ form.wordSetIds.map(titleOf).join(', ') }}</strong>
                <span v-if="lessonWordCount !== null" class="muted">&nbsp;· {{ lessonWordCount }} từ<template v-if="form.wordSetIds.length > 1"> khác nhau</template></span>
                <button type="button" class="link-btn" @click="form.wordSetIds = []">Bỏ chọn hết</button>
              </template>
              <span v-else class="muted">Chưa chọn bài nào.</span>
            </p>
            <input v-if="lessons.length > 8" v-model="lessonQuery" type="search" class="lesson-search px-sunken" placeholder="🔍 Tìm bài…" aria-label="Tìm bài" />
            <div class="lesson-box">
              <p v-if="!lessonGroups.length" class="muted small">{{ lessons.length ? 'Không có bài nào khớp.' : 'Chưa có bài học nào.' }}</p>
              <section v-for="g in lessonGroups" :key="g.label ?? '-'" class="lesson-group">
                <h3 v-if="g.label" class="lesson-group-title">📁 {{ g.label }}</h3>
                <div class="lesson-grid">
                  <label v-for="l in g.options" :key="l.id" class="check lesson-check" :class="{ on: form.wordSetIds.includes(l.id) }">
                    <input
                      v-model="form.wordSetIds"
                      type="checkbox"
                      :value="l.id"
                      :disabled="!form.wordSetIds.includes(l.id) && form.wordSetIds.length >= MAX_BATTLE_LESSONS"
                    />
                    <span class="lesson-name"
                      >{{ l.title }}<span v-if="form.wordSetIds.includes(l.id)" class="wc muted">&nbsp;· {{ wordCountText(l.id) }}</span></span
                    >
                  </label>
                </div>
              </section>
            </div>
          </fieldset>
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
              <PixelButton
                v-for="n in QUESTION_CHOICES"
                :key="n"
                :variant="form.count === n ? 'info' : 'secondary'"
                :aria-pressed="form.count === n"
                :disabled="n > maxCount"
                @click="form.count = n"
                >{{ n }}</PixelButton
              >
            </div>
            <p v-if="lessonWordCount !== null && QUESTION_CHOICES.some((n) => n > maxCount)" class="muted small">
              Bài chỉ có {{ lessonWordCount }} từ: tối đa {{ maxCount }} câu (mỗi từ hỏi tối đa 2 lần, lần sau đổi kiểu câu).
              <template v-if="form.count > maxCount"> Trận sẽ có {{ maxCount }} câu.</template>
            </p>
          </fieldset>
          <fieldset class="field">
            <legend>Câu tiếp theo sau</legend>
            <div class="seg">
              <PixelButton v-for="s in AUTO_NEXT_CHOICES" :key="s" :variant="form.auto === s ? 'info' : 'secondary'" :aria-pressed="form.auto === s" @click="form.auto = s">{{ s }} giây</PixelButton>
            </div>
          </fieldset>
          <fieldset class="field">
            <legend>Giây mỗi câu</legend>
            <div class="seg">
              <PixelButton v-for="s in SECONDS_CHOICES" :key="s" :variant="form.seconds === s ? 'info' : 'secondary'" :aria-pressed="form.seconds === s" @click="form.seconds = s">{{ s }}</PixelButton>
            </div>
          </fieldset>
          <fieldset class="field kinds">
            <legend>Kiểu câu hỏi</legend>
            <label class="check"><input v-model="form.mix" type="radio" :value="true" /> Trộn ngẫu nhiên</label>
            <label class="check"><input v-model="form.mix" type="radio" :value="false" /> Chọn kiểu:</label>
            <div class="kind-list" :class="{ off: form.mix }">
              <label v-for="k in QUESTION_KINDS" :key="k" class="check">
                <input v-model="form.kinds" type="checkbox" :value="k" :disabled="form.mix || !usableKinds.includes(k)" />
                {{ KIND_LABELS[k] }}
              </label>
            </div>
            <p v-if="!canSpeak && form.say === 'host'" class="muted small">Trình duyệt này không đọc được tiếng Anh nên bỏ kiểu "Nghe gõ".</p>
            <p v-if="form.wordSetIds.length && allLoaded && !battleForms.size" class="muted small">"Biến đổi từ" cần loại từ trong bài (ví dụ beauty - noun - vẻ đẹp).</p>
          </fieldset>
          <fieldset class="field">
            <legend>Câu "Nghe gõ": phát âm ở</legend>
            <div class="seg">
              <PixelButton v-for="(label, at) in SPEAK_AT_LABELS" :key="at" :variant="form.say === at ? 'info' : 'secondary'" :aria-pressed="form.say === at" @click="form.say = at as SpeakAt">{{ label }}</PixelButton>
            </div>
            <p class="muted small">Điện thoại: mỗi em tự nghe (tai nghe, lớp học trực tuyến, máy chiếu không có loa). Máy chiếu: cả lớp nghe chung.</p>
          </fieldset>
          <PixelButton type="submit" variant="success" size="lg" :disabled="busy || !form.wordSetIds.length">{{ busy ? 'Đang tạo…' : '⚔ Tạo phòng' }}</PixelButton>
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
      <p v-if="wasHidden && status !== 'ended'" class="warn-bar" role="alert">
        Giữ màn hình này mở để trận chạy tiếp: màn này điều khiển cả trận.
        <button type="button" class="link" @click="wasHidden = false">Đã hiểu</button>
      </p>

      <PixelPanel v-if="status === 'ended'" tone="accent" class="final">
        <BattleEnd :ranked="ranked" :boss-kind="bossKind" :boss-down="bossDown" :hp-left="hpLeft" :hp-max="hpMax" big />
        <PixelButton variant="success" @click="newBattle">⚔ Trận mới</PixelButton>
      </PixelPanel>

      <div v-else class="arena">
        <div class="boss-side">
          <BattleBoss :kind="bossKind" :hp-left="hpLeft" :hp-max="hpMax" :hurt="hurt" />
        </div>

        <PixelPanel v-if="current" tone="accent" class="q">
          <p class="q-count font-arcade">Q{{ index + 1 }}/{{ battle.questionCount }}</p>
          <BattlePrompt :q="current" big />
          <ul v-if="current.options" class="opts" :class="{ 'one-col': optLayout.columns === 1, small: optLayout.small }" aria-label="Các lựa chọn">
            <li
              v-for="(o, i) in current.options"
              :key="i"
              class="opt px-sunken"
              :class="{ right: status === 'reveal' && (o === keys[index]?.term || o === keys[index]?.meaning) }"
            >
              <span class="opt-k font-arcade">{{ 'ABCD'[i] }}</span> <span class="opt-text">{{ o }}</span>
            </li>
          </ul>
          <template v-if="status === 'question'">
            <p class="q-time font-arcade" :class="{ urgent: timeLeft <= 5 }" role="timer">{{ timeLeft }}</p>
            <p class="q-answered">
              <span class="font-arcade">{{ answered }}</span>/{{ active.length }} em đã trả lời
              <template v-if="active.length < players.length"> ({{ players.length - active.length }} em đã rời hoặc mất mạng, không chờ)</template>
            </p>
            <div class="row">
              <PixelButton v-if="current.kind === 'listen' && speaksOnHost(current)" variant="info" @click="sayCurrent">🔊 Đọc lại</PixelButton>
              <PixelButton @click="reveal">Hiện đáp án</PixelButton>
            </div>
          </template>
          <template v-else>
            <p class="q-answer">Đáp án: <strong>{{ answerText }}</strong></p>
            <p class="q-answered">{{ rightNow.length }}/{{ players.length }} em trả lời đúng<template v-if="rightNow.length">: {{ rightNow.map((p) => p.name).join(', ') }}</template></p>
            <p class="auto" role="timer">
              <template v-if="autoPaused">Đã tạm dừng</template>
              <template v-else>{{ index + 1 >= battle.questionCount ? 'Kết thúc trận' : 'Câu tiếp' }} sau <span class="font-arcade">{{ autoLeft }}</span>…</template>
            </p>
            <div class="row">
              <PixelButton @click="toggleAuto">{{ autoPaused ? '▶ Chạy tiếp' : '❚❚ Tạm dừng' }}</PixelButton>
              <PixelButton variant="primary" size="lg" :disabled="busy" @click="auto.skip()">{{ index + 1 >= battle.questionCount ? 'Kết thúc luôn' : 'Qua luôn ►' }}</PixelButton>
            </div>
          </template>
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

    <!-- a step that could not be written, even after retrying: the battle waits for this -->
    <PixelPanel v-if="battle && pendingStep" tone="accent" class="step-failed" role="alert">
      <p class="step-failed-text">⚠ {{ PENDING_TEXT[pendingStep] }} (mạng?). Học sinh đang chờ.</p>
      <PixelButton variant="primary" size="lg" @click="flow.retry()">↻ Thử lại</PixelButton>
      <p class="muted small">Có mạng lại thì máy tự thử lại.</p>
    </PixelPanel>
    <p v-else-if="battle && retryingStep" class="muted" role="status">Chưa ghi được, đang thử lại<span class="blink">…</span></p>
    <p v-if="error" class="alert" role="alert">{{ error }}</p>
    <details v-if="debugBattle && hostLog.length" class="debug px-sunken" open>
      <summary>debug=battle (máy chiếu)</summary>
      <table>
        <thead>
          <tr><th>Q</th><th>status</th><th>sent (server)</th><th>written</th><th>round trip</th></tr>
        </thead>
        <tbody>
          <tr v-for="(h, i) in hostLog" :key="i">
            <td>{{ h.index + 1 }}</td>
            <td>{{ h.status }}</td>
            <td>{{ new Date(h.sentAt).toISOString().slice(11, 23) }}</td>
            <td>{{ new Date(h.wroteAt).toISOString().slice(11, 23) }}</td>
            <td>{{ h.rttMs }} ms</td>
          </tr>
        </tbody>
      </table>
    </details>
  </main>
</template>

<style scoped>
.step-failed {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--sp-3);
  margin-top: var(--sp-4);
  padding: var(--sp-4);
  text-align: center;
}
.step-failed-text {
  font-size: var(--fs-lg);
}
.kinds {
  flex-basis: 100%;
}
.check {
  display: inline-flex;
  align-items: center;
  gap: var(--sp-2);
  min-height: 40px;
  margin-right: var(--sp-4);
  font-size: var(--fs-md);
}
.check input {
  width: 20px;
  height: 20px;
  accent-color: var(--color-accent);
}
.kind-list {
  display: flex;
  flex-wrap: wrap;
  padding-left: var(--sp-6);
}
.kind-list.off {
  opacity: 0.55;
}
.small {
  font-size: var(--fs-sm);
}
.warn-bar {
  margin-bottom: var(--sp-4);
  padding: var(--sp-2) var(--sp-4);
  background: var(--color-accent);
  color: var(--color-text-on-accent);
}
.warn-bar .link {
  margin-left: var(--sp-2);
  padding: 0;
  background: none;
  border: 0;
  color: inherit;
  font: inherit;
  text-decoration: underline;
  cursor: pointer;
}
.final {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--sp-5);
  padding: var(--sp-8) var(--sp-4);
}
.opts {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  /* every option as tall as the tallest: a long meaning does not make the grid uneven */
  grid-auto-rows: 1fr;
  gap: var(--sp-2);
  width: 100%;
}
.opts.one-col {
  grid-template-columns: minmax(0, 1fr);
}
.opts.small .opt {
  font-size: var(--fs-md);
}
.opt {
  display: flex;
  align-items: center;
  min-width: 0;
  gap: var(--sp-2);
  padding: var(--sp-2) var(--sp-3);
  background: var(--color-surface-sunken);
  border: 2px solid var(--color-border-dim);
  font-size: var(--fs-lg);
  text-align: left;
}
.opt.right {
  border: var(--border) solid var(--color-success);
}
.opt.right::after {
  content: '✓';
  margin-left: auto;
  color: var(--color-success);
}
.opt-k {
  flex: none;
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  background: var(--color-shadow);
  color: var(--color-on-shadow);
  font-size: var(--fs-arcade-sm);
}
.row {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: var(--sp-3);
}
.auto {
  color: var(--color-text-muted);
  font-size: var(--fs-lg);
}
.auto .font-arcade {
  color: var(--color-highlight);
}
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
.lessons {
  flex: 1 1 100%;
  min-width: 0;
}
.picked-line {
  margin: 0 0 var(--sp-2);
  font-size: var(--fs-md);
  overflow-wrap: anywhere;
}
.link-btn {
  margin-left: var(--sp-2);
  padding: 0;
  border: 0;
  background: none;
  color: var(--color-info);
  font: inherit;
  font-size: var(--fs-sm);
  text-decoration: underline;
  cursor: pointer;
}
.lesson-search {
  width: min(100%, 360px);
  margin-bottom: var(--sp-2);
  padding: var(--sp-1) var(--sp-3);
  border: var(--border) solid var(--color-outline);
  background: var(--color-surface-sunken);
  font: inherit;
  font-size: var(--fs-md);
}
.lesson-box {
  max-height: 320px;
  overflow-y: auto;
  padding: var(--sp-2) var(--sp-3);
  border: 2px solid var(--color-border-dim);
}
.lesson-group + .lesson-group {
  margin-top: var(--sp-2);
}
.lesson-group-title {
  margin: 0 0 var(--sp-1);
  color: var(--color-text-muted);
  font-size: var(--fs-sm);
  font-weight: normal;
}
.lesson-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  column-gap: var(--sp-4);
}
.lesson-check {
  min-width: 0;
  min-height: 36px;
  margin-right: 0;
}
.lesson-check:has(input:disabled) {
  opacity: 0.5;
}
.lesson-check.on .lesson-name {
  font-weight: bold;
}
.lesson-name {
  min-width: 0;
  overflow-wrap: anywhere;
}
.wc {
  font-size: var(--fs-sm);
  font-weight: normal;
  white-space: nowrap;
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
  font-size: var(--fs-xl);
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
.debug {
  margin-top: var(--sp-4);
  padding: var(--sp-2);
  background: var(--color-surface-sunken);
  font-size: var(--fs-sm);
  overflow-x: auto;
}
.debug th,
.debug td {
  padding: 0 var(--sp-2);
  text-align: left;
  white-space: nowrap;
}
.opt-text {
  min-width: 0;
  overflow-wrap: break-word;
  line-height: 1.15;
}
</style>
