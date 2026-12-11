<script setup lang="ts">
/**
 * One particle runner for every theme: ambient pieces (snow, petals,
 * fireflies, bubbles, notes…) and celebration bursts, all from the theme's
 * definition (app/themes). Capped (AMBIENT_MAX, a few per burst) so slow
 * phones do not stutter. Off with the FX toggle (html.fx-off) and when the
 * system asks for reduced motion.
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type { PixelArt, ThemeDef } from '../themes/types';
import { artSize } from '../themes/types';

const AMBIENT_MAX = 14;
const AMBIENT_MAX_SMALL = 7;

const { def } = useTheme();
const { fxOn } = useSettings();
const { bursts } = useThemeFx();

const reduced = ref(false);
const small = ref(false);
let mq: MediaQueryList | null = null;
const onMq = () => (reduced.value = !!mq?.matches);
onMounted(() => {
  mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  onMq();
  mq.addEventListener('change', onMq);
  small.value = window.innerWidth < 600;
});
onBeforeUnmount(() => mq?.removeEventListener('change', onMq));

const enabled = computed(() => fxOn.value && !reduced.value);

/** deterministic pseudo-random, so a re-render does not reshuffle the sky */
function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

interface Piece {
  key: string;
  art: PixelArt;
  scale: number;
  motion: string;
  glow: boolean;
  style: Record<string, string>;
}

function ambientOf(d: ThemeDef, n: number): Piece[] {
  if (!d.particles.length) return [];
  const r = rng(d.id.length * 97 + 7);
  return Array.from({ length: n }, (_, i) => {
    const k = d.particles[i % d.particles.length]!;
    const dur = k.speed[0] + r() * (k.speed[1] - k.speed[0]);
    return {
      key: `${d.id}-${i}`,
      art: k.art,
      scale: k.scale,
      motion: k.motion,
      glow: !!k.glow,
      style: {
        left: `${Math.round(r() * 100)}%`,
        top: `${Math.round(r() * 90)}%`,
        animationDuration: `${dur.toFixed(1)}s`,
        animationDelay: `${(-r() * dur).toFixed(1)}s`,
        '--sway': `${Math.round((r() - 0.5) * 60)}px`,
      },
    };
  });
}

const ambient = computed(() => (enabled.value ? ambientOf(def.value, small.value ? AMBIENT_MAX_SMALL : AMBIENT_MAX) : []));

/** the pieces of one burst: [art, motion class, style][] */
function burstPieces(b: { id: number; kind: 'correct' | 'clear'; x: number | null; y: number | null }) {
  const d = def.value;
  const r = rng(b.id * 31 + 3);
  const vw = typeof window === 'undefined' ? 800 : window.innerWidth;
  const vh = typeof window === 'undefined' ? 600 : window.innerHeight;
  const cx = b.x ?? vw / 2;
  const cy = b.y ?? vh / 3;
  const out: Array<{ key: string; art: PixelArt; cls: string; style: Record<string, string> }> = [];
  const push = (art: PixelArt, cls: string, x: number, y: number, dx: number, dy: number, delay = 0) =>
    out.push({
      key: `${b.id}-${out.length}`,
      art,
      cls,
      style: { left: `${x}px`, top: `${y}px`, '--dx': `${dx}px`, '--dy': `${dy}px`, animationDelay: `${delay}s` },
    });
  if (b.kind === 'correct') {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + r();
      push(d.correct, 'pop', cx, cy, Math.cos(a) * 50, Math.sin(a) * 50 - 30);
    }
    return out;
  }
  const dot = (n: 1 | 2 | 3 | 4): PixelArt => ({ rows: [`${n}${n}`, `${n}${n}`] });
  if (d.clear === 'fireworks') {
    for (let f = 0; f < 3; f++) {
      const fx = vw * (0.25 + 0.25 * f);
      const fy = vh * (0.2 + 0.15 * r());
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        push(dot((((i + f) % 3) + 1) as 1 | 2 | 3), 'pop slow', fx, fy, Math.cos(a) * 90, Math.sin(a) * 90, f * 0.45);
      }
    }
  } else if (d.clear === 'lanterns') {
    for (let i = 0; i < 9; i++) push(d.streak, 'rise', vw * (0.08 + 0.1 * i), vh + 20, 0, -(vh + 120), r() * 0.8);
  } else if (d.clear === 'confetti') {
    for (let i = 0; i < 28; i++) {
      const left = i % 2 === 0;
      push(dot(((i % 4) + 1) as 1 | 2 | 3 | 4), 'pop slow', left ? 0 : vw, vh * 0.7, (left ? 1 : -1) * (vw * (0.2 + 0.3 * r())), -vh * (0.3 + 0.3 * r()), r() * 0.3);
    }
  } else if (d.clear === 'rise') {
    for (let i = 0; i < 14; i++) push(d.correct, 'rise', vw * r(), vh + 10, 0, -(vh * (0.6 + 0.4 * r())), r() * 0.8);
  } else {
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      push(i % 2 ? d.correct : dot(1), 'pop slow', cx, cy, Math.cos(a) * 160, Math.sin(a) * 120, r() * 0.2);
    }
  }
  return out;
}

