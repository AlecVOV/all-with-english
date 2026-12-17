<script setup lang="ts">
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue';
import {
  blankMask,
  blockMask,
  isPrefixMatch,
  LIFE_POINTS,
  LIVES,
  pickChoices,
  GAME_SPEEDS,
  GAME_STYLES,
  normalizeAnswer,
  typedProgress,
  copyTileState,
  SPEED_LABELS,
  WRONG_POINTS,
  type FallingWord,
  type GameRule,
  type GameStyle,
  type GameSpeed,
  type GameWord,
  type PowerType,
} from '../composables/useGameState';
import { BOSS_NAMES, BOSS_SECONDS, bossKindFor, pickBossWords, type BossOutcome } from '../composables/useBoss';
import { isTouchDevice, listenSubmitAction } from '../utils/inputModel';
import { blockLeft } from '../utils/fitText';
import { lookupWord } from '../utils/dictionary';
import { browserStore } from '../utils/localStore';

const props = defineProps<{
  words: GameWord[];
  /** preselect a way of playing (e.g. /play/<id>?style=copy from the games page) */
  initialStyle?: GameStyle;
}>();

export interface GameResult {
  /** words typed correctly */
  cleared: number;
  /** points, with combo multipliers */
  points: number;
  /** longest run of correct answers */
  maxCombo: number;
  speed: GameSpeed;
  rule: GameRule;
  style: GameStyle;
  /** the round ended on the last life (lives rule) */
  outOfLives: boolean;
  misses: number;
  /** wrong answers (picked meaning or typed word matching nothing on screen) */
  wrong: number;
  seconds: number;
  /** false when the player ended the round early */
  completed: boolean;
  /** words not yet typed correctly when the round ended */
  left: number;
  /** ids of the words that reached the ground at least once */
  missedIds: string[];
  /** the boss fight after a cleared round; null when there was none */
  boss: BossOutcome | null;
}

const emit = defineEmits<{
  finished: [GameResult];
}>();

const SPEED_KEY = 'wordrain:speed';
const RULE_KEY = 'wordrain:rule';
const RULE_OPTIONS: { value: GameRule; label: string; hint: string }[] = [
  { value: 'practice', label: 'Luyện tập', hint: 'Trượt bao nhiêu cũng được, từ trượt sẽ rơi lại.' },
  { value: 'lives', label: `${LIVES} mạng`, hint: `Để ${LIVES} từ chạm đất là GAME OVER.` },
];

const STYLE_KEY = 'wordrain:style';
const STYLE_OPTIONS: { value: GameStyle; label: string; hint: string }[] = [
  { value: 'type', label: 'Gõ từ', hint: 'Từ rơi hiện nghĩa tiếng Việt, gõ từ tiếng Anh.' },
  { value: 'reverse', label: 'Chọn nghĩa', hint: 'Từ rơi hiện tiếng Anh, bấm đúng nghĩa (phím 1–4).' },
  {
    value: 'listen',
    label: 'Nghe chép',
    hint: 'Máy đọc từ thấp nhất, gõ lại đúng chính tả. Nghe lại: bấm 🔊 hoặc bấm vào khối.',
  },
  {
    value: 'copy',
    label: 'Gõ theo',
    hint: 'Từ rơi hiện sẵn chữ tiếng Anh: gõ theo từng chữ, đủ cả từ thì Enter để bắn. Vỡ khối sẽ hiện nghĩa, phiên âm và đọc to từ.',
  },
];

function loadSavedStyle(): GameStyle {
  try {
    const saved = localStorage.getItem(STYLE_KEY);
    if ((GAME_STYLES as readonly string[]).includes(saved ?? '')) return saved as GameStyle;
  } catch {
    // storage unavailable — default style
  }
  return 'type';
}

function loadSavedRule(): GameRule {
  try {
    if (localStorage.getItem(RULE_KEY) === 'lives') return 'lives';
  } catch {
    // storage unavailable — default rule
  }
  return 'practice';
}
const SPEED_OPTIONS = GAME_SPEEDS.map((value) => ({ value, label: SPEED_LABELS[value] }));

function loadSavedSpeed(): GameSpeed {
  try {
    const saved = localStorage.getItem(SPEED_KEY);
    if ((GAME_SPEEDS as readonly string[]).includes(saved ?? '')) return saved as GameSpeed;
  } catch {
    // localStorage unavailable (private mode etc.) — fall back to default
  }
  return 'medium';
}

const game = useGameState();
const boss = useBoss();
const music = useMusic();
const sound = useSound();
const themeFx = useThemeFx();
const speech = useSpeech();
const { fxOn, speakOn } = useSettings();

const typed = ref('');
const inputRef = ref<{ focus: () => void; commit: () => string } | null>(null);
const gameRef = ref<HTMLElement | null>(null);
/** phones/tablets: Enter on an empty field does not replay the word (see listenSubmitAction) */
const touch = isTouchDevice();
const resumeRef = ref<{ focus: () => void } | null>(null);
const quitRef = ref<{ focus: () => void } | null>(null);
const fieldRef = ref<HTMLElement | null>(null);
const shake = ref(false);
const started = ref(false);
const selectedSpeed = ref<GameSpeed>(loadSavedSpeed());
const selectedRule = ref<GameRule>(loadSavedRule());
const ruleHint = computed(() => RULE_OPTIONS.find((r) => r.value === selectedRule.value)?.hint ?? '');
const selectedStyle = ref<GameStyle>(props.initialStyle ?? loadSavedStyle());
const styleHint = computed(() => STYLE_OPTIONS.find((s) => s.value === selectedStyle.value)?.hint ?? '');
const reverse = computed(() => selectedStyle.value === 'reverse');
const listen = computed(() => selectedStyle.value === 'listen');
const copy = computed(() => selectedStyle.value === 'copy');
/** The listening game needs text-to-speech and sound. */
const canListen = speech.supported();
const voiceStatus = speech.voiceStatus;
const { soundOn } = useSettings();

// ---------- boss phase ----------

/** The boss is on screen (intro, fight, or its win/lose banner). */
const bossPhase = computed(() => boss.status.value !== 'idle');
/** "WARNING" banner before the clock starts */
const bossIntro = ref(false);
/** A round is in progress: words falling, or the boss fight. */
const playing = computed(() => game.isRunning.value || boss.active.value);
const paused = computed(() => game.isPaused.value || boss.paused.value);
const bossSecondsLeft = computed(() => Math.ceil(boss.timeLeft.value));
const bossBonus = computed(() => (boss.status.value === 'won' ? (boss.outcome()?.bonus ?? 0) : 0));
const bossHurt = ref(false);
const bossKind = computed(() => bossKindFor(props.words));
/** the word the time ran out on, shown with its answer */
const bossMissed = computed(() => (boss.status.value === 'lost' ? (boss.words.value[boss.index.value] ?? null) : null));
const bossRef = ref<HTMLElement | null>(null);
/** when the win/lose banner has been seen long enough to show the results */
let bossEndAt = 0;
let bossIntroTimer: ReturnType<typeof setTimeout> | null = null;

const BOSS_INTRO_MS = 1800;
const BOSS_BANNER_MS = 2600;

function startBoss() {
  const list = pickBossWords(props.words, game.missedIds.value);
  if (!list.length) return false;
  boss.start(list);
  bossIntro.value = true;
  sound.bossAppear();
  music.setScene('boss');
  bossIntroTimer = setTimeout(() => {
    bossIntroTimer = null;
    bossIntro.value = false;
    nextTick(focusAnswer);
  }, BOSS_INTRO_MS);
  typed.value = '';
  nextTick(focusAnswer);
  return true;
}

function endBoss(won: boolean) {
  bossEndAt = performance.now() + BOSS_BANNER_MS;
  typed.value = '';
  music.setScene('menu');
  if (won) sound.bossWin();
  else {
    sound.bossLose();
    groundFlash.value = true;
    fieldShake.value = true;
    setTimeout(() => {
      groundFlash.value = false;
      fieldShake.value = false;
    }, 300);
  }
}

// listening: each boss word is read out too (its meaning stays hidden)
watch(
  () => (bossIntro.value ? null : boss.current.value?.id),
  (id) => {
    if (id && listen.value) sayLater(boss.current.value!.term, 300);
  },
);

// beep for each of the last 3 seconds
watch(bossSecondsLeft, (now, before) => {
  if (boss.active.value && !boss.paused.value && now < before && now <= 3 && now > 0) sound.tick();
});

function chooseStyle(style: GameStyle) {
  selectedStyle.value = style;
  sound.blip();
  try {
    localStorage.setItem(STYLE_KEY, style);
  } catch {
    // ignore — persistence is a convenience
  }
}

function chooseRule(rule: GameRule) {
  selectedRule.value = rule;
  sound.blip();
  try {
    localStorage.setItem(RULE_KEY, rule);
  } catch {
    // ignore — persistence is a convenience
  }
}

// ---------- field size (falling words move with transform, in px) ----------

const fieldHeight = ref(400);
const fieldWidth = ref(800);
let resizeObserver: ResizeObserver | null = null;
const BLOCK_HEIGHT = 44;
const GROUND_HEIGHT = 8;

/** Phones get wider blocks (CSS .block max-width), long phrases need the room. */
const blockMaxFrac = computed(() => (fieldWidth.value <= 448 ? 0.8 : 0.7));
/** Room for a block's text: max width minus padding and border (see .block). */
const blockTextWidth = computed(() => fieldWidth.value * blockMaxFrac.value - (fieldWidth.value <= 448 ? 24 : 32));

/**
 * Measured width of each falling block, read once per frame before Vue
 * patches the DOM (no forced layout). blockLeft() clamps each block inside
 * the field by its real width, so a long word never pokes out of a side.
 */
