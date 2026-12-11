<script setup lang="ts">
/** One-series horizontal bars with the label above and the value at the bar's end (text ink, not bar color). */
import { computed } from 'vue';

const props = defineProps<{
  title: string;
  rows: Array<{ key: string; label: string; sub?: string; value: number }>;
  unit: string;
  empty: string;
}>();

const max = computed(() => Math.max(1, ...props.rows.map((r) => r.value)));
</script>

<template>
  <figure class="chart">
    <figcaption class="title">{{ title }}</figcaption>
    <p v-if="!rows.length" class="empty">{{ empty }}</p>
    <ol v-else class="rows">
      <li v-for="r in rows" :key="r.key" class="row" :aria-label="`${r.label}${r.sub ? ` (${r.sub})` : ''}: ${r.value} ${unit}`">
        <span class="label" aria-hidden="true"><strong>{{ r.label }}</strong><span v-if="r.sub" class="sub"> · {{ r.sub }}</span></span>
        <span class="track" aria-hidden="true">
          <span class="bar" :style="{ width: `${(r.value / max) * 100}%` }" />
          <span class="value">{{ r.value }}</span>
        </span>
      </li>
    </ol>
  </figure>
</template>

<style scoped>
.chart {
  margin: 0;
  padding: var(--sp-3) var(--sp-4);
  background: var(--color-surface-sunken);
  border: 2px solid var(--color-border-dim);
}
.title {
  margin-bottom: var(--sp-3);
  font-size: var(--fs-md);
}
.empty {
  color: var(--color-text-muted);
  font-size: var(--fs-sm);
}
.rows {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
}
.label {
  display: block;
  font-size: var(--fs-sm);
  overflow-wrap: anywhere;
}
.label strong {
  font-weight: 400;
  color: var(--color-text);
}
.sub {
  color: var(--color-text-muted);
}
.track {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
}
.bar {
  height: 12px;
  min-width: 2px;
  background: var(--color-chart);
}
.row:hover .bar {
  background: var(--color-chart-hover);
}
.value {
  color: var(--color-text);
  font-size: var(--fs-sm);
}
</style>
