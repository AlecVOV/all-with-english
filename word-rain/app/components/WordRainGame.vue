<script setup lang="ts">
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue';
import {
  blockMask,
  isPrefixMatch,
  LIVES,
  pickChoices,
  SPEED_LABELS,
  type FallingWord,
  type GameRule,
  type GameStyle,
  type GameSpeed,
  type GameWord,
} from '../composables/useGameState';

const props = defineProps<{
  words: GameWord[];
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
  seconds: number;
  /** false when the player ended the round early */
  completed: boolean;
  /** words not yet typed correctly when the round ended */
  left: number;
  /** ids of the words that reached the ground at least once */
  missedIds: string[];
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
];

function loadSavedStyle(): GameStyle {
  try {
    if (localStorage.getItem(STYLE_KEY) === 'reverse') return 'reverse';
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
const SPEED_OPTIONS = (['slow', 'medium', 'fast'] as const).map((value) => ({ value, label: SPEED_LABELS[value] }));

function loadSavedSpeed(): GameSpeed {
  try {
    const saved = localStorage.getItem(SPEED_KEY);
    if (saved === 'slow' || saved === 'medium' || saved === 'fast') return saved;
  } catch {
    // localStorage unavailable (private mode etc.) — fall back to default
  }
  return 'medium';
}

const game = useGameState();
const sound = useSound();
const speech = useSpeech();
const { fxOn, speakOn } = useSettings();

const typed = ref('');
const inputRef = ref<{ focus: () => void } | null>(null);
const resumeRef = ref<{ focus: () => void } | null>(null);
const quitRef = ref<{ focus: () => void } | null>(null);
const fieldRef = ref<HTMLElement | null>(null);
const shake = ref(false);
const started = ref(false);
const selectedSpeed = ref<GameSpeed>(loadSavedSpeed());
const selectedRule = ref<GameRule>(loadSavedRule());
const ruleHint = computed(() => RULE_OPTIONS.find((r) => r.value === selectedRule.value)?.hint ?? '');
const selectedStyle = ref<GameStyle>(loadSavedStyle());
const styleHint = computed(() => STYLE_OPTIONS.find((s) => s.value === selectedStyle.value)?.hint ?? '');
const reverse = computed(() => selectedStyle.value === 'reverse');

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
let resizeObserver: ResizeObserver | null = null;
const BLOCK_HEIGHT = 44;
const GROUND_HEIGHT = 8;

/** y (0–100, 100 = touching the ground) → px from the field's top. */
function yToPx(y: number) {
  return (Math.min(y, 100) / 100) * Math.max(0, fieldHeight.value - BLOCK_HEIGHT - GROUND_HEIGHT);
}

// ---------- HUD ----------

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
const targetId = computed(() => {
  if (reverse.value) return lowest.value?.fallId ?? null;
  let best: { id: number; y: number } | null = null;
  for (const w of game.falling.value) {
    if (matchingIds.value.has(w.fallId) && (!best || w.y > best.y)) best = { id: w.fallId, y: w.y };
  }
  return best?.id ?? null;
});

// ---------- reverse mode: meaning buttons for the lowest word ----------

const choices = ref<string[]>([]);
const choiceRefs = ref<Array<{ focus: () => void } | null>>([]);
const choiceShake = ref(false);
// New buttons only when the lowest word changes, so they never reshuffle
// while the student is reading them.
watch(
  () => lowest.value?.fallId,
  () => {
    const w = lowest.value;
    if (reverse.value && w) choices.value = pickChoices(w, props.words);
  },
);

function handleChoice(meaning: string | undefined) {
  if (meaning === undefined || !lowest.value) return;
  const before = game.multiplier.value;
  const hit = game.submitMeaning(meaning);
  if (hit) {
    fireAt(hit, game.lastGain.value);
    speech.speak(hit.term);
    if (game.multiplier.value > before) sound.combo();
  } else {
    sound.wrong();
    choiceShake.value = true;
    setTimeout(() => (choiceShake.value = false), 250);
  }
}

/** Where the keyboard goes while playing: the answer box, or the first meaning button. */
function focusAnswer() {
  if (reverse.value) choiceRefs.value[0]?.focus();
  else inputRef.value?.focus();
}

/** fallId → what the block shows under its meaning (see blockMask). */
const masks = computed(() => {
  const out = new Map<number, string>();
  if (reverse.value) return out;
  for (const w of game.falling.value) {
    const m = blockMask(w.term, w.y, typed.value, targetId.value === w.fallId);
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
  ghosts.value.push({ id, ...box, text: reverse.value ? hit.term : hit.meaning });
  sound.shoot();
  finishHoldUntil = performance.now() + SHOT_TRAVEL_MS + 350;

  setTimeout(() => {
    ghosts.value = ghosts.value.filter((g) => g.id !== id);
    addBurst(cx, cy, gain);
    sound.hit();
  }, SHOT_TRAVEL_MS);
  setTimeout(() => {
    shots.value = shots.value.filter((sh) => sh.id !== id);
  }, 300);
}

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
    // let the final shot play out before switching to the result screen
    if (performance.now() < finishHoldUntil) {
      rafId = requestAnimationFrame(loop);
      return;
    }
    emitFinished();
    return;
  }

  aimGun();

  if (game.isPaused.value) {
    rafId = null;
    return;
  }

  rafId = requestAnimationFrame(loop);
}

function emitFinished() {
  emit('finished', {
    cleared: game.cleared.value,
    points: game.points.value,
    maxCombo: game.maxCombo.value,
    speed: selectedSpeed.value,
    rule: selectedRule.value,
    style: selectedStyle.value,
    outOfLives: game.outOfLives.value,
    misses: game.misses.value,
    seconds: game.elapsedSeconds.value,
    completed: game.isCompleted.value,
    left: game.leftAtEnd.value,
    missedIds: [...game.missedIds.value],
  });
}

/** Pause; focus "Chơi tiếp", or "Kết thúc, xem kết quả" when the player asked to quit. */
function pauseGame(focusQuit = false) {
  game.pause();
  speech.stop();
  stopLoop();
  nextTick(() => (focusQuit ? quitRef.value : resumeRef.value)?.focus());
}

function resumeGame() {
  game.resume();
  startLoop();
  nextTick(focusAnswer);
}

// Missed words go back into the queue forever, so a word the student cannot
// type would otherwise keep the round going with no way to see the results.
function quitGame() {
  stopLoop();
  game.finish(false);
  emitFinished();
}

// rAF stops in a hidden tab but the spawn timer would not, so freeze the whole
// round when the student switches tab or locks the phone, and let them resume.
function handleVisibilityChange() {
  if (document.hidden && game.isRunning.value) pauseGame();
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
  if (!started.value || !game.isRunning.value || overlayOpen()) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    if (game.isPaused.value) resumeGame();
    else pauseGame();
    return;
  }
  // reverse mode: 1–4 pick a meaning (not while typing in a field)
  if (!reverse.value || game.isPaused.value || e.altKey || e.ctrlKey || e.metaKey) return;
  if ((e.target as HTMLElement | null)?.closest('input, textarea, select')) return;
  const n = Number(e.key);
  if (Number.isInteger(n) && n >= 1 && n <= choices.value.length) {
    e.preventDefault();
    handleChoice(choices.value[n - 1]);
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
  game.start(props.words, speed, { rule: selectedRule.value });
  startLoop();
  nextTick(() => {
    observeField();
    focusAnswer();
  });
}

function handleSubmit() {
  const before = game.multiplier.value;
  const hit = game.submit(typed.value);
  if (hit) {
    fireAt(hit, game.lastGain.value);
    speech.speak(hit.term);
    if (game.multiplier.value > before) sound.combo();
  } else if (typed.value.trim()) {
    sound.wrong();
    shake.value = true;
    setTimeout(() => (shake.value = false), 250);
  }
  typed.value = '';
}

function observeField() {
  if (!fieldRef.value || resizeObserver) return;
  resizeObserver = new ResizeObserver(([entry]) => {
    if (entry) fieldHeight.value = entry.contentRect.height;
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
  game.reset();
});

defineExpose({ restart: () => startGame(selectedSpeed.value) });
</script>

<template>
  <div class="game">
    <!-- ===== attract screen: pick a speed ===== -->
    <PixelPanel v-if="!started" tone="accent" class="attract">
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
          @click="chooseStyle(opt.value)"
        >
          {{ opt.label }}
        </PixelButton>
      </div>
      <p id="style-hint" class="hint">{{ styleHint }}</p>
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
      <!-- extra actions from the page, e.g. the share button -->
      <slot name="attract" />
    </PixelPanel>

    <!-- ===== playing ===== -->
    <template v-else>
      <div class="hud font-arcade">
        <div class="hud-stats">
          <p class="stat"><span class="k">SCORE</span> <span class="v">{{ pad(game.points.value, 4) }}</span></p>
          <p class="stat" :class="{ hot: game.multiplier.value > 1 }">
            <span class="k">COMBO</span> <span class="v">{{ pad(game.combo.value, 2) }}</span>
            <span v-if="game.multiplier.value > 1" class="mult">x{{ game.multiplier.value }}</span>
          </p>
          <p class="stat"><span class="k">MISS</span> <span class="v miss">{{ pad(game.misses.value, 2) }}</span></p>
          <p class="stat"><span class="k">LEFT</span> <span class="v">{{ pad(left, 2) }}</span></p>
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
            class="progress"
            role="progressbar"
            aria-label="Tiến độ"
            :aria-valuenow="game.cleared.value"
            aria-valuemin="0"
            :aria-valuemax="total"
          >
            <span v-for="n in PROGRESS_CELLS" :key="n" class="cell" :class="{ on: n <= filledCells }" />
          </div>
          <button type="button" class="hud-btn" :aria-pressed="fxOn" title="Hiệu ứng CRT và nền chuyển động" @click="toggleFx">
            CRT
          </button>
          <button
            v-if="speech.supported()"
            type="button"
            class="hud-btn"
            :aria-pressed="speakOn"
            title="Đọc to từ vừa gõ đúng (cần bật âm thanh)"
            @click="toggleSpeak"
          >
            VOICE
          </button>
          <button type="button" class="hud-btn pause" title="Tạm dừng (Esc)" @click="pauseGame()">
            <svg viewBox="0 0 8 8" width="16" height="16" aria-hidden="true" shape-rendering="crispEdges">
              <path fill="currentColor" d="M1 1h2v6H1zM5 1h2v6H5z" />
            </svg>
            <span class="sr-only">Tạm dừng</span>
          </button>
          <button type="button" class="hud-btn quit" @click="pauseGame(true)">
            <span class="font-pixel-text">Kết thúc</span>
          </button>
        </div>
      </div>

      <div ref="fieldRef" class="field" :class="{ shaking: fieldShake, crt: fxOn, reverse }">
        <div class="rain" aria-hidden="true" />

        <div
          v-for="w in game.falling.value"
          :key="w.fallId"
          class="block"
          :class="{
            match: matchingIds.has(w.fallId),
            target: targetId === w.fallId,
            danger: w.y > 75,
          }"
          :data-fall-id="w.fallId"
          :style="{ left: w.x + '%', transform: `translate(-${w.x}%, ${yToPx(w.y)}px)` }"
        >
          <span class="meaning" :class="{ term: reverse }">{{ reverse ? w.term : w.meaning }}</span>
          <!-- typed letters + one blank per letter left ("ap___"); first letter as a hint low down ("a____") -->
          <span v-if="masks.has(w.fallId)" class="mask font-arcade" :class="{ hint: targetId !== w.fallId }" aria-hidden="true">{{ masks.get(w.fallId) }}</span>
        </div>

        <!-- a word just hit stays in place for the beam's travel time, then explodes -->
        <div
          v-for="g in ghosts"
          :key="`ghost-${g.id}`"
          class="block ghost"
          :style="{ left: g.left + 'px', top: g.top + 'px', width: g.width + 'px', minHeight: g.height + 'px' }"
          aria-hidden="true"
        >
          <span class="meaning">{{ g.text }}</span>
        </div>

        <div
          v-for="sh in shots"
          :key="`shot-${sh.id}`"
          class="beam"
          :style="{ left: sh.x + 'px', top: sh.y + 'px', width: sh.len + 'px', rotate: `${sh.angle}deg` }"
          aria-hidden="true"
        />

        <div v-for="b in bursts" :key="b.id" class="burst" :style="{ left: b.cx + 'px', top: b.cy + 'px' }" aria-hidden="true">
          <span v-for="(p, i) in PARTICLES" :key="i" class="particle" :style="{ '--dx': p.dx, '--dy': p.dy }" />
          <span class="plus font-arcade" :class="{ combo: b.gain > 1 }">+{{ b.gain }}</span>
        </div>

        <div class="gun" :class="{ firing }" aria-hidden="true">
          <div class="barrel" :style="{ transform: `rotate(${gunAngle}deg)` }" />
          <div class="turret" />
        </div>

        <div class="ground" :class="{ flash: groundFlash }" />

        <div v-if="game.isPaused.value" class="pause-overlay" role="dialog" aria-modal="true" aria-labelledby="pause-title">
          <p class="paused font-arcade blink" aria-hidden="true">PAUSED</p>
          <p id="pause-title" class="pause-title">Tạm dừng</p>
          <PixelButton ref="resumeRef" variant="primary" size="lg" @click="resumeGame">▶ Chơi tiếp</PixelButton>
          <PixelButton ref="quitRef" variant="danger" @click="quitGame">Kết thúc, xem kết quả</PixelButton>
          <p class="pause-hint">Bấm <kbd class="font-arcade">ESC</kbd> để chơi tiếp</p>
        </div>
      </div>

      <div
        v-if="reverse"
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
          variant="secondary"
          :disabled="!lowest"
          @click="handleChoice(c)"
        >
          <span class="choice-key font-arcade" aria-hidden="true">{{ i + 1 }}</span>
          <span class="choice-text">{{ c }}</span>
        </PixelButton>
      </div>
      <form v-else v-show="!game.isPaused.value" class="input-row" :class="{ shake }" @submit.prevent="handleSubmit">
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
          aria-label="Gõ từ tiếng Anh"
          placeholder="Gõ từ tiếng Anh..."
        />
        <PixelButton type="submit" variant="primary" size="lg">Gửi</PixelButton>
      </form>
    </template>
  </div>
</template>

<style scoped>
.game {
  display: flex;
  flex-direction: column;
  gap: var(--sp-3);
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
  color: var(--color-accent);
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
  color: var(--color-accent);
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
  background: var(--color-success);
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
  color: var(--color-accent);
}
.font-pixel-text {
  font-family: var(--font-pixel);
  font-size: var(--fs-sm);
}

/* ---------- field ---------- */
.field {
  position: relative;
  width: 100%;
  height: 55vh;
  height: 55dvh;
  min-height: 260px;
  max-height: 560px;
  overflow: hidden;
  background-color: var(--px-ink);
  background-image:
    var(--pattern-stars),
    linear-gradient(var(--px-night) 1px, transparent 1px),
    linear-gradient(90deg, var(--px-night) 1px, transparent 1px);
  background-size: 128px 128px, 16px 16px, 16px 16px;
  border: var(--border) solid var(--color-border);
  box-shadow: var(--shadow-lg);
}
/* phones, reverse mode: two rows of meaning buttons sit under the field */
@media (max-width: 480px) {
  .field.reverse {
    height: 45vh;
    height: 45dvh;
  }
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
  overflow-wrap: anywhere;
  will-change: transform;
}
@media (max-width: 480px) {
  .block {
    max-width: 60%;
    min-height: 36px;
    padding: 2px var(--sp-2);
    font-size: var(--fs-sm);
  }
}
.block.danger {
  border-color: var(--px-orange);
}
.block.match {
  border-color: var(--color-info);
}
.block.target {
  z-index: 2;
  background: var(--px-yellow);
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
  color: var(--color-accent);
  font-size: var(--fs-arcade-sm);
  letter-spacing: 2px;
  white-space: pre;
  font-size-adjust: none;
}
/* hint shown without typing: cyan, so it reads as "given", not "typed" */
.mask.hint {
  color: var(--color-info);
}

/* the block of a word just hit, frozen where it was for the beam to reach it */
.block.ghost {
  z-index: 2;
  transform: none;
  max-width: none;
  background: var(--px-paper);
  color: var(--color-text-on-light);
  border-color: var(--color-accent);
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
  box-shadow: 0 0 0 2px var(--px-orange);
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
  background: repeating-linear-gradient(90deg, var(--color-accent) 0 8px, var(--px-paper) 8px 12px);
  pointer-events: none;
  animation: fade-out 0.3s steps(3) forwards;
}

.ground {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 8px;
  background: repeating-linear-gradient(90deg, var(--px-green) 0 8px, var(--px-lime) 8px 16px);
  z-index: 3;
}
.ground.flash {
  background: var(--color-danger);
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
  background: var(--color-info);
}
.plus.combo {
  color: var(--color-accent);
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
  color: var(--color-accent);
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
  color: var(--color-accent);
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