const blockWidths = ref(new Map<number, number>());
function measureBlocks() {
  const field = fieldRef.value;
  if (!field) return;
  const seen = new Set<number>();
  for (const el of field.querySelectorAll<HTMLElement>('[data-fall-id]')) {
    const id = Number(el.dataset.fallId);
    seen.add(id);
    if (blockWidths.value.get(id) !== el.offsetWidth) blockWidths.value.set(id, el.offsetWidth);
  }
  for (const id of blockWidths.value.keys()) if (!seen.has(id)) blockWidths.value.delete(id);
}
function blockStyle(w: FallingWord) {
  const width = blockWidths.value.get(w.fallId);
  // first frame, before it is measured: the CSS anchor (left x%, back by x% of its width)
  if (width === undefined) return { left: `${w.x}%`, transform: `translate(-${w.x}%, ${yToPx(w.y)}px)` };
  return { left: `${blockLeft(w.x, width, fieldWidth.value)}px`, transform: `translateY(${yToPx(w.y)}px)` };
}

/** y (0–100, 100 = touching the ground) → px from the field's top. */
function yToPx(y: number) {
  return (Math.min(y, 100) / 100) * Math.max(0, fieldHeight.value - BLOCK_HEIGHT - GROUND_HEIGHT);
}

// ---------- HUD ----------

const shownPoints = computed(() => game.points.value + bossBonus.value);

const total = computed(() => props.words.length);
const left = computed(() => game.remaining.value.length + game.falling.value.length);
const pad = (n: number, width: number) => String(Math.min(n, 10 ** width - 1)).padStart(width, '0');
const PROGRESS_CELLS = 20;
const filledCells = computed(() =>
  total.value ? Math.round((game.cleared.value / total.value) * PROGRESS_CELLS) : 0,
);

// ---------- prefix highlight: which falling words could the typed text become ----------

const matchingIds = computed(() => {
  const ids = new Set<number>();
  if (reverse.value) return ids;
  for (const w of game.falling.value) if (isPrefixMatch(w.term, typed.value)) ids.add(w.fallId);
  return ids;
});
/** The lowest falling word: the one the meaning buttons are about in reverse mode. */
const lowest = computed(() => {
  let best: FallingWord | null = null;
  for (const w of game.falling.value) if (!best || w.y > best.y) best = w;
  return best;
});
/** The word a correct answer would hit: the lowest matching one (reverse: the lowest). */
/**
 * Gõ theo: the word being copied stays the target through a typo (its wrong
 * letter flashes red) instead of losing the highlight; it changes only when
 * the typed text fits another word, or the field is cleared.
 */
let copyTarget: number | null = null;
const targetId = computed(() => {
  if (reverse.value) return lowest.value?.fallId ?? null;
  let best: { id: number; y: number } | null = null;
  for (const w of game.falling.value) {
    if (matchingIds.value.has(w.fallId) && (!best || w.y > best.y)) best = { id: w.fallId, y: w.y };
  }
  if (!copy.value) return best?.id ?? null;
  if (!typed.value.trim()) copyTarget = null;
  else if (best) copyTarget = best.id;
  else if (!game.falling.value.some((w) => w.fallId === copyTarget)) copyTarget = null;
  return copyTarget;
});

/** Gõ theo: letter states of the target word (done / wrong / todo). */
const copyProgress = computed(() => {
  if (!copy.value || targetId.value === null) return null;
  const w = game.falling.value.find((f) => f.fallId === targetId.value);
  return w ? typedProgress(w.term, typed.value) : null;
});
function copyTileClass(w: FallingWord, i: number) {
  if (targetId.value !== w.fallId || !copyProgress.value) return undefined;
  return copyTileState(copyProgress.value, i);
}
const showLetter = (ch: string) => ch;

// ---------- reverse mode: meaning buttons for the lowest word ----------

const choices = ref<string[]>([]);
const choiceRefs = ref<Array<{ focus: () => void } | null>>([]);
const choiceShake = ref(false);
/** the meaning button just pressed wrongly (red + ✗ for a moment) */
const wrongChoice = ref<number | null>(null);
let wrongChoiceTimer: ReturnType<typeof setTimeout> | null = null;
// New buttons only when the lowest word changes, so they never reshuffle
// while the student is reading them.
watch(
  () => lowest.value?.fallId,
  () => {
    const w = lowest.value;
    if (reverse.value && w) choices.value = pickChoices(w, props.words);
  },
);

// ---------- listening: read the lowest word aloud ----------

let sayTimer: ReturnType<typeof setTimeout> | null = null;
/** the first word was already read by startGame() */
let skipNextSay = false;
/** Read a word for the listening game (after a short gap, so a hit's own word is heard first). */
function sayLater(term: string, delayMs = 0) {
  if (sayTimer) clearTimeout(sayTimer);
  sayTimer = setTimeout(() => {
    sayTimer = null;
    speech.speak(term, { force: true });
  }, delayMs);
}

/** The word to hear now: the boss word, or the lowest falling one. */
function sayAgain() {
  const term = bossPhase.value ? boss.current.value?.term : lowest.value?.term;
  if (term) sayLater(term);
}

watch(
  () => lowest.value?.fallId,
  (now, before) => {
    if (!listen.value || !game.isRunning.value || game.isPaused.value || !lowest.value) return;
    if (skipNextSay) {
      skipNextSay = false;
      return;
    }
    sayLater(lowest.value.term, before === undefined ? 0 : 700);
  },
);

function handleChoice(meaning: string | undefined, index = -1) {
  if (meaning === undefined || !lowest.value) return;
  const before = game.multiplier.value;
  const hit = game.submitMeaning(meaning);
  if (hit) {
    fireAt(hit, game.lastGain.value);
    speech.speak(hit.term);
    if (game.multiplier.value > before) sound.combo();
  } else {
    wrongChoice.value = index >= 0 ? index : choices.value.indexOf(meaning);
    if (wrongChoiceTimer) clearTimeout(wrongChoiceTimer);
    wrongChoiceTimer = setTimeout(() => (wrongChoice.value = null), 600);
    choiceShake.value = true;
    setTimeout(() => (choiceShake.value = false), 250);
  }
}

// Every wrong answer (button or typed): the same buzz, field shake and a
// "-1" / heart-lost flash, whatever the style (useGameState.penalizeWrong).
const wrongFlash = ref<{ id: number; text: string } | null>(null);
watch(
  () => game.lastWrong.value?.id,
  () => {
    const w = game.lastWrong.value;
    if (!w) return;
    sound.wrong();
    fieldShake.value = true;
    setTimeout(() => (fieldShake.value = false), 300);
    wrongFlash.value = { id: w.id, text: w.penalty === 'life' ? '-1 ♥' : `-${WRONG_POINTS}` };
    setTimeout(() => {
      if (wrongFlash.value?.id === w.id) wrongFlash.value = null;
    }, 900);
  },
);

/** Where the keyboard goes while playing: the answer box, or the first meaning button. */
function focusAnswer() {
  if (reverse.value && !bossPhase.value) choiceRefs.value[0]?.focus();
  else inputRef.value?.focus();
}

/** fallId → what the block shows under its meaning (see blockMask). */
const masks = computed(() => {
  const out = new Map<number, string>();
  if (reverse.value || copy.value) return out;
  for (const w of game.falling.value) {
    // listening: the blanks are all the block shows, so they are always there
    const m = blockMask(w.term, w.y, typed.value, targetId.value === w.fallId) ?? (listen.value ? blankMask(w.term) : null);
    if (m !== null) out.set(w.fallId, m);
  }
  return out;
});

// ---------- cannon: aims at the word being typed, fires on a correct answer ----------

// The barrel pivots this far above the ground (see .gun / .barrel in CSS).
const GUN_PIVOT_ABOVE_GROUND = 18;
const gunAngle = ref(0); // degrees, 0 = straight up
const firing = ref(false);

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Box of a falling block, relative to the field's padding box (what absolute children use). */
function blockBox(fallId: number): Box | null {
  const field = fieldRef.value;
  const el = field?.querySelector<HTMLElement>(`[data-fall-id="${fallId}"]`);
  if (!field || !el) return null;
  const f = field.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  return {
    left: r.left - f.left - field.clientLeft,
    top: r.top - f.top - field.clientTop,
    width: r.width,
    height: r.height,
  };
}

/** Box of the boss sprite, relative to the field (same frame as blockBox). */
function bossBox(): Box | null {
  const field = fieldRef.value;
  const el = bossRef.value;
  if (!field || !el) return null;
  const f = field.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  return { left: r.left - f.left - field.clientLeft, top: r.top - f.top - field.clientTop, width: r.width, height: r.height };
}

/** Shoot the boss: beam, burst on its body, hurt flash. */
function fireAtBoss(gain: number) {
  const box = bossBox();
  if (!box) return;
  const cx = box.left + box.width / 2;
  const cy = box.top + box.height * 0.6;
  const p = gunPivot();
  const id = ++effectCounter;
  gunAngle.value = angleTo(cx, cy);
  firing.value = true;
  setTimeout(() => (firing.value = false), 120);
  shots.value.push({ id, x: p.x, y: p.y, len: Math.hypot(cx - p.x, cy - p.y), angle: (Math.atan2(cy - p.y, cx - p.x) * 180) / Math.PI });
  sound.shoot();
  setTimeout(() => {
    addBurst(cx, cy, gain);
    sound.bossHit();
    bossHurt.value = true;
    setTimeout(() => (bossHurt.value = false), 300);
  }, SHOT_TRAVEL_MS);
  setTimeout(() => {
    shots.value = shots.value.filter((sh) => sh.id !== id);
  }, 300);
}

function gunPivot() {
  const field = fieldRef.value;
  const w = field?.clientWidth ?? 0;
  const h = field?.clientHeight ?? fieldHeight.value;
  return { x: w / 2, y: h - GROUND_HEIGHT - GUN_PIVOT_ABOVE_GROUND };
}

/** Degrees to rotate an up-pointing barrel so it points at (x, y). */
function angleTo(x: number, y: number) {
  const p = gunPivot();
  return (Math.atan2(x - p.x, p.y - y) * 180) / Math.PI;
}

