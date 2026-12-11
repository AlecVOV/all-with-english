<script setup lang="ts">
/** A battle question as the class sees it, for every kind (projector and phones). */
import type { BattleQuestion } from '../utils/battle';
import { KIND_LABELS } from '../utils/battle';

withDefaults(defineProps<{ q: BattleQuestion; big?: boolean }>(), { big: false });
const tiles = (s: string) => [...s];
</script>

<template>
  <div class="prompt" :class="{ big }">
    <p class="kind">{{ KIND_LABELS[q.kind] }}</p>

    <template v-if="q.kind === 'choice-meaning'">
      <p class="term font-arcade">{{ q.term }}</p>
      <p class="ask">nghĩa là gì?</p>
    </template>

    <template v-else-if="q.kind === 'truefalse'">
      <p class="term font-arcade">{{ q.term }}</p>
      <p class="pair">= <strong>{{ q.shownMeaning }}</strong></p>
      <p class="ask">Đúng hay sai?</p>
    </template>

    <template v-else-if="q.kind === 'listen'">
      <p class="ask listen" aria-live="polite">🔊 Nghe và gõ lại từ</p>
      <p class="tiles font-arcade" :aria-label="`Từ có ${q.pattern.replace(/[^_]/g, '').length} chữ cái`">
        <span v-for="(ch, i) in tiles(q.pattern)" :key="i" class="tile px-surface" :class="{ gap: ch === '_', space: ch === ' ' }">{{ ch === '_' || ch === ' ' ? '' : ch }}</span>
      </p>
    </template>

    <template v-else>
      <p class="meaning">{{ q.meaning }}</p>
      <p v-if="q.kind === 'scramble'" class="tiles font-arcade" :aria-label="`Chữ cái xáo trộn: ${q.scrambled}`">
        <span v-for="(ch, i) in tiles(q.scrambled ?? '')" :key="i" class="tile px-surface" :class="{ space: ch === ' ' }">{{ ch === ' ' ? '' : ch }}</span>
      </p>
      <p v-else-if="q.kind === 'type'" class="tiles font-arcade" :aria-label="`Gợi ý: ${q.pattern}`">
        <span v-for="(ch, i) in tiles(q.pattern)" :key="i" class="tile px-surface" :class="{ gap: ch === '_', space: ch === ' ' }">{{ ch === '_' || ch === ' ' ? '' : ch }}</span>
      </p>
    </template>
  </div>
</template>

<style scoped>
.prompt {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--sp-3);
  text-align: center;
}
.kind {
  padding: 2px var(--sp-2);
  background: var(--color-shadow);
  color: var(--color-on-shadow);
  font-size: var(--fs-sm);
}
.meaning {
  font-size: var(--fs-xl);
  overflow-wrap: anywhere;
}
.big .meaning {
  font-size: clamp(36px, 5vw, 64px);
  line-height: 1.1;
}
.term {
  color: var(--color-highlight);
  font-size: var(--fs-arcade-lg);
  overflow-wrap: anywhere;
}
.big .term {
  font-size: clamp(24px, 4vw, 48px);
}
.pair {
  font-size: var(--fs-xl);
}
.big .pair {
  font-size: clamp(32px, 4.5vw, 56px);
}
.ask {
  color: var(--color-text-muted);
  font-size: var(--fs-lg);
}
.ask.listen {
  color: var(--color-text);
  font-size: var(--fs-xl);
}
.tiles {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 4px;
}
.tile {
  display: grid;
  place-items: center;
  width: 30px;
  height: 38px;
  background: var(--color-surface);
  color: var(--color-text);
  border: 2px solid var(--color-shadow);
  font-size: var(--fs-arcade-sm);
  text-transform: uppercase;
}
.big .tile {
  width: 40px;
  height: 48px;
  font-size: var(--fs-arcade-md);
}
.tile.gap {
  background: var(--color-surface-sunken);
  border: 2px dashed var(--color-highlight);
}
.tile.space {
  width: 12px;
  background: none;
  border: 0;
}
</style>