const burstEls = computed(() => (enabled.value ? bursts.value.flatMap(burstPieces) : []));
const px = (art: PixelArt, scale: number) => artSize(art).w * scale;
</script>

<template>
  <div class="fx" aria-hidden="true">
    <span v-for="p in ambient" :key="p.key" class="piece" :class="[p.motion, { glow: p.glow }]" :style="p.style">
      <ThemeIcon :art="p.art" :size="px(p.art, p.scale)" />
    </span>
    <span v-for="p in burstEls" :key="p.key" class="burst" :class="p.cls" :style="p.style">
      <ThemeIcon :art="p.art" :size="px(p.art, 3)" />
    </span>
  </div>
</template>

<style scoped>
.fx {
  position: fixed;
  inset: 0;
  z-index: 40;
  overflow: hidden;
  pointer-events: none;
}
.piece {
  position: absolute;
  opacity: 0.75;
  animation-iteration-count: infinite;
  animation-timing-function: linear;
  will-change: transform;
}
.piece.glow {
  filter: drop-shadow(0 0 3px var(--t-d1));
}
.piece.fall {
  top: -8% !important;
  animation-name: fx-fall;
}
.piece.diagonal {
  top: -8% !important;
  animation-name: fx-diagonal;
}
.piece.rise {
  top: 104% !important;
  animation-name: fx-rise;
}
.piece.float {
  animation-name: fx-float;
  animation-timing-function: steps(24);
}
.piece.fly {
  left: -10% !important;
  animation-name: fx-fly;
}
@keyframes fx-fall {
  50% {
    transform: translate(var(--sway), 55vh);
  }
  to {
    transform: translate(0, 112vh);
  }
}
@keyframes fx-diagonal {
  to {
    transform: translate(-35vw, 112vh) rotate(160deg);
  }
}
@keyframes fx-rise {
  50% {
    transform: translate(var(--sway), -55vh);
  }
  to {
    transform: translate(0, -112vh);
  }
}
@keyframes fx-float {
  0%,
  100% {
    transform: translate(0, 0);
    opacity: 0.2;
  }
  30% {
    transform: translate(var(--sway), -24px);
    opacity: 0.9;
  }
  60% {
    transform: translate(calc(var(--sway) * -0.5), -48px);
    opacity: 0.5;
  }
}
@keyframes fx-fly {
  25% {
    transform: translate(30vw, -20px);
  }
  50% {
    transform: translate(60vw, 10px);
  }
  to {
    transform: translate(120vw, -10px);
  }
}

.burst {
  position: absolute;
  margin: -6px 0 0 -6px;
  animation-fill-mode: both;
}
.burst.pop {
  animation: fx-pop 0.9s steps(9) both;
}
.burst.pop.slow {
  animation-duration: 1.8s;
  animation-timing-function: steps(18);
}
.burst.rise {
  animation: fx-rise-once 2.6s steps(26) both;
}
@keyframes fx-pop {
  from {
    transform: translate(0, 0);
    opacity: 1;
  }
  to {
    transform: translate(var(--dx), var(--dy));
    opacity: 0;
  }
}
@keyframes fx-rise-once {
  from {
    transform: translate(0, 0);
    opacity: 1;
  }
  80% {
    opacity: 1;
  }
  to {
    transform: translate(var(--dx), var(--dy));
    opacity: 0;
  }
}
/* FX toggle off or reduced motion: nothing moves (the component also renders nothing) */
:global(html.fx-off) .fx {
  display: none;
}
@media (prefers-reduced-motion: reduce) {
  .fx {
    display: none;
  }
}
</style>
