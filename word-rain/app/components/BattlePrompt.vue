<script setup lang="ts">
/** A battle question as the class sees it, for every kind (projector and phones). */
import type { BattleQuestion } from '../utils/battle';
import { KIND_LABELS } from '../utils/battle';

withDefaults(defineProps<{ q: BattleQuestion; big?: boolean }>(), { big: false });
const gapTile = (ch: string) => ['px-surface', { gap: ch === '_' }];
const plainTile = () => 'px-surface';
</script>

<template>
  <div class="prompt" :class="{ big }">
    <p class="kind">{{ KIND_LABELS[q.kind] }}</p>

    <template v-if="q.kind === 'choice-meaning'">
      <p v-fit-text="{ min: 12 }" class="term font-arcade">{{ q.term }}</p>
      <p class="ask">nghĩa là gì?</p>
    </template>

    <template v-else-if="q.kind === 'truefalse'">
      <p v-fit-text="{ min: 12 }" class="term font-arcade">{{ q.term }}</p>
      <p class="pair">= <strong>{{ q.shownMeaning }}</strong></p>
      <p class="ask">Đúng hay sai?</p>
    </template>

    <template v-else-if="q.kind === 'wordform'">
      <p class="pair">
        <span v-fit-text="{ min: 12 }" class="term font-arcade">{{ q.term }}</span> ({{ q.fromPos }})<template v-if="q.meaning"> — {{ q.meaning }}</template>
      </p>
      <p class="ask">→ ? <strong>({{ q.toPos }})</strong></p>
      <p class="tiles font-arcade" :aria-label="`Từ có ${q.pattern.replace(/[^_]/g, '').length} chữ cái`">
        <LetterTiles :text="q.pattern" :max-px="big ? 40 : 30" :min-px="14" :tile-class="gapTile" />
      </p>
    </template>

    <template v-else-if="q.kind === 'listen'">
      <p class="ask listen" aria-live="polite">🔊 Nghe và gõ lại từ</p>
      <p class="tiles font-arcade" :aria-label="`Từ có ${q.pattern.replace(/[^_]/g, '').length} chữ cái`">
        <LetterTiles :text="q.pattern" :max-px="big ? 40 : 30" :min-px="14" :tile-class="gapTile" />
      </p>
    </template>

    <template v-else>
      <p v-fit-text="{ min: 20 }" class="meaning">{{ q.meaning }}</p>
      <p v-if="q.kind === 'scramble'" class="tiles font-arcade" :aria-label="`Chữ cái xáo trộn: ${q.scrambled}`">
        <LetterTiles :text="q.scrambled ?? ''" :max-px="big ? 40 : 30" :min-px="14" :tile-class="plainTile" />
      </p>
      <p v-else-if="q.kind === 'type'" class="tiles font-arcade" :aria-label="`Gợi ý: ${q.pattern}`">
        <LetterTiles :text="q.pattern" :max-px="big ? 40 : 30" :min-px="14" :tile-class="gapTile" />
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
  width: 100%;
  font-size: var(--fs-xl);
}
.big .meaning {
  font-size: clamp(36px, 5vw, 64px);
  line-height: 1.1;
}
.term {
  width: 100%;
  color: var(--color-highlight);
  font-size: var(--fs-arcade-lg);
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
  width: 100%;
}
.tiles :deep(.tile) {
  background: var(--color-surface);
  color: var(--color-text);
  border: 2px solid var(--color-shadow);
}
.tiles :deep(.tile.gap) {
  background: var(--color-surface-sunken);
  border: 2px dashed var(--color-highlight);
}
</style>
