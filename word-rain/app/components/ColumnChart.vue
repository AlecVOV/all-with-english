<script setup lang="ts">
/**
 * One-series column chart (e.g. rounds per day). Square pixel columns with a
 * 2px gap, a recessive baseline and top gridline, a tooltip on hover/focus,
 * and a table view for screen readers and exact numbers.
 */
import { computed } from 'vue';

const props = defineProps<{
  title: string;
  points: Array<{ key: string; label: string; long: string; value: number }>;
  /** e.g. "lượt" */
  unit: string;
}>();

const max = computed(() => Math.max(1, ...props.points.map((p) => p.value)));
const total = computed(() => props.points.reduce((s, p) => s + p.value, 0));
</script>

<template>
  <figure class="chart px-sunken">
    <figcaption class="title">{{ title }} <span class="total">· tổng {{ total }} {{ unit }}</span></figcaption>
    <div class="plot">
      <span class="ymax font-arcade" aria-hidden="true">{{ max }}</span>
      <div class="cols" role="list">
        <div
          v-for="p in points"
          :key="p.key"
          class="col"
          role="listitem"
          tabindex="0"
          :aria-label="`${p.long}: ${p.value} ${unit}`"
        >
          <span class="bar" :style="{ height: `${(p.value / max) * 100}%` }" />
          <span class="tip px-surface" aria-hidden="true">{{ p.long }}<br /><strong>{{ p.value }}</strong> {{ unit }}</span>
        </div>
      </div>
    </div>
    <div class="xlabels" aria-hidden="true">
      <span v-for="p in points" :key="p.key">{{ p.label }}</span>
    </div>
    <details class="table-view">
      <summary>Xem dạng bảng</summary>
      <table>
        <tbody>
          <tr v-for="p in points" :key="p.key">
            <th scope="row">{{ p.long }}</th>
            <td>{{ p.value }}</td>
          </tr>
        </tbody>
      </table>
    </details>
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
.total {
  color: var(--color-text-muted);
  font-size: var(--fs-sm);
}
.plot {
  position: relative;
  height: 140px;
  padding-left: 28px;
  border-bottom: 2px solid var(--color-border-dim);
}
/* top gridline at the max value */
.plot::before {
  content: '';
  position: absolute;
  left: 28px;
  right: 0;
  top: 0;
  border-top: 1px dashed var(--color-border-dim);
}
.ymax {
  position: absolute;
  left: 0;
  top: -6px;
  color: var(--color-text-muted);
  font-size: var(--fs-arcade-xs);
}
.cols {
  display: flex;
  align-items: flex-end;
  gap: 2px;
  height: 100%;
}
.col {
  position: relative;
  flex: 1;
  display: flex;
  align-items: flex-end;
  height: 100%;
  outline-offset: 0;
}
.bar {
  width: 100%;
  min-height: 0;
  background: var(--color-chart);
}
.col:hover .bar,
.col:focus-visible .bar {
  background: var(--color-chart-hover);
}
.tip {
  position: absolute;
  bottom: calc(100% + 6px);
  left: 50%;
  z-index: 2;
  display: none;
  transform: translateX(-50%);
  padding: var(--sp-1) var(--sp-2);
  background: var(--color-surface);
  color: var(--color-text);
  border: 2px solid var(--color-border);
  font-size: var(--fs-sm);
  white-space: nowrap;
  pointer-events: none;
}
.col:hover .tip,
.col:focus-visible .tip {
  display: block;
}
.xlabels {
  display: flex;
  gap: 2px;
  padding-left: 28px;
  margin-top: var(--sp-1);
}
.xlabels span {
  flex: 1;
  color: var(--color-text-muted);
  font-size: 14px;
  text-align: center;
  font-family: var(--font-read);
}
.table-view {
  margin-top: var(--sp-2);
  font-size: var(--fs-sm);
}
.table-view summary {
  color: var(--color-info);
  cursor: pointer;
}
.table-view table {
  margin-top: var(--sp-1);
  border-collapse: collapse;
}
.table-view th,
.table-view td {
  padding: 0 var(--sp-3) 0 0;
  font-weight: 400;
  text-align: left;
}
</style>