/** Called every frame: follow the current target, or rest pointing up. */
function aimGun() {
  if (bossPhase.value) {
    const box = bossBox();
    gunAngle.value = box ? angleTo(box.left + box.width / 2, box.top + box.height / 2) : 0;
    return;
  }
  const id = targetId.value;
  const box = id === null ? null : blockBox(id);
  gunAngle.value = box ? angleTo(box.left + box.width / 2, box.top + box.height / 2) : 0;
}

// ---------- effects ----------

interface Burst {
  id: number;
  cx: number;
  cy: number;
  /** points this hit earned */
  gain: number;
}
interface Shot {
  id: number;
  x: number;
  y: number;
  len: number;
  angle: number; // degrees, 0 = pointing right
}
interface Ghost extends Box {
  id: number;
  text: string;
}
const bursts = ref<Burst[]>([]);
const shots = ref<Shot[]>([]);
const ghosts = ref<Ghost[]>([]);
let effectCounter = 0;
/** Hold the result screen briefly so the last word's shot is seen. */
let finishHoldUntil = 0;
const PARTICLES = Array.from({ length: 8 }, (_, i) => {
  const angle = (i / 8) * Math.PI * 2;
  return { dx: `${Math.round(Math.cos(angle) * 40)}px`, dy: `${Math.round(Math.sin(angle) * 40)}px` };
});

function addBurst(cx: number, cy: number, gain: number) {
  const id = ++effectCounter;
  bursts.value.push({ id, cx, cy, gain });
  setTimeout(() => {
    bursts.value = bursts.value.filter((b) => b.id !== id);
  }, 700);
}

/**
 * The word was typed correctly: game state has already removed it, but its
 * block is still in the DOM until the next render, so measure it now, leave a
 * "ghost" copy in its place, fire a beam from the cannon, then blow it up.
 */
const SHOT_TRAVEL_MS = 150;
function fireAt(hit: FallingWord, gain: number) {
  const box =
    blockBox(hit.fallId) ??
    // fallback (should not happen): estimate from the word's position
    { left: ((fieldRef.value?.clientWidth ?? 0) * hit.x) / 100 - 60, top: yToPx(hit.y), width: 120, height: BLOCK_HEIGHT };
  const cx = box.left + box.width / 2;
  const cy = box.top + box.height / 2;
  const p = gunPivot();
  const id = ++effectCounter;

  gunAngle.value = angleTo(cx, cy);
  firing.value = true;
  setTimeout(() => (firing.value = false), 120);
  shots.value.push({
    id,
    x: p.x,
    y: p.y,
    len: Math.hypot(cx - p.x, cy - p.y),
    angle: (Math.atan2(cy - p.y, cx - p.x) * 180) / Math.PI,
  });
  ghosts.value.push({ id, ...box, text: reverse.value || listen.value || copy.value ? hit.term : hit.meaning });
  if (copy.value) showWordInfo(hit, cx, box.top);
  sound.shoot();
  finishHoldUntil = performance.now() + SHOT_TRAVEL_MS + 350;

  setTimeout(() => {
    ghosts.value = ghosts.value.filter((g) => g.id !== id);
    addBurst(cx, cy, gain);
    sound.hit();
    // the theme's own little celebration where the word was (viewport coordinates)
    const f = fieldRef.value?.getBoundingClientRect();
    if (f) themeFx.celebrate('correct', { x: f.left + cx, y: f.top + cy });
  }, SHOT_TRAVEL_MS);
  setTimeout(() => {
    shots.value = shots.value.filter((sh) => sh.id !== id);
  }, 300);
}

// ---------- Gõ theo: what the word means, once its block breaks ----------

interface InfoGhost {
  id: number;
  /** centre x and top of the broken block, in field px */
  x: number;
  y: number;
  term: string;
  meaning: string;
  ipa: string | null;
}
const infoGhosts = ref<InfoGhost[]>([]);
const INFO_MS = 2800;
/** about the bubble's height: its bottom edge never goes above this (field px) */
const INFO_MIN_TOP = 120;
/** Meaning + IPA float up from the broken block for a few seconds; the word is read aloud. Never blocks play. */
function showWordInfo(hit: FallingWord, x: number, y: number) {
  const id = ++effectCounter;
  const fieldW = fieldRef.value?.clientWidth ?? 0;
  // keep the bubble (up to 240px wide) inside the field
  const cx = Math.min(Math.max(x, 120), Math.max(120, fieldW - 120));
  // the bubble sits above the block (it is drawn upwards): keep it inside the field near the top
  infoGhosts.value.push({ id, x: cx, y: Math.max(INFO_MIN_TOP, y - 8), term: hit.term, meaning: hit.meaning, ipa: null });
  if (infoGhosts.value.length > 3) infoGhosts.value.shift();
  speech.speak(hit.term, { force: true });
  void lookupWord(browserStore(), hit.term).then((info) => {
    const g = infoGhosts.value.find((x) => x.id === id);
    if (g && info?.ipa) g.ipa = info.ipa;
  });
  setTimeout(() => {
    infoGhosts.value = infoGhosts.value.filter((g) => g.id !== id);
  }, INFO_MS);
}

// ---------- power-ups ----------

const POWER_BADGE: Record<PowerType, string> = { freeze: 'ICE', double: 'x2', life: '1UP', bomb: 'BOMB' };
const powerToast = ref<{ id: number; text: string; type: PowerType } | null>(null);
const boom = ref(false);
watch(
  () => game.lastPower.value?.id,
  () => {
    const p = game.lastPower.value;
    if (!p) return;
    sound.power(p.type);
    const text =
      p.type === 'freeze'
        ? 'FREEZE!'
        : p.type === 'double'
          ? 'x2 POINTS!'
          : p.type === 'life'
            ? game.lives.value !== null
              ? '+1 LIFE!'
              : `+${LIFE_POINTS} BONUS!`
            : 'BOOM!';
    powerToast.value = { id: p.id, text, type: p.type };
    setTimeout(() => {
      if (powerToast.value?.id === p.id) powerToast.value = null;
    }, 1400);
    if (p.type === 'bomb') {
      boom.value = true;
      setTimeout(() => (boom.value = false), 250);
    }
  },
);
const POWER_SAY: Record<PowerType, string> = {
  freeze: 'Đóng băng: từ ngừng rơi trong 5 giây',
  double: 'Nhân đôi điểm trong 10 giây',
  life: 'Thêm mạng',
  bomb: 'Bom: dọn sạch màn hình, các từ quay lại hàng chờ',
};

// Ground flash is capped well under 3 flashes per second (WCAG 2.3.1).
const groundFlash = ref(false);
const fieldShake = ref(false);
let lastFlashAt = 0;
watch(
  () => game.misses.value,
  (now, before) => {
    if (!game.isRunning.value || now <= before) return;
    sound.miss();
    const t = performance.now();
    if (t - lastFlashAt < 400) return;
    lastFlashAt = t;
    groundFlash.value = true;
    fieldShake.value = true;
    setTimeout(() => {
      groundFlash.value = false;
      fieldShake.value = false;
    }, 300);
  },
);

// Key click on every character added (not on deletes).
watch(typed, (now, before) => {
  if (now.length > before.length) sound.key();
});

// ---------- loop ----------

let rafId: number | null = null;
let lastTs: number | null = null;

function stopLoop() {
  if (rafId !== null) cancelAnimationFrame(rafId);
  rafId = null;
}

function startLoop() {
  stopLoop();
  lastTs = null;
  rafId = requestAnimationFrame(loop);
}

function loop(ts: number) {
  if (lastTs === null) lastTs = ts;
  const dt = (ts - lastTs) / 1000;
  lastTs = ts;

  game.tick(dt);

  if (game.isFinished.value) {
    // let the final shot play out before the boss or the result screen
    if (performance.now() < finishHoldUntil) {
      rafId = requestAnimationFrame(loop);
      return;
    }
    // a cleared round ends with the boss (quitting or running out of lives does not)
    if (game.isCompleted.value && boss.status.value === 'idle' && startBoss()) {
      rafId = requestAnimationFrame(loop);
      return;
    }
    if (boss.active.value) {
      if (!bossIntro.value && boss.tick(dt)) endBoss(false);
    } else if (!bossPhase.value || performance.now() >= bossEndAt) {
      emitFinished();
      return;
    }
  }

  measureBlocks();
  aimGun();

  if (paused.value) {
    rafId = null;
    return;
  }

  rafId = requestAnimationFrame(loop);
}

function emitFinished() {
  emit('finished', {
    cleared: game.cleared.value,
    points: game.points.value + (boss.outcome()?.bonus ?? 0),
    maxCombo: game.maxCombo.value,
    speed: selectedSpeed.value,
    rule: selectedRule.value,
    style: selectedStyle.value,
    outOfLives: game.outOfLives.value,
    misses: game.misses.value,
    wrong: game.wrong.value,
    seconds: game.elapsedSeconds.value,
    completed: game.isCompleted.value,
    left: game.leftAtEnd.value,
    missedIds: [...game.missedIds.value],
    boss: boss.outcome() && { ...boss.outcome()!, kind: bossKind.value },
  });
}

/** Pause; focus "Chơi tiếp", or "Kết thúc, xem kết quả" when the player asked to quit. */
function pauseGame(focusQuit = false) {
  if (boss.active.value) boss.pause();
  else game.pause();
  speech.stop();
  stopLoop();
  nextTick(() => (focusQuit ? quitRef.value : resumeRef.value)?.focus());
}

function resumeGame() {
  if (boss.active.value) boss.resume();
  else game.resume();
  startLoop();
  nextTick(focusAnswer);
}

// Missed words go back into the queue forever, so a word the student cannot
// type would otherwise keep the round going with no way to see the results.
function quitGame() {
  stopLoop();
  boss.giveUp();
  game.finish(false);
  emitFinished();
}

// rAF stops in a hidden tab but the spawn timer would not, so freeze the whole
// round when the student switches tab or locks the phone, and let them resume.
function handleVisibilityChange() {
  if (document.hidden && playing.value && !paused.value) pauseGame();
}

