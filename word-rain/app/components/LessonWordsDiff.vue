<script setup lang="ts">
import { posShort } from '../utils/wordLine';
/**
 * A lesson's words, marked against an earlier version: new words, removed
 * words (struck through) and changed ones (old → new). Without `before`,
 * just the list.
 */
import { computed } from 'vue';
import { diffItems, type LessonItem } from '../utils/lessonDiff';

const props = defineProps<{ after: LessonItem[]; before?: LessonItem[] | null }>();

interface Row {
  key: string;
  kind: 'same' | 'added' | 'changed' | 'removed';
  after: LessonItem;
  before: LessonItem | null;
}
const rows = computed<Row[]>(() => {
  if (!props.before) return props.after.map((w) => ({ key: w.id, kind: 'same', after: w, before: null }));
  const d = diffItems(props.before, props.after);
  const added = new Set(d.added.map((w) => w.id));
  const changed = new Map(d.changed.map((c) => [c.after.id, c.before]));
  const out: Row[] = props.after.map((w) => ({
    key: w.id,
    kind: added.has(w.id) ? 'added' : changed.has(w.id) ? 'changed' : 'same',
    after: w,
    before: changed.get(w.id) ?? null,
  }));
  for (const r of d.removed) out.push({ key: `x-${r.id}`, kind: 'removed', after: r, before: null });
  return out;
});
const counts = computed(() => ({
  added: rows.value.filter((r) => r.kind === 'added').length,
  removed: rows.value.filter((r) => r.kind === 'removed').length,
  changed: rows.value.filter((r) => r.kind === 'changed').length,
}));
</script>

<template>
  <div class="diff">
    <p v-if="before" class="legend">
      <span class="k added">+{{ counts.added }} mới</span>
      <span class="k removed">−{{ counts.removed }} bỏ</span>
      <span class="k changed">{{ counts.changed }} sửa</span>
      so với bản trước
    </p>
    <ol class="words">
      <li v-for="r in rows" :key="r.key" :class="r.kind">
        <span class="mark" aria-hidden="true">{{ r.kind === 'added' ? '+' : r.kind === 'removed' ? '−' : r.kind === 'changed' ? '~' : '·' }}</span>
        <span class="sr-only">{{ r.kind === 'added' ? 'từ mới' : r.kind === 'removed' ? 'đã bỏ' : r.kind === 'changed' ? 'đã sửa' : '' }}</span>
        <span class="term">
          <s v-if="r.before && r.before.term !== r.after.term" class="old">{{ r.before.term }}</s>
          {{ r.after.term }}
          <s v-if="r.before && posShort(r.before.pos) && posShort(r.before.pos) !== posShort(r.after.pos)" class="old pos-tag">{{ posShort(r.before.pos) }}</s>
          <span v-if="r.after.pos" class="pos-tag">{{ posShort(r.after.pos) }}</span>
        </span>
        <span class="meaning">
          <s v-if="r.before && r.before.meaning !== r.after.meaning" class="old">{{ r.before.meaning }}</s>
          {{ r.after.meaning }}
        </span>
      </li>
    </ol>
  </div>
</template>

<style scoped>
.diff {
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
}
.legend {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-2);
  align-items: center;
  color: var(--color-text-muted);
  font-size: var(--fs-sm);
}
.k {
  padding: 0 var(--sp-1);
  border: 2px solid currentColor;
}
.k.added,
.added .mark {
  color: var(--color-success);
}
.k.removed,
.removed .mark {
  color: var(--color-danger);
}
.k.changed,
.changed .mark {
  color: var(--color-warm);
}
.words {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-family: var(--font-read);
  font-size: var(--fs-read);
}
.words li {
  display: grid;
  grid-template-columns: 1.5em minmax(0, 1fr) minmax(0, 1.4fr);
  gap: var(--sp-2);
  padding: 2px var(--sp-2);
  border-bottom: 1px solid var(--color-border-dim);
}
.removed .term,
.removed .meaning {
  text-decoration: line-through;
  color: var(--color-text-muted);
}
.term {
  font-weight: 700;
}
.old {
  margin-right: var(--sp-1);
  color: var(--color-text-muted);
}
.mark {
  text-align: center;
  color: var(--color-text-muted);
}
/* part of speech, round 11 */
.pos-tag {
  display: inline-block;
  margin-left: var(--sp-1);
  color: var(--color-info);
  font-family: var(--font-pixel);
  font-size: var(--fs-sm);
  letter-spacing: 0;
  text-transform: none;
  white-space: nowrap;
}
</style>
