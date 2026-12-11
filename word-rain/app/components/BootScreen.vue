<script setup lang="ts">
/**
 * Arcade boot screen, shown once per page load over the app:
 *   1. title: animated logo and falling letters, "PRESS START" (silent:
 *      browsers allow sound only after the first tap or key press)
 *   2. loading: a coin sound, then the bar fills with rising beeps, "READY!"
 *   3. role (only when the visit starts on the home page): student, or
 *      teacher / admin (→ /teacher)
 * The page underneath loads its data meanwhile.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';

const props = defineProps<{
  /** ask "student or teacher/admin?" after loading */
  askRole: boolean;
}>();

const emit = defineEmits<{
  /** closed; role is what the player picked (null when not asked) */
  done: [role: 'student' | 'teacher' | null];
}>();

const sound = useSound();
const music = useMusic();

type Phase = 'title' | 'loading' | 'ready' | 'role';
const phase = ref<Phase>('title');
const CELLS = 20;
const cells = ref(0);
const percent = computed(() => Math.round((cells.value / CELLS) * 100));
const startRef = ref<HTMLButtonElement | null>(null);
const studentRef = ref<HTMLButtonElement | null>(null);

const TIPS = [
  'Gõ đúng 5 từ liên tiếp để nhân đôi điểm!',
  'Cuối bài có BOSS: gõ lại từ bị đảo chữ trong 10 giây.',
  'Từ rơi xuống thấp sẽ lộ chữ cái đầu.',
  'Bấm ESC để tạm dừng khi đang chơi.',
  'Chuỗi 10 từ đúng liên tiếp: điểm x3!',
];
const tip = ref(TIPS[Math.floor(Math.random() * TIPS.length)]!);