// Esc pauses a running round and resumes a paused one. Left alone while a
// native <dialog> or popover (volume) is open: Esc belongs to it (closes it).
function overlayOpen(): boolean {
  if (document.querySelector('dialog[open]')) return true;
  try {
    return document.querySelector(':popover-open') !== null;
  } catch {
    return false; // browser without popover support
  }
}

function handleKeydown(e: KeyboardEvent) {
  if (e.defaultPrevented || e.isComposing || e.repeat) return;
  if (!started.value || !playing.value || overlayOpen()) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    if (paused.value) resumeGame();
    else pauseGame();
    return;
  }
  // reverse mode: 1–4 pick a meaning (not while typing in a field)
  if (!reverse.value || bossPhase.value || game.isPaused.value || e.altKey || e.ctrlKey || e.metaKey) return;
  if ((e.target as HTMLElement | null)?.closest('input, textarea, select')) return;
  const n = Number(e.key);
  if (Number.isInteger(n) && n >= 1 && n <= choices.value.length) {
    e.preventDefault();
    handleChoice(choices.value[n - 1], n - 1);
  }
}

function startGame(speed: GameSpeed) {
  selectedSpeed.value = speed;
  try {
    localStorage.setItem(SPEED_KEY, speed);
  } catch {
    // ignore — persistence is a convenience, not a requirement
  }
  started.value = true;
  sound.unlock();
  sound.start();
  music.setScene('game');
  game.start(props.words, speed, { rule: selectedRule.value, powerUps: true });
  // iOS only lets speech start from a tap: say the first word right here
  if (listen.value && lowest.value) {
    skipNextSay = true;
    speech.speak(lowest.value.term, { force: true });
  }
  startLoop();
  nextTick(() => {
    observeField();
    focusAnswer();
    // the whole game (HUD, field, answer box) fits the visible height: show it all
    gameRef.value?.scrollIntoView({ block: 'start' });
  });
}

/** What is in the answer field right now: read from the element, the model can lag behind an IME. */
function currentAnswer(): string {
  return inputRef.value?.commit() ?? typed.value;
}

function handleSubmit() {
  const answer = currentAnswer();
  if (listen.value) {
    const action = listenSubmitAction(answer, touch);
    if (action === 'replay') sayAgain();
    if (action !== 'submit') return;
  }
  if (bossPhase.value) {
    submitBoss();
    return;
  }
  // Gõ theo: Enter fires only once the word is complete; half a word just
  // nudges (no penalty), a word with a wrong letter counts as wrong
  if (copy.value && copyProgress.value && !copyProgress.value.complete && !copyProgress.value.wrong) {
    shake.value = true;
    setTimeout(() => (shake.value = false), 250);
    return;
  }
  const before = game.multiplier.value;
  const hit = game.submit(answer);
  if (hit) {
    fireAt(hit, game.lastGain.value);
    if (!copy.value) speech.speak(hit.term);
    if (game.multiplier.value > before) sound.combo();
  } else if (answer.trim()) {
    // sound and field shake come from the lastWrong watcher
    shake.value = true;
    setTimeout(() => (shake.value = false), 250);
  }
  typed.value = '';
}

function submitBoss() {
  // the field stays enabled (and focused) through the whole boss phase, so the
  // phone keyboard never closes: answers outside the fight are just dropped
  if (bossIntro.value || !boss.active.value) {
    typed.value = '';
    return;
  }
  const word = boss.current.value;
  const r = boss.submit(currentAnswer());
  if (r === 'hit' || r === 'won') {
    fireAtBoss(r === 'won' ? bossBonus.value : 0);
    if (word) speech.speak(word.term);
    if (r === 'won') endBoss(true);
  } else if (r === 'wrong') {
    sound.wrong();
    shake.value = true;
    setTimeout(() => (shake.value = false), 250);
  }
  typed.value = '';
}

function observeField() {
  if (!fieldRef.value || resizeObserver) return;
  resizeObserver = new ResizeObserver(([entry]) => {
    if (!entry) return;
    fieldHeight.value = entry.contentRect.height;
    fieldWidth.value = entry.contentRect.width;
  });
  resizeObserver.observe(fieldRef.value);
}

function toggleFx() {
  fxOn.value = !fxOn.value;
}

function toggleSpeak() {
  speakOn.value = !speakOn.value;
}

onMounted(() => {
  document.addEventListener('visibilitychange', handleVisibilityChange);
  window.addEventListener('keydown', handleKeydown);
});

onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', handleVisibilityChange);
  window.removeEventListener('keydown', handleKeydown);
  speech.stop();
  resizeObserver?.disconnect();
  stopLoop();
  if (bossIntroTimer) clearTimeout(bossIntroTimer);
  if (sayTimer) clearTimeout(sayTimer);
  boss.reset();
  game.reset();
  music.setScene('menu');
});

defineExpose({ restart: () => startGame(selectedSpeed.value) });
</script>

