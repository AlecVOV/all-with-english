<script setup lang="ts">
/** One student's points per round on one lesson, oldest → newest: a small line with dots and a tooltip per round. */
import { computed, ref } from 'vue';

const props = defineProps<{
  rounds: Array<{ points: number; createdAt?: string | null; completed: boolean }>;
}>();

const W = 320;
const H = 64;
const PAD = 8;
const hover = ref<number | null>(null);

const max = computed(() => Math.max(1, ...props.rounds.map((r) => r.points)));
const pts = computed(() =>
  props.rounds.map((r, i) => ({
    x: props.rounds.length === 1 ? W / 2 : PAD + (i * (W - 2 * PAD)) / (props.rounds.length - 1),
    y: H - PAD - (r.points / max.value) * (H - 2 * PAD),
    r,
  })),
);
const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : '');
const summary = computed(() => {
  const list = props.rounds;
  if (!list.length) return '';
  return `${list.length} lượt, điểm từ ${list[0]!.points} lúc đầu đến ${list.at(-1)!.points} gần nhất, cao nhất ${max.value}`;
});
</script>

<template>
  <figure v-if="rounds.length > 1" class="spark">
    <figcaption class="cap">Điểm từng lượt <span class="muted">(cũ → mới)</span></figcaption>
    <div class="wrap">
      <svg :viewBox="`0 0 ${W} ${H}`" role="img" :aria-label="summary">
        <line :x1="PAD" :x2="W - PAD" :y1="H - PAD" :y2="H - PAD" class="base" />
        <polyline :points="pts.map((p) => `${p.x},${p.y}`).join(' ')" class="line" />
        <g v-for="(p, i) in pts" :key="i">
          <circle :cx="p.x" :cy="p.y" r="4" class="dot" :class="{ done: p.r.completed, on: hover === i }" />
          <!-- larger invisible hit target -->
          <circle :cx="p.x" :cy="p.y" r="12" class="hit" @mouseenter="hover = i" @mouseleave="hover = null" />
        </g>
      </svg>
      <p v-if="hover !== null" class="tip px-surface" :style="{ left: `${(pts[hover]!.x / W) * 100}%` }">
        {{ pts[hover]!.r.points }} điểm · {{ when(pts[hover]!.r.createdAt) }}<template v-if="!pts[hover]!.r.completed"> · chưa xong</template>
      </p>
    </div>
    <p class="muted legend">Chấm đặc: lượt hạ hết từ · chấm rỗng: lượt dừng giữa chừng</p>
  </figure>
</template>

<style scoped>
.spark {
  margin: var(--sp-3) 0 0;
  max-width: 420px;
}
.cap,
.muted {
  font-size: var(--fs-sm);
}
.muted {
  color: var(--color-text-muted);
}
.wrap {
  position: relative;
}
svg {
  display: block;
  width: 100%;
  height: auto;
  overflow: visible;
}
.base {
  stroke: var(--color-border-dim);
  stroke-width: 1;
}
.line {
  fill: none;
  stroke: var(--color-chart);
  stroke-width: 2;
  vector-effect: non-scaling-stroke;
}
.dot {
  fill: var(--color-surface-sunken);
  stroke: var(--color-chart-hover);
  stroke-width: 2;
  vector-effect: non-scaling-stroke;
}
.dot.done {
  fill: var(--color-chart-hover);
}
.dot.on {
  stroke: var(--color-highlight);
}
.hit {
  fill: transparent;
  cursor: default;
}
.tip {
  position: absolute;
  top: -8px;
  transform: translate(-50%, -100%);
  padding: 2px var(--sp-2);
  background: var(--color-surface);
  border: 2px solid var(--color-border);
  font-size: var(--fs-sm);
  white-space: nowrap;
  pointer-events: none;
}
.legend {
  margin-top: var(--sp-1);
}
</style>