const reduceMotion = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// falling letters behind the logo: random but fixed for this visit
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const columns = Array.from({ length: 18 }, (_, i) => ({
  id: i,
  left: `${(i / 18) * 100 + Math.random() * 3}%`,
  text: Array.from({ length: 5 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join(''),
  duration: `${3 + Math.random() * 4}s`,
  delay: `${-Math.random() * 6}s`,
  tone: ['steel', 'cyan', 'yellow'][i % 3],
}));

const logo = [...'WORD'].map((ch, i) => ({ ch, i, rain: false })).concat([...'RAIN'].map((ch, i) => ({ ch, i: i + 4, rain: true })));

let timers: ReturnType<typeof setTimeout>[] = [];
const later = (ms: number, fn: () => void) => timers.push(setTimeout(fn, ms));

function pressStart() {
  if (phase.value !== 'title') return;
  sound.unlock();
  sound.coin();
  music.setScene('menu');
  phase.value = 'loading';
  const stepMs = reduceMotion ? 30 : 70;
  const fill = () => {
    cells.value += 1;
    sound.load(cells.value);
    if (cells.value % 7 === 0) tip.value = TIPS[(TIPS.indexOf(tip.value) + 1) % TIPS.length]!;
    if (cells.value < CELLS) later(stepMs, fill);
    else later(150, loaded);
  };
  later(350, fill);
}

async function loaded() {
  // the fonts are the slowest thing the first screen needs
  try {
    await document.fonts?.ready;
  } catch {
    // ignore
  }
  phase.value = 'ready';
  sound.ready();
  later(reduceMotion ? 300 : 900, () => {
    music.start();
    if (props.askRole) {
      phase.value = 'role';
      nextTick(() => studentRef.value?.focus());
    } else emit('done', null);
  });
}

function choose(role: 'student' | 'teacher') {
  sound.coin();
  emit('done', role);
}

// any key or tap on the title screen starts
function onKey(e: KeyboardEvent) {
  if (phase.value !== 'title' || e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.key === 'Tab' || e.key === 'Shift') return;
  e.preventDefault();
  pressStart();
}

onMounted(() => {
  window.addEventListener('keydown', onKey);
  startRef.value?.focus();
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey);
  timers.forEach(clearTimeout);
  timers = [];
});
</script>

<template>
  <div class="boot" role="dialog" aria-modal="true" aria-labelledby="boot-title" @click="pressStart">
    <div class="letters" aria-hidden="true">
      <span
        v-for="c in columns"
        :key="c.id"
        class="col font-arcade"
        :class="c.tone"
        :style="{ left: c.left, animationDuration: c.duration, animationDelay: c.delay }"
        >{{ c.text }}</span
      >
    </div>
    <div class="scan" aria-hidden="true" />

    <div class="center">
      <h1 id="boot-title" class="logo font-arcade">
        <span class="sr-only">Word Rain</span>
        <span
          v-for="l in logo"
          :key="l.i"
          class="letter"
          :class="{ rain: l.rain, gap: l.i === 4 }"
          :style="{ animationDelay: `${l.i * 0.09}s, ${0.9 + l.i * 0.12}s` }"
          aria-hidden="true"
          >{{ l.ch }}</span
        >
      </h1>

      <!-- pixel rain cloud -->
      <svg class="cloud" viewBox="0 0 32 20" width="128" height="80" aria-hidden="true" shape-rendering="crispEdges">
        <path fill="var(--px-mist)" d="M10 2h8v2h4v2h4v2h2v6H4v-2H2V8h2V6h2V4h4z" />
        <path fill="var(--px-paper)" d="M10 2h8v2h-8zM6 4h4v2H6zM4 6h2v2H4z" />
        <path fill="var(--px-steel)" d="M4 12h24v2H4z" />
        <g class="drops" fill="var(--px-cyan)">
          <rect x="8" y="16" width="1" height="3" />
          <rect x="14" y="15" width="1" height="3" />
          <rect x="20" y="17" width="1" height="3" />
          <rect x="25" y="15" width="1" height="3" />
        </g>
      </svg>

      <template v-if="phase === 'title'">
        <p class="sub">Game từ vựng tiếng Anh</p>
        <button ref="startRef" type="button" class="start font-arcade" @click.stop="pressStart">
          <span class="blink">PRESS START</span>
        </button>
        <p class="hint">Chạm vào màn hình hoặc nhấn phím bất kỳ</p>
      </template>

      <template v-else-if="phase === 'loading' || phase === 'ready'">
        <p class="load-label font-arcade" role="status">
          <template v-if="phase === 'ready'"><span class="ready">READY!</span></template>
          <template v-else>LOADING <span class="pct">{{ percent }}%</span></template>
        </p>
        <div class="bar px-progress" role="progressbar" aria-label="Đang tải" :aria-valuenow="percent" aria-valuemin="0" aria-valuemax="100">
          <span v-for="n in CELLS" :key="n" class="cell" :class="{ on: n <= cells }" />
        </div>
        <p class="tip"><span class="tip-k font-arcade">TIP</span> {{ tip }}</p>
      </template>

      <template v-else>
        <p class="who font-arcade" aria-hidden="true">SELECT PLAYER</p>
        <h2 class="who-vi">Bạn là ai?</h2>
        <div class="roles">
          <button ref="studentRef" type="button" class="role student px-surface" @click.stop="choose('student')">
            <svg viewBox="0 0 12 14" width="72" height="84" aria-hidden="true" shape-rendering="crispEdges">
              <path fill="var(--px-yellow)" d="M3 0h6v1h1v1H2V1h1z" />
              <path fill="var(--px-orange)" d="M2 2h8v4H2z" />
              <path fill="var(--px-ink)" d="M4 3h1v1H4zM7 3h1v1H7zM5 5h2v1H5z" />
              <path fill="var(--px-cyan)" d="M1 7h10v4H1z" />
              <path fill="var(--px-red)" d="M8 7h2v4H8z" />
              <path fill="var(--px-navy)" d="M3 11h2v3H3zM7 11h2v3H7z" />
            </svg>
            <span class="role-name">Học sinh</span>
            <span class="role-desc">Chơi game, ôn flashcard</span>
          </button>
          <button type="button" class="role teacher px-surface" @click.stop="choose('teacher')">
            <svg viewBox="0 0 12 14" width="72" height="84" aria-hidden="true" shape-rendering="crispEdges">
              <path fill="var(--px-slate)" d="M2 0h8v2h1v2H1V2h1z" />
              <path fill="var(--px-orange)" d="M2 3h8v3H2z" />
              <path fill="var(--px-ink)" d="M3 3h2v1H3zM7 3h2v1H7zM4 4h1v1H4zM7 4h1v1H7zM5 5h2v1H5z" />
              <path fill="var(--px-lime)" d="M1 7h10v4H1z" />
              <path fill="var(--px-paper)" d="M5 7h2v4H5z" />
              <path fill="var(--px-yellow)" d="M0 8h3v3H0z" />
              <path fill="var(--px-navy)" d="M3 11h2v3H3zM7 11h2v3H7z" />
            </svg>
            <span class="role-name">Giáo viên / Quản trị viên</span>
            <span class="role-desc">Đăng nhập, quản lý lớp, xem tiến độ</span>
          </button>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.boot {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: grid;
  place-items: center;
  overflow: hidden;
  padding: var(--sp-4);
  background-color: var(--color-field);
  background-image: var(--pattern-stars);
  cursor: default;
}

/* ---------- falling letters ---------- */
.letters {
  position: absolute;
  inset: 0;
  pointer-events: none;
}
.col {
  position: absolute;
  top: 0;
  writing-mode: vertical-rl;
  text-orientation: upright;
  font-size: var(--fs-arcade-md);
  letter-spacing: 6px;
  opacity: 0.35;
  transform: translateY(-120%);
}
.col.steel {
  color: var(--color-border-dim);
}
.col.cyan {
  color: var(--color-info);
  opacity: 0.25;
}
.col.yellow {
  color: var(--color-highlight);
  opacity: 0.18;
}
@keyframes col-fall {
  from {
    transform: translateY(-120%);
  }
  to {
    transform: translateY(110vh);
  }
}
@media (prefers-reduced-motion: no-preference) {
  .col {
    animation: col-fall 5s steps(24) infinite;
  }
}
/* scanlines over everything */
.scan {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: repeating-linear-gradient(var(--color-scanline) 0 2px, transparent 2px 4px);
}

/* ---------- centre column ---------- */
.center {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--sp-5);
  width: min(100%, 720px);
  text-align: center;
}
.logo {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  font-size: clamp(32px, 9vw, 64px);
  line-height: 1.2;
  color: var(--color-info);
  text-shadow:
    4px 4px 0 var(--color-border-dim),
    8px 8px 0 var(--color-shadow);
}
.letter {
  display: inline-block;
}
.letter.rain {
  color: var(--color-highlight);
  text-shadow:
    4px 4px 0 var(--color-border-dim),
    8px 8px 0 var(--color-shadow);
}
.letter.gap {
  margin-left: 0.5em;
}
@keyframes letter-drop {
  0% {
    transform: translateY(-60vh);
    opacity: 0;
  }
  70% {
    transform: translateY(8px);
    opacity: 1;
  }
  100% {
    transform: translateY(0);
  }
}
@keyframes letter-bob {
  50% {
    transform: translateY(-6px);
  }
}
@media (prefers-reduced-motion: no-preference) {
  .letter {
    animation:
      letter-drop 0.6s steps(8) both,
      letter-bob 1.6s steps(2) infinite;
  }
}