<template>
  <div ref="gameRef" class="game" :class="{ playing: started }" :data-fit-viewport="started ? '' : undefined">
    <!-- ===== attract screen: pick a speed ===== -->
    <PixelPanel v-if="!started" tone="accent" class="attract px-sunken">
      <p class="insert-coin font-arcade blink" aria-hidden="true">INSERT COIN</p>
      <h2 class="press-start font-arcade">PRESS START</h2>
      <p class="stage-info"><span class="font-arcade num">{{ pad(total, 2) }}</span> từ đang chờ rơi</p>
      <!-- page content shown before the choices, e.g. the student's name and class -->
      <slot name="before" />
      <p id="rule-label" class="speed-label">Luật chơi:</p>
      <div class="rule-options" role="group" aria-labelledby="rule-label" aria-describedby="rule-hint">
        <PixelButton
          v-for="opt in RULE_OPTIONS"
          :key="opt.value"
          :variant="opt.value === selectedRule ? 'info' : 'secondary'"
          :aria-pressed="opt.value === selectedRule"
          @click="chooseRule(opt.value)"
        >
          {{ opt.label }}
        </PixelButton>
      </div>
      <p id="rule-hint" class="hint">{{ ruleHint }}</p>
      <p id="style-label" class="speed-label">Cách chơi:</p>
      <div class="rule-options" role="group" aria-labelledby="style-label" aria-describedby="style-hint">
        <PixelButton
          v-for="opt in STYLE_OPTIONS"
          :key="opt.value"
          :variant="opt.value === selectedStyle ? 'info' : 'secondary'"
          :aria-pressed="opt.value === selectedStyle"
          :disabled="opt.value === 'listen' && !canListen"
          @click="chooseStyle(opt.value)"
        >
          {{ opt.label }}
        </PixelButton>
      </div>
      <p id="style-hint" class="hint">{{ styleHint }}</p>
      <p v-if="!canListen" class="hint">Trình duyệt này không đọc được tiếng Anh nên chưa chơi được "Nghe chép".</p>
      <p v-else-if="listen && !soundOn" class="hint warn">Đang tắt âm thanh: bật nút loa ở góc trên để nghe được từ.</p>
      <p v-else-if="listen && voiceStatus === 'no-english'" class="hint warn" role="alert">
        Máy này chưa có giọng đọc tiếng Anh nên sẽ không nghe được từ. Trên Android: Cài đặt → Quản lý chung → Chuyển văn bản thành giọng nói,
        tải giọng English rồi mở lại trang.
      </p>
      <p id="speed-label" class="speed-label">Chọn tốc độ rơi:</p>
      <div class="speed-options" role="group" aria-labelledby="speed-label">
        <PixelButton
          v-for="opt in SPEED_OPTIONS"
          :key="opt.value"
          size="lg"
          :variant="opt.value === selectedSpeed ? 'primary' : 'secondary'"
          @click="startGame(opt.value)"
        >
          {{ opt.label }}
        </PixelButton>
      </div>
      <p class="hint">Các lựa chọn được nhớ cho lần sau.</p>
      <p class="hint powers-hint">
        Từ <span class="gold">vàng</span> là vật phẩm:
        <span class="badge-inline font-arcade">ICE</span> đóng băng,
        <span class="badge-inline font-arcade">x2</span> nhân đôi điểm,
        <span class="badge-inline font-arcade">1UP</span> thêm mạng,
        <span class="badge-inline font-arcade">BOMB</span> dọn màn. Cuối bài có BOSS!
      </p>
      <!-- extra actions from the page, e.g. the share button -->
      <slot name="attract" />
    </PixelPanel>

    <!-- ===== playing ===== -->
    <template v-else>
      <div class="hud font-arcade px-sunken">
        <div class="hud-stats">
          <p class="stat"><span class="k">SCORE</span> <span class="v">{{ pad(shownPoints, 4) }}</span></p>
          <p class="stat" :class="{ hot: game.multiplier.value > 1 }">
            <span class="k">COMBO</span> <span class="v">{{ pad(game.combo.value, 2) }}</span>
            <span v-if="game.multiplier.value > 1" class="mult">x{{ game.multiplier.value }}</span>
          </p>
          <p class="stat"><span class="k">MISS</span> <span class="v miss">{{ pad(game.misses.value, 2) }}</span></p>
          <p class="stat"><span class="k">LEFT</span> <span class="v">{{ pad(left, 2) }}</span></p>
          <p v-if="game.freezeLeft.value > 0" class="stat power-chip ice">
            ICE <span class="v">{{ Math.ceil(game.freezeLeft.value) }}</span>
          </p>
          <p v-if="game.doubleLeft.value > 0" class="stat power-chip double">
            x2 <span class="v">{{ Math.ceil(game.doubleLeft.value) }}</span>
          </p>
          <p v-if="game.lives.value !== null" class="stat lives">
            <span class="k">LIFE</span>
            <span class="hearts" aria-hidden="true">
              <svg
                v-for="n in LIVES"
                :key="n"
                class="heart"
                :class="{ lost: n > (game.lives.value ?? 0) }"
                viewBox="0 0 7 6"
                width="14"
                height="12"
                shape-rendering="crispEdges"
              >
                <path fill="currentColor" d="M1 0h2v1h1V0h2v1h1v2H6v1H5v1H4v1H3V5H2V4H1V3H0V1h1z" />
              </svg>
            </span>
            <span class="sr-only">còn {{ game.lives.value }} mạng</span>
          </p>
        </div>
        <div class="hud-row">
          <div
            class="progress px-progress"
            role="progressbar"
            aria-label="Tiến độ"
            :aria-valuenow="game.cleared.value"
            aria-valuemin="0"
            :aria-valuemax="total"
          >
            <span v-for="n in PROGRESS_CELLS" :key="n" class="cell" :class="{ on: n <= filledCells }" />
          </div>
          <button type="button" class="hud-btn px-surface" :aria-pressed="fxOn" title="Hiệu ứng CRT và nền chuyển động" @click="toggleFx">
            CRT
          </button>
          <button
            v-if="speech.supported()"
            type="button"
            class="hud-btn px-surface"
            :aria-pressed="speakOn"
            title="Đọc to từ vừa gõ đúng (cần bật âm thanh)"
            @click="toggleSpeak"
          >
            VOICE
          </button>
          <button v-if="playing" type="button" class="hud-btn pause px-surface" title="Tạm dừng (Esc)" @click="pauseGame()">
            <svg viewBox="0 0 8 8" width="16" height="16" aria-hidden="true" shape-rendering="crispEdges">
              <path fill="currentColor" d="M1 1h2v6H1zM5 1h2v6H5z" />
            </svg>
            <span class="sr-only">Tạm dừng</span>
          </button>
          <button v-if="playing" type="button" class="hud-btn quit px-surface" @click="pauseGame(true)">
            <span class="font-pixel-text">Kết thúc</span>
          </button>
        </div>
      </div>

      <div
        ref="fieldRef"
        class="field"
        :class="{ shaking: fieldShake, crt: fxOn, reverse: reverse && !bossPhase, 'boss-on': bossPhase, frozen: game.freezeLeft.value > 0, boom }"
      >
        <div class="rain" aria-hidden="true" />

        <div
          v-for="w in game.falling.value"
          :key="w.fallId"
          class="block px-surface"
          :class="{
            match: matchingIds.has(w.fallId),
            target: targetId === w.fallId,
            danger: w.y > 75,
            golden: !!w.power,
            listen,
            speaking: listen && lowest?.fallId === w.fallId,
          }"
          :data-fall-id="w.fallId"
          :style="blockStyle(w)"
          @click="listen && speech.speak(w.term, { force: true })"
        >
          <span v-if="w.power" class="badge font-arcade" :title="POWER_SAY[w.power]">{{ POWER_BADGE[w.power] }}</span>
          <span v-if="listen" class="speaker" aria-hidden="true">
            <svg viewBox="0 0 16 16" width="20" height="20" shape-rendering="crispEdges">
              <path fill="currentColor" d="M1 6h3v4H1zM4 5h2v6H4zM6 3h2v10H6zM8 1h2v14H8zM12 5h1v6h-1zM14 3h1v10h-1z" />
            </svg>
          </span>
          <LetterTiles
            v-else-if="copy"
            class="copy-tiles font-arcade"
            :text="normalizeAnswer(w.term)"
            :width="blockTextWidth"
            :max-px="26"
            :min-px="12"
            :gap-px="2"
            :show="showLetter"
            :tile-class="(_ch: string, i: number) => copyTileClass(w, i)"
          />
          <span v-else v-fit-text="{ width: blockTextWidth, min: 14 }" class="meaning" :class="{ term: reverse }">{{ reverse ? w.term : w.meaning }}</span>
          <!-- typed letters + one blank per letter left ("ap___"); first letter as a hint low down ("a____") -->
          <span
            v-if="masks.has(w.fallId)"
            v-fit-text="{ width: blockTextWidth - 8, min: 7 }"
            class="mask font-arcade"
            :class="{ hint: targetId !== w.fallId }"
            aria-hidden="true"
            >{{ masks.get(w.fallId) }}</span
          >
        </div>

        <!-- a word just hit stays in place for the beam's travel time, then explodes -->
        <div
          v-for="g in ghosts"
          :key="`ghost-${g.id}`"
          class="block ghost px-surface"
          :style="{ left: g.left + 'px', top: g.top + 'px', width: g.width + 'px', minHeight: g.height + 'px' }"
          aria-hidden="true"
        >
          <span v-fit-text="{ width: g.width - 24, min: 14 }" class="meaning">{{ g.text }}</span>
        </div>

        <div
          v-for="g in infoGhosts"
          :key="`info-${g.id}`"
          class="info-ghost px-surface"
          :style="{ left: g.x + 'px', top: g.y + 'px' }"
          aria-hidden="true"
        >
          <span class="info-term font-arcade">{{ g.term }}</span>
          <span v-if="g.ipa" class="info-ipa">{{ g.ipa }}</span>
          <span class="info-meaning">{{ g.meaning }}</span>
        </div>
        <p class="sr-only" aria-live="polite">{{ infoGhosts.length ? `${infoGhosts.at(-1)!.term}: ${infoGhosts.at(-1)!.meaning}` : '' }}</p>

        <div
          v-for="sh in shots"
          :key="`shot-${sh.id}`"
          class="beam"
          :style="{ left: sh.x + 'px', top: sh.y + 'px', width: sh.len + 'px', rotate: `${sh.angle}deg` }"
          aria-hidden="true"
        />

        <div v-for="b in bursts" :key="b.id" class="burst" :style="{ left: b.cx + 'px', top: b.cy + 'px' }" aria-hidden="true">
          <span v-for="(p, i) in PARTICLES" :key="i" class="particle" :style="{ '--dx': p.dx, '--dy': p.dy }" />
          <span v-if="b.gain > 0" class="plus font-arcade" :class="{ combo: b.gain > 1 }">+{{ b.gain }}</span>
        </div>

        <p v-if="wrongFlash" :key="`wrong-${wrongFlash.id}`" class="wrong-flash font-arcade" aria-hidden="true">{{ wrongFlash.text }}</p>
        <p class="sr-only" aria-live="assertive">{{ wrongFlash ? (wrongFlash.text.includes('♥') ? 'Sai, mất 1 mạng' : 'Sai, bị trừ điểm') : '' }}</p>
        <p v-if="powerToast" :key="powerToast.id" class="power-toast font-arcade" :class="powerToast.type" aria-hidden="true">
          {{ powerToast.text }}
        </p>
        <p class="sr-only" aria-live="polite">{{ powerToast ? POWER_SAY[powerToast.type] : '' }}</p>

        <!-- ===== boss fight ===== -->
        <div v-if="bossPhase" class="boss-zone">
          <div class="boss-hp" aria-hidden="true">
            <span class="hp-k font-arcade">{{ BOSS_NAMES[bossKind] }}</span>
            <span class="hp-bar">
              <span v-for="n in boss.words.value.length" :key="n" class="hp-cell" :class="{ on: n > boss.defeated.value }" />
            </span>
          </div>

          <div
            ref="bossRef"
            class="boss-sprite"
            :class="{ hurt: bossHurt, dead: boss.status.value === 'won', gone: boss.status.value === 'lost', intro: bossIntro }"
            aria-hidden="true"
          >
            <BossSprite :kind="bossKind" />
          </div>

          <div v-if="bossIntro" class="boss-banner warn px-sunken" role="alert">
            <p class="banner-big font-arcade blink">WARNING!</p>
            <p class="banner-vi">Boss xuất hiện! Gõ lại từ bị đảo chữ, mỗi từ {{ BOSS_SECONDS }} giây.</p>
          </div>

          <div v-else-if="boss.current.value" class="boss-card px-surface" :class="{ urgent: boss.timeLeft.value <= 3 }">
            <p class="sr-only" aria-live="polite">
              Từ {{ boss.index.value + 1 }} trên {{ boss.words.value.length }}: chữ bị đảo {{ boss.current.value.scrambled }}<template v-if="!listen">, nghĩa {{ boss.current.value.meaning }}</template>
            </p>
            <p class="boss-count font-arcade" aria-hidden="true">{{ boss.index.value + 1 }}/{{ boss.words.value.length }}</p>
            <p class="scrambled font-arcade" aria-hidden="true">
              <LetterTiles :key="boss.index.value" :text="boss.current.value.scrambled" :max-px="34" :min-px="16" :stagger="0.04" />
            </p>
            <button v-if="listen" type="button" class="replay boss-replay px-surface" @click="sayAgain">
              <svg viewBox="0 0 16 16" width="20" height="20" aria-hidden="true" shape-rendering="crispEdges">
                <path fill="currentColor" d="M1 6h3v4H1zM4 5h2v6H4zM6 3h2v10H6zM8 1h2v14H8zM12 5h1v6h-1zM14 3h1v10h-1z" />
              </svg>
              Nghe lại
            </button>
            <p v-else v-fit-text="{ min: 18 }" class="boss-meaning">{{ boss.current.value.meaning }}</p>
            <div class="boss-timer" role="timer" :aria-label="`Còn ${bossSecondsLeft} giây`">
              <span class="timer-bar"><span class="timer-fill" :style="{ width: `${(boss.timeLeft.value / BOSS_SECONDS) * 100}%` }" /></span>
              <span class="timer-num font-arcade" aria-hidden="true">{{ bossSecondsLeft }}</span>
            </div>
          </div>

          <div v-else-if="boss.status.value === 'won'" class="boss-banner win px-sunken" role="status">
            <p class="banner-big font-arcade">BOSS DEFEATED!</p>
            <p class="banner-vi">Tuyệt vời! Thưởng <strong class="font-arcade">+{{ bossBonus }}</strong> điểm.</p>
          </div>

          <div v-else-if="bossMissed" class="boss-banner lose px-sunken" role="status">
            <p class="banner-big font-arcade">TIME UP!</p>
            <p class="banner-vi">Boss đã trốn thoát. Từ đúng là <strong class="answer-word">{{ bossMissed.term }}</strong>.</p>
          </div>
        </div>

        <div class="gun" :class="{ firing }" aria-hidden="true">
          <div class="barrel" :style="{ transform: `rotate(${gunAngle}deg)` }" />
          <div class="turret" />
        </div>

        <div class="ground" :class="{ flash: groundFlash }" />

        <div v-if="paused" class="pause-overlay px-sunken" role="dialog" aria-modal="true" aria-labelledby="pause-title">
          <p class="paused font-arcade blink" aria-hidden="true">PAUSED</p>
          <p id="pause-title" class="pause-title">Tạm dừng</p>
          <PixelButton ref="resumeRef" variant="primary" size="lg" @click="resumeGame">▶ Chơi tiếp</PixelButton>
          <PixelButton ref="quitRef" variant="danger" @click="quitGame">Kết thúc, xem kết quả</PixelButton>
          <p class="pause-hint">Bấm <kbd class="font-arcade">ESC</kbd> để chơi tiếp</p>
        </div>
      </div>

      <div
        v-if="reverse && !bossPhase"
        v-show="!game.isPaused.value"
        class="choices"
        :class="{ shake: choiceShake }"
        role="group"
        aria-label="Chọn nghĩa của từ thấp nhất (phím 1–4)"
      >
        <PixelButton
          v-for="(c, i) in choices"
          :key="i"
          :ref="(el) => (choiceRefs[i] = el as { focus: () => void } | null)"
          class="choice"
          :class="{ wrong: wrongChoice === i }"
          variant="secondary"
          :disabled="!lowest"
          @click="handleChoice(c, i)"
        >
          <span class="choice-key font-arcade" aria-hidden="true">{{ wrongChoice === i ? '✗' : i + 1 }}</span>
          <span class="choice-text">{{ c }}</span>
        </PixelButton>
      </div>
      <form v-else v-show="!paused" class="input-row" :class="{ shake }" @submit.prevent="handleSubmit">
        <PixelInput
          ref="inputRef"
          v-model="typed"
          size="lg"
          class="answer"
          type="text"
          autocomplete="off"
          autocapitalize="off"
          autocorrect="off"
          spellcheck="false"
          enterkeyhint="send"
          :aria-label="bossPhase ? 'Gõ lại từ đúng để đánh boss' : listen ? 'Gõ từ vừa nghe' : copy ? 'Gõ theo từ đang rơi, đủ từ thì Enter' : 'Gõ từ tiếng Anh'"
          :placeholder="bossPhase ? 'Gõ từ đúng...' : listen ? 'Gõ từ vừa nghe...' : copy ? 'Gõ theo...' : 'Gõ từ tiếng Anh...'"
        />
        <button
          v-if="listen"
          type="button"
          class="replay px-surface"
          :title="touch ? 'Nghe lại' : 'Nghe lại (Enter khi ô trống)'"
          @pointerdown.prevent
          @click="sayAgain"
        >
          <svg viewBox="0 0 16 16" width="24" height="24" aria-hidden="true" shape-rendering="crispEdges">
            <path fill="currentColor" d="M1 6h3v4H1zM4 5h2v6H4zM6 3h2v10H6zM8 1h2v14H8zM12 5h1v6h-1zM14 3h1v10h-1z" />
          </svg>
          <span class="sr-only">Nghe lại</span>
        </button>
        <PixelButton type="submit" variant="primary" size="lg" @pointerdown.prevent>Gửi</PixelButton>
      </form>
      <p v-if="listen && (speech.speakFailed.value || voiceStatus === 'no-english')" class="hint warn speak-warn" role="alert">
        Máy không đọc được tiếng Anh (chưa có giọng English hoặc trình duyệt chặn). Thử bấm 🔊, hoặc tải giọng English trong cài đặt máy.
      </p>
    </template>
  </div>
