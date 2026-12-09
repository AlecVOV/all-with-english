<script setup lang="ts">
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue';
import { isPrefixMatch, type GameWord, type GameSpeed } from '../composables/useGameState';

const props = defineProps<{
  words: GameWord[];
}>();

export interface GameResult {
  score: number;
  misses: number;
  seconds: number;
  /** false when the player ended the round early */
  completed: boolean;
  /** words not yet typed correctly when the round ended */
  left: number;
}

const emit = defineEmits<{
  finished: [GameResult];
}>();

const SPEED_KEY = 'wordrain:speed';
const SPEED_OPTIONS: { value: GameSpeed; label: string }[] = [
  { value: 'slow', label: 'Chậm' },
  { value: 'medium', label: 'Vừa' },
  { value: 'fast', label: 'Nhanh' },
];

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
const { fxOn } = useSettings();

const typed = ref('');
const inputRef = ref<{ focus: () => void } | null>(null);
const resumeRef = ref<{ focus: () => void } | null>(null);
const fieldRef = ref<HTMLElement | null>(null);
const shake = ref(false);
const started = ref(false);
const selectedSpeed = ref<GameSpeed>(loadSavedSpeed());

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
  total.value ? Math.round((game.score.value / total.value) * PROGRESS_CELLS) : 0,
);

// ---------- prefix highlight: which falling words could the typed text become ----------

const matchingIds = computed(() => {
  const ids = new Set<number>();
  for (const w of game.falling.value) if (isPrefixMatch(w.term, typed.value)) ids.add(w.fallId);
  return ids;
});
/** The word a correct answer would hit: the lowest matching one. */
const targetId = computed(() => {
  let best: { id: number; y: number } | null = null;
  for (const w of game.falling.value) {
    if (matchingIds.value.has(w.fallId) && (!best || w.y > best.y)) best = { id: w.fallId, y: w.y };
  }
  return best?.id ?? null;
});

// ---------- effects ----------

interface Burst {
  id: number;
  x: number;
  top: number;
}
const bursts = ref<Burst[]>([]);
let burstCounter = 0;
const PARTICLES = Array.from({ length: 8 }, (_, i) => {
  const angle = (i / 8) * Math.PI * 2;
  return { dx: `${Math.round(Math.cos(angle) * 40)}px`, dy: `${Math.round(Math.sin(angle) * 40)}px` };
});

function addBurst(x: number, y: number) {
  const id = ++burstCounter;
  bursts.value.push({ id, x, top: yToPx(y) + BLOCK_HEIGHT / 2 });
  setTimeout(() => {
    bursts.value = bursts.value.filter((b) => b.id !== id);
  }, 700);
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
    emitFinished(0);
    return;
  }

  if (game.isPaused.value) {
    rafId = null;
    return;
  }

  rafId = requestAnimationFrame(loop);
}

function emitFinished(leftCount: number) {
  emit('finished', {
    score: game.score.value,
    misses: game.misses.value,
    seconds: game.elapsedSeconds.value,
    completed: game.isCompleted.value,
    left: leftCount,
  });
}

function pauseGame() {
  game.pause();
  stopLoop();
  nextTick(() => resumeRef.value?.focus());
}

function resumeGame() {
  game.resume();
  startLoop();
  nextTick(() => inputRef.value?.focus());
}

// Missed words go back into the queue forever, so a word the student cannot
// type would otherwise keep the round going with no way to see the results.
function quitGame() {
  const leftCount = left.value;
  stopLoop();
  game.finish(false);
  emitFinished(leftCount);
}

// rAF stops in a hidden tab but the spawn timer would not, so freeze the whole
// round when the student switches tab or locks the phone, and let them resume.
function handleVisibilityChange() {
  if (document.hidden && game.isRunning.value) pauseGame();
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
  game.start(props.words, speed);
  startLoop();
  nextTick(() => {
    observeField();
    inputRef.value?.focus();
  });
}

function handleSubmit() {
  const hit = game.submit(typed.value);
  if (hit) {
    sound.hit();
    addBurst(hit.x, hit.y);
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

onMounted(() => document.addEventListener('visibilitychange', handleVisibilityChange));

onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', handleVisibilityChange);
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
      <p class="hint">Tốc độ đã chọn được nhớ cho lần sau.</p>
    </PixelPanel>

    <!-- ===== playing ===== -->
    <template v-else>
      <div class="hud font-arcade">
        <div class="hud-stats">
          <p class="stat"><span class="k">SCORE</span> <span class="v">{{ pad(game.score.value, 4) }}</span></p>
          <p class="stat"><span class="k">MISS</span> <span class="v miss">{{ pad(game.misses.value, 2) }}</span></p>
          <p class="stat"><span class="k">LEFT</span> <span class="v">{{ pad(left, 2) }}</span></p>
        </div>
        <div class="hud-row">
          <div
            class="progress"
            role="progressbar"
            aria-label="Tiến độ"
            :aria-valuenow="game.score.value"
            aria-valuemin="0"
            :aria-valuemax="total"
          >
            <span v-for="n in PROGRESS_CELLS" :key="n" class="cell" :class="{ on: n <= filledCells }" />
          </div>
          <button type="button" class="hud-btn" :aria-pressed="fxOn" title="Hiệu ứng CRT và nền chuyển động" @click="toggleFx">
            CRT
          </button>
          <button type="button" class="hud-btn quit" @click="pauseGame">
            <span class="font-pixel-text">Kết thúc</span>
          </button>
        </div>
      </div>

      <div ref="fieldRef" class="field" :class="{ shaking: fieldShake, crt: fxOn }">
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
          :style="{ left: w.x + '%', transform: `translate(-${w.x}%, ${yToPx(w.y)}px)` }"
        >
          <span v-if="targetId === w.fallId" class="typed font-arcade" aria-hidden="true">{{ typed.trim() }}</span>
          {{ w.meaning }}
        </div>

        <div v-for="b in bursts" :key="b.id" class="burst" :style="{ left: b.x + '%', top: b.top + 'px' }" aria-hidden="true">
          <span v-for="(p, i) in PARTICLES" :key="i" class="particle" :style="{ '--dx': p.dx, '--dy': p.dy }" />
          <span class="plus font-arcade">+1</span>
        </div>

        <div class="ground" :class="{ flash: groundFlash }" />

        <div v-if="game.isPaused.value" class="pause-overlay" role="dialog" aria-modal="true" aria-labelledby="pause-title">
          <p class="paused font-arcade blink" aria-hidden="true">PAUSED</p>
          <p id="pause-title" class="pause-title">Tạm dừng</p>
          <PixelButton ref="resumeRef" variant="primary" size="lg" @click="resumeGame">▶ Chơi tiếp</PixelButton>
          <PixelButton variant="danger" @click="quitGame">Kết thúc, xem kết quả</PixelButton>
        </div>
      </div>

      <form v-show="!game.isPaused.value" class="input-row" :class="{ shake }" @submit.prevent="handleSubmit">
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
.hud-row {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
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
.typed {
  position: absolute;
  bottom: calc(100% + var(--sp-2));
  left: 50%;
  transform: translateX(-50%);
  padding: 2px var(--sp-1);
  background: var(--color-shadow);
  color: var(--color-accent);
  font-size: var(--fs-arcade-xs);
  white-space: pre;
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
@media (prefers-reduced-motion: no-preference) {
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
