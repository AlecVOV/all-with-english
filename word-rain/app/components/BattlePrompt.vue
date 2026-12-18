<script setup lang="ts">
/**
 * A battle question as the class sees it, for every kind (projector and phones).
 *
 * Long words: the prompt always spans its panel (it used to shrink-wrap its
 * own text, so v-fit-text measured the text against itself and never made a
 * long word smaller: "environmentally friendly" ran out of the projector's
 * panel). A word longer than ARCADE_MAX_LETTERS is shown in the pixel font
 * (about half as wide), still big; v-fit-text then fits it, never below
 * 28 px on the projector and 16 px on a phone. Words never break inside;
 * a phrase wraps between its words.
 */
import { computed } from 'vue';
import type { BattleQuestion } from '../utils/battle';
import { KIND_LABELS } from '../utils/battle';
import { isLongTerm } from '../utils/fitText';

const props = withDefaults(defineProps<{ q: BattleQuestion; big?: boolean }>(), { big: false });
const long = computed(() => isLongTerm(props.q.term ?? ''));
const termClass = computed(() => ['term', long.value ? 'long' : 'font-arcade']);
const fit = computed(() => ({ min: props.big ? 28 : 16 }));
const gapTile = (ch: string) => ['px-surface', { gap: ch === '_' }];
const plainTile = () => 'px-surface';
</script>

<template>
  <div class="prompt" :class="{ big }">
    <p class="kind">{{ KIND_LABELS[q.kind] }}</p>

    <template v-if="q.kind === 'choice-meaning'">
      <p v-fit-text="fit" :class="termClass">{{ q.term }}</p>
      <p class="ask">nghĩa là gì?</p>
    </template>

    <template v-else-if="q.kind === 'truefalse'">
      <p v-fit-text="fit" :class="termClass">{{ q.term }}</p>
      <p class="pair">= <strong>{{ q.shownMeaning }}</strong></p>
      <p class="ask">Đúng hay sai?</p>
    </template>

    <template v-else-if="q.kind === 'wordform'">
      <p v-fit-text="fit" :class="termClass">{{ q.term }}</p>
      <p class="pair">({{ q.fromPos }})<template v-if="q.meaning"> — {{ q.meaning }}</template></p>
      <p class="ask">→ ? <strong>({{ q.toPos }})</strong></p>
      <p class="tiles font-arcade" :aria-label="`Từ có ${q.pattern.replace(/[^_]/g, '').length} chữ cái`">
        <LetterTiles :text="q.pattern" :max-px="big ? 40 : 30" :min-px="big ? 14 : 11" :gap-px="big ? 4 : 2" :tile-class="gapTile" />
      </p>
    </template>

    <template v-else-if="q.kind === 'listen'">
      <p class="ask listen" aria-live="polite">🔊 Nghe và gõ lại từ</p>
      <p class="tiles font-arcade" :aria-label="`Từ có ${q.pattern.replace(/[^_]/g, '').length} chữ cái`">
        <LetterTiles :text="q.pattern" :max-px="big ? 40 : 30" :min-px="big ? 14 : 11" :gap-px="big ? 4 : 2" :tile-class="gapTile" />
      </p>
    </template>

    <template v-else>
      <p v-fit-text="{ min: big ? 28 : 18 }" class="meaning">{{ q.meaning }}</p>
      <p v-if="q.kind === 'scramble'" class="tiles font-arcade" :aria-label="`Chữ cái xáo trộn: ${q.scrambled}`">
        <LetterTiles :text="q.scrambled ?? ''" :max-px="big ? 40 : 30" :min-px="big ? 14 : 11" :gap-px="big ? 4 : 2" :tile-class="plainTile" />
      </p>
      <p v-else-if="q.kind === 'type'" class="tiles font-arcade" :aria-label="`Gợi ý: ${q.pattern}`">
        <LetterTiles :text="q.pattern" :max-px="big ? 40 : 30" :min-px="big ? 14 : 11" :gap-px="big ? 4 : 2" :tile-class="gapTile" />
      </p>
    </template>
  </div>
</template>

<style scoped>
.prompt {
  /* span the panel, whatever the panel does with its own children: the text
     inside is fitted to this width (see the note at the top) */
  align-self: stretch;
  width: 100%;
  min-width: 0;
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
  line-height: 1.2;
  /* phrases wrap between words, never inside one */
  overflow-wrap: normal;
  word-break: normal;
}
.big .term {
  font-size: clamp(24px, 4vw, 48px);
}
/* a long word in the narrower pixel font, still big */
.term.long {
  font-family: var(--font-pixel);
  font-size: 44px;
  line-height: 1;
  letter-spacing: 1px;
}
.big .term.long {
  font-size: clamp(48px, 6.5vw, 88px);
}
.pair {
  width: 100%;
  font-size: var(--fs-xl);
  overflow-wrap: break-word;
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