</template>

<style scoped>
.game {
  display: flex;
  flex-direction: column;
  gap: var(--sp-3);
}
/* Playing: HUD, field and answer box together fill the visible height
   (--vvh: keyboard excluded, plugins/viewport.client.ts), so the answer box
   sits right above a phone keyboard and nothing needs scrolling. The field
   takes whatever is left. */
.game.playing {
  height: var(--vvh);
  padding: var(--sp-2) 0;
}
.game.playing > :not(.field) {
  flex: none;
}
/* keyboard open on a phone: a slimmer HUD leaves the field more room */
@media (max-height: 560px) {
  .game.playing .hud {
    gap: var(--sp-1);
    padding: var(--sp-1) var(--sp-2);
  }
  .game.playing .hud-btn {
    min-height: 32px;
  }
}

/* ---------- attract screen ---------- */
.attract {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--sp-4);
  padding: var(--sp-10) var(--sp-4);
  text-align: center;
  background-color: var(--color-surface-sunken);
  background-image: var(--pattern-stars);
}
.insert-coin {
  font-size: var(--fs-arcade-sm);
  color: var(--color-danger);
}
.press-start {
  font-size: var(--fs-arcade-xl);
  line-height: 1.3;
  color: var(--color-highlight);
  text-shadow: 4px 4px 0 var(--color-shadow);
}
.stage-info,
.speed-label {
  font-size: var(--fs-md);
}
.num {
  color: var(--color-info);
  font-size: var(--fs-arcade-md);
}
.rule-options {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: var(--sp-3);
}
.speed-options {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: var(--sp-4);
}
.hint {
  font-size: var(--fs-sm);
  color: var(--color-text-muted);
}

/* ---------- HUD ---------- */
.hud {
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
  padding: var(--sp-3);
  background: var(--color-surface-sunken);
  border: var(--border) solid var(--color-border-dim);
}
.hud-stats {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: var(--sp-2) var(--sp-4);
  font-size: var(--fs-arcade-sm);
}
.stat .k {
  color: var(--color-text-muted);
}
.stat .v {
  color: var(--color-highlight);
}
.stat .v.miss {
  color: var(--color-danger);
}
.hearts {
  display: inline-flex;
  gap: 2px;
  margin-left: var(--sp-1);
  vertical-align: middle;
}
.heart {
  color: var(--color-danger);
}
.heart.lost {
  color: var(--color-border-dim);
}
.stat .mult {
  margin-left: var(--sp-1);
  padding: 2px var(--sp-1);
  background: var(--color-accent);
  color: var(--color-text-on-light);
}
.hud-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-2);
}
/* phones: the progress bar takes a row of its own, the buttons share the next */
@media (max-width: 480px) {
  .hud-row .progress {
    flex-basis: 100%;
  }
  .hud-btn.quit {
    margin-left: auto;
  }
}
.progress {
  flex: 1;
  display: grid;
  grid-template-columns: repeat(20, 1fr);
  gap: 2px;
  height: 16px;
  padding: 2px;
  border: 2px solid var(--color-border-dim);
}
.cell {
  background: var(--color-surface);
}
.cell.on {
  background: var(--color-fill-success);
}
.hud-btn {
  min-height: 40px;
  padding: 0 var(--sp-2);
  background: var(--color-surface);
  color: var(--color-text-muted);
  border: var(--border) solid var(--color-border-dim);
  font-family: var(--font-arcade);
  font-size: var(--fs-arcade-xs);
  font-size-adjust: none;
  cursor: pointer;
}
.hud-btn[aria-pressed='true'] {
  color: var(--color-info);
  border-color: var(--color-info);
}
.hud-btn.quit {
  color: var(--color-danger);
  white-space: nowrap;
}
.hud-btn.pause {
  display: grid;
  place-items: center;
  min-width: 40px;
  color: var(--color-highlight);
}
.font-pixel-text {
  font-family: var(--font-pixel);
  font-size: var(--fs-sm);
}

/* ---------- field ---------- */
.field {
  position: relative;
  flex: 1 1 auto;
  width: 100%;
  min-height: 120px;
  max-height: 820px;
  overflow: hidden;
  background-color: var(--color-field);
  background-image:
    var(--pattern-stars),
    linear-gradient(var(--color-field-grid) 1px, transparent 1px),
    linear-gradient(90deg, var(--color-field-grid) 1px, transparent 1px);
  background-size: 128px 128px, 16px 16px, 16px 16px;
  border: var(--border) solid var(--color-border);
  box-shadow: var(--shadow-lg);
}
.rain {
  position: absolute;
  inset: -96px 0 0 0;
  background-image: var(--pattern-rain);
  background-size: 96px 96px;
  pointer-events: none;
}
@keyframes rain-fall {
  to {
    transform: translateY(96px);
  }
}
@media (prefers-reduced-motion: no-preference) {
  html:not(.fx-off) .rain {
    animation: rain-fall 0.8s steps(12) infinite;
  }
}

.block {
  position: absolute;
  top: 0;
  z-index: 1;
  /* max-content: an absolute box at left: 90% would otherwise only get the
     last 10% of the field and break its word one letter per line */
  width: max-content;
  max-width: 70%;
  min-height: 44px;
  padding: var(--sp-1) var(--sp-3);
  background: var(--color-surface);
  color: var(--color-text);
  border: var(--border) solid var(--color-border);
  box-shadow: var(--shadow);
  font-size: var(--fs-md);
  line-height: 1.2;
  text-align: center;
  /* never break inside a word: phrases wrap at spaces, long words get a
     smaller font instead (v-fit-text) */
  overflow-wrap: normal;
  word-break: normal;
  will-change: transform;
}
@media (max-width: 480px) {
  .block {
    max-width: 80%;
    min-height: 36px;
    padding: 2px var(--sp-2);
    font-size: var(--fs-sm);
  }
}
.block.danger {
  border-color: var(--color-warm);
}
.block.match {
  border-color: var(--color-info);
}
.block.target {
  z-index: 2;
  background: var(--color-accent);
  color: var(--color-text-on-light);
  border-color: var(--color-shadow);
}
.meaning {
  display: block;
}
.mask {
  display: block;
  margin-top: var(--sp-1);
  padding: 2px var(--sp-1);
  background: var(--color-shadow);
  color: var(--color-on-shadow);
  font-size: var(--fs-arcade-sm);
  letter-spacing: 2px;
  /* keeps the blanks' spaces, wraps a phrase between its words */
  white-space: pre-wrap;
  font-size-adjust: none;
}
/* hint shown without typing: cyan, so it reads as "given", not "typed" */
.mask.hint {
  color: var(--color-on-shadow-alt);
}

