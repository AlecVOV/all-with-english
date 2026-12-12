<script setup lang="ts">
/** Both sides' hearts and points, the letter to start with, and the chain so far (tap a word to see it). */
import { computed, nextTick, ref, watch } from 'vue';
import { HEARTS, needLetter, type ChainState, type Side } from '../utils/wordChain';

const props = defineProps<{
  state: ChainState;
  names: Record<Side, string>;
  /** the side this device plays */
  me: Side;
  /** fill the parent's height; the chain list scrolls inside (game screen) */
  fill?: boolean;
}>();

/** a word split around its first and last letters a–z, to highlight them ("give up" → g·ive u·p) */
function ends(word: string) {
  const first = word.search(/[a-z]/);
  const lastMatch = word.match(/[a-z](?=[^a-z]*$)/);
  const last = lastMatch?.index ?? -1;
  if (first < 0 || last <= first) return { pre: word.slice(0, Math.max(0, first)), first: word.slice(Math.max(0, first)), mid: '', last: '', post: '' };
  return { pre: word.slice(0, first), first: word[first]!, mid: word.slice(first + 1, last), last: word[last]!, post: word.slice(last + 1) };
}
const emit = defineEmits<{ pick: [word: string] }>();

const need = computed(() => needLetter(props.state));
const list = ref<HTMLElement | null>(null);
watch(
  () => props.state.chain.length,
  async () => {
    await nextTick();
    // the newest word is always in view (only the list scrolls, never the page)
    const el = list.value;
    if (el) el.scrollTop = el.scrollHeight;
  },
);
</script>

<template>
  <div class="board" :class="{ fill }">
    <div class="sides">
      <div v-for="side in (['A', 'B'] as const)" :key="side" class="side px-sunken" :class="{ turn: state.turn === side && !state.winner, me: side === me }">
        <p class="who">{{ names[side] }}<template v-if="side === me"> (em)</template></p>
        <p class="hearts" :aria-label="`${state.hearts[side]} tim`">
          <svg v-for="n in HEARTS" :key="n" class="heart" :class="{ lost: n > state.hearts[side] }" viewBox="0 0 7 6" width="21" height="18" aria-hidden="true" shape-rendering="crispEdges">
            <path fill="currentColor" d="M1 0h2v1h1V0h2v1h1v2H6v1H5v1H4v1H3V5H2V4H1V3H0V1h1z" />
          </svg>
        </p>
        <p class="score font-arcade">{{ state.scores[side] }}</p>
      </div>
    </div>

    <p v-if="!state.winner" class="need" aria-live="polite">
      <template v-if="need">Từ tiếp theo bắt đầu bằng <strong class="letter font-arcade">{{ need.toUpperCase() }}</strong></template>
      <template v-else>Từ đầu tiên: chữ gì cũng được</template>
    </p>

    <ol ref="list" class="chain" aria-label="Chuỗi từ">
      <li v-for="(e, i) in state.chain" :key="i" :class="['by-' + e.by, { mine: e.by === me }]">
        <button type="button" class="word px-surface" :title="`Xem nghĩa của ${e.word}`" @click="emit('pick', e.word)">
          <span class="w font-arcade"
            >{{ ends(e.word).pre }}<span class="first">{{ ends(e.word).first }}</span>{{ ends(e.word).mid }}<span class="last">{{ ends(e.word).last }}</span
            >{{ ends(e.word).post }}</span
          >
          <span class="pts">+{{ e.points }}</span>
          <span v-if="e.lesson" class="lesson">từ bài học!</span>
        </button>
      </li>
    </ol>
  </div>
</template>

<style scoped>
.board {
  display: flex;
  flex-direction: column;
  gap: var(--sp-3);
}
.board.fill {
  min-height: 0;
  gap: var(--sp-2);
}
.board.fill .chain {
  flex: 1 1 auto;
  min-height: 0;
  max-height: none;
}
.board.fill .need {
  font-size: var(--fs-md);
}
/* small screens (keyboard open): slimmer score cards */
@media (max-height: 560px) {
  .board.fill .side {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0 var(--sp-2);
    padding: 2px var(--sp-2);
  }
  .board.fill .letter {
    min-width: 32px;
    height: 32px;
    font-size: var(--fs-arcade-md);
  }
}
.sides {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--sp-3);
}
.side {
  padding: var(--sp-2) var(--sp-3);
  background: var(--color-surface-sunken);
  border: var(--border) solid var(--color-border-dim);
}
.side.turn {
  border-color: var(--color-accent);
  box-shadow: 0 0 0 2px var(--color-focus);
}
.who {
  font-size: var(--fs-md);
  overflow-wrap: anywhere;
}
.hearts {
  display: flex;
  gap: 4px;
  color: var(--color-bar-danger);
}
.heart.lost {
  color: var(--color-border-dim);
}
.score {
  color: var(--color-highlight);
  font-size: var(--fs-arcade-md);
}
.need {
  font-size: var(--fs-lg);
  text-align: center;
}
.letter {
  display: inline-grid;
  place-items: center;
  min-width: 44px;
  height: 44px;
  margin-left: var(--sp-2);
  padding: 0 var(--sp-2);
  background: var(--color-accent);
  color: var(--color-text-on-accent);
  font-size: var(--fs-arcade-lg);
}
.chain {
  list-style: none;
  margin: 0;
  padding: var(--sp-2);
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
  max-height: 46vh;
  overflow-y: auto;
  background: var(--color-surface-sunken);
  border: 2px solid var(--color-border-dim);
}
.chain li {
  display: flex;
}
.chain li.by-B {
  justify-content: flex-end;
}
.word {
  max-width: 100%;
  display: inline-flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--sp-2);
  min-height: 44px;
  padding: var(--sp-1) var(--sp-3);
  background: var(--color-surface);
  color: var(--color-text);
  border: 2px solid var(--color-outline);
  font: inherit;
  cursor: pointer;
}
.mine .word {
  border-color: var(--color-accent);
}
.w {
  font-size: var(--fs-arcade-sm);
  letter-spacing: 1px;
}
.first,
.last {
  color: var(--color-highlight);
}
.pts {
  color: var(--color-text-muted);
  font-size: var(--fs-sm);
}
.lesson {
  padding: 0 var(--sp-1);
  background: var(--color-fill-success);
  color: var(--color-text-on-accent);
  font-size: var(--fs-sm);
}
</style>