.cloud {
  image-rendering: pixelated;
}
@keyframes drops {
  to {
    transform: translateY(3px);
    opacity: 0.2;
  }
}
@media (prefers-reduced-motion: no-preference) {
  .drops {
    animation: drops 0.5s steps(3) infinite;
  }
}

.sub {
  font-size: var(--fs-lg);
  color: var(--color-text-muted);
}
.start {
  padding: var(--sp-4) var(--sp-6);
  background: var(--color-danger-bg);
  color: var(--color-text-on-danger);
  border: var(--border) solid var(--color-outline);
  box-shadow: var(--shadow-lg);
  font-size: clamp(16px, 4vw, 24px);
  cursor: pointer;
}
.start:hover {
  filter: brightness(1.15);
}
.start:active {
  transform: translate(4px, 4px);
  box-shadow: var(--shadow);
}
.hint {
  font-size: var(--fs-sm);
  color: var(--color-text-muted);
}

/* ---------- loading ---------- */
.load-label {
  font-size: var(--fs-arcade-md);
  color: var(--color-text);
}
.pct {
  color: var(--color-highlight);
}
.ready {
  color: var(--color-success);
  font-size: var(--fs-arcade-lg);
}
.bar {
  display: grid;
  grid-template-columns: repeat(20, 1fr);
  gap: 3px;
  width: min(100%, 480px);
  height: 28px;
  padding: 4px;
  border: var(--border) solid var(--color-outline);
  background: var(--color-shadow);
  box-shadow: var(--shadow-lg);
}
.cell {
  background: var(--color-bg);
}
.cell.on {
  background: var(--color-fill-success);
  box-shadow: inset 0 -4px 0 var(--color-border-dim);
}
.cell.on:nth-child(n + 15) {
  background: var(--color-accent);
  box-shadow: inset 0 -4px 0 var(--color-border-dim);
}
.tip {
  max-width: 520px;
  font-size: var(--fs-md);
  color: var(--color-text);
}
.tip-k {
  margin-right: var(--sp-2);
  padding: 2px var(--sp-1);
  background: var(--color-fill-info);
  color: var(--color-text-on-accent);
  font-size: var(--fs-arcade-sm);
  vertical-align: middle;
}

/* ---------- role ---------- */
.who {
  font-size: var(--fs-arcade-md);
  color: var(--color-highlight);
}
.who-vi {
  font-size: var(--fs-xl);
  text-shadow: 4px 4px 0 var(--color-shadow);
}
.roles {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--sp-6);
  width: 100%;
}
@media (max-width: 560px) {
  .roles {
    grid-template-columns: 1fr;
    gap: var(--sp-4);
  }
}
.role {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--sp-2);
  padding: var(--sp-6) var(--sp-4);
  background: var(--color-surface);
  color: var(--color-text);
  border: var(--border) solid var(--color-outline);
  box-shadow: var(--shadow-lg);
  font: inherit;
  cursor: pointer;
}
.role svg {
  image-rendering: pixelated;
}
.role:hover,
.role:focus-visible {
  filter: brightness(0.94);
}
.role.student:hover,
.role.student:focus-visible {
  border-color: var(--color-info);
}
.role.teacher:hover,
.role.teacher:focus-visible {
  border-color: var(--color-success);
}
.role:active {
  transform: translate(4px, 4px);
  box-shadow: var(--shadow);
}
@keyframes role-bounce {
  50% {
    transform: translateY(-4px);
  }
}
@media (prefers-reduced-motion: no-preference) {
  .role:hover svg,
  .role:focus-visible svg {
    animation: role-bounce 0.4s steps(2) infinite;
  }
}
.role-name {
  font-size: var(--fs-lg);
}
.role-desc {
  font-size: var(--fs-sm);
  color: var(--color-text-muted);
}
@media (max-width: 560px) {
  .role {
    flex-direction: row;
    flex-wrap: wrap;
    justify-content: center;
    padding: var(--sp-4);
  }
  .role svg {
    width: 48px;
    height: 56px;
  }
}
</style>