/* ---------- Gõ theo ---------- */
.copy-tiles {
  width: auto;
}
/* todo: dark, raised (a hard shadow under it); done: bright, pressed down
   (no shadow, moved down, thick underline), so typed letters show without
   relying on color; next: a blinking caret under the letter to type */
.copy-tiles :deep(.tile) {
  position: relative;
  background: var(--color-copy-todo-bg);
  color: var(--color-copy-todo-fg);
  border: 2px solid var(--color-copy-todo-bg);
  box-shadow: 0 2px 0 var(--color-shadow);
}
.copy-tiles :deep(.tile.done) {
  background: var(--color-copy-done-bg);
  color: var(--color-copy-done-fg);
  border-color: var(--color-shadow);
  border-bottom-width: 4px;
  border-bottom-color: var(--color-copy-done-fg);
  box-shadow: none;
  transform: translateY(2px);
}
.copy-tiles :deep(.tile.wrong) {
  background: var(--color-copy-wrong-bg);
  color: var(--color-copy-wrong-fg);
  border-color: var(--color-shadow);
}
.copy-tiles :deep(.tile.next)::after {
  content: '';
  position: absolute;
  left: 10%;
  right: 10%;
  bottom: -7px;
  height: 3px;
  background: var(--color-copy-todo-bg);
  box-shadow: 0 0 0 1px var(--color-copy-done-bg);
}
@keyframes caret-blink {
  50% {
    opacity: 0;
  }
}
@media (prefers-reduced-motion: no-preference) {
  .copy-tiles :deep(.tile.next)::after {
    animation: caret-blink 1s steps(1) infinite;
  }
}
@keyframes letter-wrong {
  25% {
    transform: translateY(-3px);
  }
  75% {
    transform: translateY(3px);
  }
}
@media (prefers-reduced-motion: no-preference) {
  .copy-tiles :deep(.tile.wrong) {
    animation: letter-wrong 0.3s steps(4) 2;
  }
}
/* meaning + IPA rising from a broken block */
.info-ghost {
  position: absolute;
  z-index: 5;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  width: max-content;
  max-width: 240px;
  padding: var(--sp-1) var(--sp-3);
  transform: translate(-50%, -100%);
  background: var(--color-surface);
  color: var(--color-text);
  border: 2px solid var(--color-outline);
  box-shadow: var(--shadow);
  text-align: center;
  pointer-events: none;
  animation: info-rise 2.8s steps(14) forwards;
}
.info-term {
  color: var(--color-highlight);
  font-size: var(--fs-arcade-sm);
}
.info-ipa {
  color: var(--color-info);
  font-family: var(--font-read);
  font-size: var(--fs-read);
}
.info-meaning {
  font-size: var(--fs-md);
  line-height: 1.1;
}
@keyframes info-rise {
  0% {
    opacity: 0;
    transform: translate(-50%, -100%);
  }
  10%,
  75% {
    opacity: 1;
  }
  100% {
    opacity: 0;
    transform: translate(-50%, calc(-100% - 48px));
  }
}
@media (prefers-reduced-motion: reduce) {
  .info-ghost {
    animation: fade-out 2.8s steps(1, end) forwards;
  }
}

/* the block of a word just hit, frozen where it was for the beam to reach it */
.block.ghost {
  z-index: 2;
  transform: none;
  max-width: none;
  background: var(--color-accent);
  color: var(--color-text-on-accent);
  border-color: var(--color-outline);
}

/* ---------- cannon ---------- */
.gun {
  position: absolute;
  left: 50%;
  bottom: 8px; /* sits on the ground */
  z-index: 3;
  width: 56px;
  height: 52px;
  transform: translateX(-50%);
  pointer-events: none;
}
.turret {
  position: absolute;
  left: 50%;
  bottom: 0;
  width: 48px;
  height: 18px; /* pivot = top of the turret = GUN_PIVOT_ABOVE_GROUND */
  transform: translateX(-50%);
  background: var(--px-steel);
  border: var(--border) solid var(--color-shadow);
  box-shadow: inset 0 4px 0 var(--px-slate);
}
.turret::before {
  content: '';
  position: absolute;
  left: 50%;
  bottom: 100%;
  width: 28px;
  height: 10px;
  transform: translateX(-50%);
  background: var(--px-cyan);
  border: var(--border) solid var(--color-shadow);
  border-bottom: 0;
}
.barrel {
  position: absolute;
  left: 50%;
  bottom: 18px;
  width: 12px;
  height: 32px;
  margin-left: -6px;
  background: var(--px-paper);
  border: 2px solid var(--color-shadow);
  transform-origin: 50% 100%;
}
/* muzzle flash at the barrel tip */
.gun.firing .barrel::after {
  content: '';
  position: absolute;
  left: 50%;
  top: -14px;
  width: 12px;
  height: 12px;
  margin-left: -6px;
  background: var(--color-accent);
  box-shadow: 0 0 0 2px var(--color-warm);
}

/* The shot: a dashed pixel laser from the barrel to the word. Its angle is the
   `rotate` property (set inline), not `transform`, so the `scale` grow below
   stretches it along its own axis: individual transform properties apply
   translate → rotate → scale, whereas `scale` with `transform: rotate()`
   would scale in screen axes and bend the beam off target. */
.beam {
  position: absolute;
  z-index: 4;
  height: 4px;
  margin-top: -2px;
  transform-origin: 0 50%;
  background: repeating-linear-gradient(90deg, var(--color-accent) 0 8px, var(--color-outline) 8px 12px);
  pointer-events: none;
  animation: fade-out 0.3s steps(3) forwards;
}

.ground {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 8px;
  background: repeating-linear-gradient(90deg, var(--deco-2) 0 8px, var(--deco-4) 8px 16px);
  z-index: 3;
}
.ground.flash {
  background: var(--color-bar-danger);
}

/* hit: pixel burst + "+1" */
.burst {
  position: absolute;
  z-index: 4;
  width: 0;
  height: 0;
  pointer-events: none;
}
.particle {
  position: absolute;
  width: 8px;
  height: 8px;
  margin: -4px;
  background: var(--color-accent);
  opacity: 0;
}
.particle:nth-child(even) {
  background: var(--color-fill-info);
}
.plus.combo {
  color: var(--color-highlight);
  font-size: var(--fs-arcade-lg);
}
.plus {
  position: absolute;
  left: 0;
  top: -12px;
  transform: translateX(-50%);
  color: var(--color-success);
  font-size: var(--fs-arcade-md);
  text-shadow: 2px 2px 0 var(--color-shadow);
  animation: fade-out 0.7s steps(7) forwards;
}
@keyframes fade-out {
  to {
    opacity: 0;
  }
}
@keyframes burst-out {
  from {
    opacity: 1;
    transform: translate(0, 0);
  }
  to {
    opacity: 0;
    transform: translate(var(--dx), var(--dy));
  }
}
@keyframes rise {
  from {
    transform: translate(-50%, 0);
  }
  to {
    transform: translate(-50%, -40px);
  }
}
@keyframes shake-x {
  0%,
  100% {
    transform: translateX(0);
  }
  25% {
    transform: translateX(-4px);
  }
  75% {
    transform: translateX(4px);
  }
}
@keyframes beam-grow {
  from {
    scale: 0 1;
  }
  to {
    scale: 1 1;
  }
}
@media (prefers-reduced-motion: no-preference) {
  .gun.firing .barrel {
    translate: 0 3px; /* recoil */
  }
  .beam {
    animation:
      beam-grow 0.12s steps(4) forwards,
      fade-out 0.3s steps(3) forwards;
  }
  .particle {
    animation: burst-out 0.45s steps(6) forwards;
  }
  .plus {
    animation:
      fade-out 0.7s steps(7) forwards,
      rise 0.7s steps(7) forwards;
  }
  .field.shaking {
    animation: shake-x 0.3s steps(4);
  }
  .input-row.shake {
    animation: shake-x 0.25s steps(4);
  }
}

/* CRT scanlines — static; a gentle flicker only when motion is welcome */
.field.crt::after {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 5;
  pointer-events: none;
  background: repeating-linear-gradient(var(--color-scanline) 0 2px, transparent 2px 4px);
}
@keyframes crt-flicker {
  50% {
    opacity: 0.85;
  }
}
@media (prefers-reduced-motion: no-preference) {
  .field.crt::after {
    animation: crt-flicker 2s steps(2) infinite;
  }
}

.pause-overlay {
  position: absolute;
  inset: 0;
  z-index: 6;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--sp-4);
  padding: var(--sp-4);
  /* opaque on purpose: pausing must not become a free look at the words */
  background-color: var(--color-surface-sunken);
  background-image: var(--pattern-stars);
  text-align: center;
}
.paused {
  font-size: var(--fs-arcade-xl);
  color: var(--color-highlight);
}
.pause-title {
  font-size: var(--fs-lg);
}
.pause-hint {
  font-size: var(--fs-sm);
  color: var(--color-text-muted);
}
.pause-hint kbd {
  padding: 2px var(--sp-1);
  border: 2px solid var(--color-border-dim);
  color: var(--color-text);
  font-size: var(--fs-arcade-sm);
}
/* touch devices have no Esc key */
@media (hover: none) {
  .pause-hint {
    display: none;
  }
}

/* ---------- boss fight ---------- */
.boss-zone {
  position: absolute;
  inset: 0 0 64px;
  z-index: 2;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--sp-3);
  padding: var(--sp-3) var(--sp-4) 0;
  text-align: center;
}
.boss-hp {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  width: min(100%, 420px);
}
.hp-k {
  color: var(--color-danger);
  font-size: var(--fs-arcade-sm);
}
.hp-bar {
  flex: 1;
  display: flex;
  gap: 3px;
  height: 16px;
  padding: 2px;
  border: 2px solid var(--color-outline);
  background: var(--color-shadow);
}
.hp-cell {
  flex: 1;
  background: var(--color-bg);
}
.hp-cell.on {
  background: var(--color-bar-danger);
  box-shadow: inset 0 -3px 0 var(--color-danger-bg);
}
.boss-sprite {
  flex: none;
  width: 192px;
  height: 144px;
}
.boss-sprite svg {
  display: block;
  width: 100%;
  height: 100%;
}
.boss-sprite.hurt svg {
  filter: brightness(2.6);
}
.boss-sprite.gone {
  opacity: 0.25;
}
@media (max-width: 480px), (max-height: 640px) {
  .boss-sprite {
    width: 112px;
    height: 84px;
  }
  .boss-zone {
    gap: var(--sp-2);
  }
}
@keyframes boss-bob {
  50% {
    transform: translateY(-6px);
  }
}
@keyframes boss-drop {
  from {
    transform: translateY(-120%);
  }
  to {
    transform: translateY(0);
  }
}
@keyframes boss-die {
  to {
    transform: translateY(40px) scale(0.2);
    opacity: 0;
  }
}
@keyframes boss-flee {
  to {
    transform: translateY(-160%);
  }
}
@keyframes bolt-flash {
  50% {
    opacity: 0;
  }
}
@media (prefers-reduced-motion: no-preference) {
  .boss-sprite {
    animation: boss-bob 1s steps(2) infinite;
  }
  .boss-sprite.intro {
    animation: boss-drop 0.8s steps(8) both;
  }
  .boss-sprite.hurt {
    animation: shake-x 0.3s steps(4);
  }
  .boss-sprite.dead {
    animation: boss-die 1.2s steps(8) forwards;
  }
  .boss-sprite.gone {
    opacity: 1;
    animation: boss-flee 1.2s steps(8) forwards;
  }
  .bolt {
    animation: bolt-flash 0.6s steps(1) infinite;
  }
}

.boss-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--sp-2);
  width: min(100%, 560px);
  padding: var(--sp-3) var(--sp-4);
  background: var(--color-surface);
  border: var(--border) solid var(--color-outline);
  box-shadow: var(--shadow-lg);
}
.boss-card.urgent {
  border-color: var(--color-danger);
}
.boss-count {
  align-self: flex-end;
  margin-bottom: calc(-1 * var(--sp-2));
  color: var(--color-text-muted);
  font-size: var(--fs-arcade-xs);
}
.scrambled {
  display: flex;
  width: 100%;
}
.scrambled :deep(.tile) {
  background: var(--color-accent);
  color: var(--color-text-on-light);
  border: 2px solid var(--color-shadow);
  box-shadow: 2px 2px 0 var(--color-shadow);
}
@keyframes tile-in {
  from {
    transform: translateY(-16px);
    opacity: 0;
  }
}
@media (prefers-reduced-motion: no-preference) {
  .scrambled :deep(.tile) {
    animation: tile-in 0.25s steps(3) both;
  }
}
.boss-meaning {
  font-size: var(--fs-lg);
}
.boss-timer {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  width: 100%;
}
.timer-bar {
  flex: 1;
  height: 14px;
  padding: 2px;
  border: 2px solid var(--color-border-dim);
  background: var(--color-shadow);
}
.timer-fill {
  display: block;
  height: 100%;
  background: var(--color-fill-success);
}
.urgent .timer-fill {
  background: var(--color-bar-danger);
}
.timer-num {
  min-width: 2ch;
  color: var(--color-highlight);
  font-size: var(--fs-arcade-md);
}
.urgent .timer-num {
  color: var(--color-danger);
}

.boss-banner {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--sp-2);
  padding: var(--sp-3) var(--sp-4);
  background: var(--color-surface-sunken);
  border: var(--border) solid var(--color-outline);
  box-shadow: var(--shadow-lg);
}
.banner-big {
  font-size: var(--fs-arcade-lg);
  line-height: 1.3;
  text-shadow: 3px 3px 0 var(--color-shadow);
}
.banner-vi {
  font-size: var(--fs-md);
}
.boss-banner.warn {
  border-color: var(--color-danger);
}
.boss-banner.warn .banner-big {
  color: var(--color-danger);
}
.boss-banner.win .banner-big,
.boss-banner.win strong {
  color: var(--color-success);
}
.boss-banner.lose .banner-big {
  color: var(--color-warm);
}
.answer-word {
  color: var(--color-highlight);
}

/* ---------- power-ups ---------- */
.block.golden {
  border-color: var(--color-accent);
  box-shadow:
    0 0 0 2px var(--color-warm),
    var(--shadow);
}
.badge {
  position: absolute;
  top: -12px;
  right: -8px;
  padding: 2px 4px;
  background: var(--color-accent);
  color: var(--color-text-on-light);
  border: 2px solid var(--color-shadow);
  font-size: var(--fs-arcade-sm);
  line-height: 1;
}
@keyframes golden-glow {
  50% {
    box-shadow:
      0 0 0 4px var(--color-accent),
      var(--shadow);
  }
}
@media (prefers-reduced-motion: no-preference) {
  .block.golden {
    animation: golden-glow 0.6s steps(1) infinite;
  }
}
.power-chip {
  padding: 2px var(--sp-1);
  color: var(--color-text-on-light);
}
.power-chip.ice {
  background: var(--color-fill-info);
}
.power-chip.double {
  background: var(--color-accent);
}
.power-chip .v {
  color: var(--color-text-on-light);
}
.field.frozen {
  border-color: var(--color-fill-info);
}
.field.frozen::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 1;
  pointer-events: none;
  background: rgb(79 209 238 / 0.14);
  box-shadow: inset 0 0 0 6px rgb(79 209 238 / 0.45);
}
.field.frozen .rain {
  animation-play-state: paused;
}
.field.boom::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 6;
  pointer-events: none;
  background: var(--color-surface);
  opacity: 0.6;
}
.power-toast {
  position: absolute;
  left: 50%;
  top: 30%;
  z-index: 5;
  transform: translateX(-50%);
  margin: 0;
  color: var(--color-highlight);
  font-size: var(--fs-arcade-lg);
  text-shadow: 3px 3px 0 var(--color-shadow);
  white-space: nowrap;
  pointer-events: none;
}
.power-toast.freeze {
  color: var(--color-info);
}
.power-toast.life {
  color: var(--color-success);
}
.power-toast.bomb {
  color: var(--color-warm);
}
@keyframes toast-up {
  from {
    transform: translate(-50%, 16px);
    opacity: 1;
  }
  to {
    transform: translate(-50%, -24px);
    opacity: 0;
  }
}
@media (prefers-reduced-motion: no-preference) {
  .power-toast {
    animation: toast-up 1.4s steps(10) forwards;
  }
}
.powers-hint {
  max-width: 560px;
}
.gold {
  color: var(--color-highlight);
}
.badge-inline {
  padding: 1px 3px;
  background: var(--color-accent);
  color: var(--color-text-on-light);
  font-size: var(--fs-arcade-xs);
}
.hint.warn {
  color: var(--color-warm);
}

/* ---------- listening ---------- */
.block.listen {
  cursor: pointer;
}
/* the word being read aloud */
.block.speaking:not(.target) {
  border-color: var(--color-info);
  box-shadow:
    0 0 0 2px var(--color-info),
    var(--shadow);
}
@keyframes speak-pulse {
  50% {
    transform: scale(1.25);
  }
}
@media (prefers-reduced-motion: no-preference) {
  .block.speaking .speaker svg {
    animation: speak-pulse 0.5s steps(2) infinite;
  }
}
.speaker {
  display: flex;
  justify-content: center;
  color: var(--color-info);
}
.block.target .speaker {
  color: var(--color-text-on-light);
}
.replay {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--sp-2);
  min-width: 56px;
  padding: 0 var(--sp-3);
  background: var(--color-surface);
  color: var(--color-info);
  border: var(--border) solid var(--color-info);
  box-shadow: var(--shadow);
  font: inherit;
  cursor: pointer;
}
.replay:active {
  transform: translate(4px, 4px);
  box-shadow: none;
}
.boss-replay {
  min-height: 44px;
  font-size: var(--fs-md);
}

/* ---------- reverse mode: meaning buttons ---------- */
.choices {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--sp-2);
}
/* wide screens: one row, as tall as the answer box it replaces */
@media (min-width: 640px) {
  .choices {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}
/* a wrong pick: red with ✗ for a moment */
.choices .choice.wrong {
  --btn-bg: var(--color-fill-danger);
  --btn-fg: var(--color-text-on-danger);
}
.wrong-flash {
  position: absolute;
  left: 50%;
  bottom: 72px;
  z-index: 5;
  transform: translateX(-50%);
  color: var(--color-danger);
  font-size: var(--fs-arcade-lg);
  text-shadow: 3px 3px 0 var(--color-shadow);
  pointer-events: none;
  animation: fade-out 0.9s steps(6) forwards;
}
/* two classes: beat PixelButton's own centring */
.choices .choice {
  justify-content: flex-start;
  gap: var(--sp-3);
  min-height: 56px;
  padding: var(--sp-2) var(--sp-3);
  text-align: left;
}
.choice-key {
  flex: none;
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  background: var(--color-shadow);
  color: var(--color-on-shadow);
  font-size: var(--fs-arcade-sm);
}
/* long meanings wrap; VT323 never below 20px for Vietnamese */
.choice-text {
  min-width: 0;
  font-size: var(--fs-md);
  line-height: 1.1;
  white-space: normal;
  overflow-wrap: anywhere;
}
@media (max-width: 480px) {
  .choices .choice {
    gap: var(--sp-2);
    padding: var(--sp-1) var(--sp-2);
  }
  .choice-key {
    width: 24px;
    height: 24px;
  }
}
@media (prefers-reduced-motion: no-preference) {
  .choices.shake {
    animation: shake-x 0.25s steps(4);
  }
}

/* ---------- input ---------- */
.input-row {
  display: flex;
  gap: var(--sp-2);
  align-items: stretch;
}
.answer {
  flex: 1;
}
</style>
