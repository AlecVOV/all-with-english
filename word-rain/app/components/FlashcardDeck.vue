<script setup lang="ts">
import { posShort } from '../utils/wordLine';
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue';

interface Card {
  id: string;
  term: string;
  meaning: string;
  pos?: string | null;
}

const props = defineProps<{
  cards: Card[];
  /**
   * "Ôn hôm nay": the student grades each card after flipping it
   * (Nhớ rồi / Chưa nhớ) and the page decides what comes next; no
   * previous/next/shuffle.
   */
  grading?: boolean;
}>();

const emit = defineEmits<{
  grade: [card: Card, remembered: boolean];
}>();

const sound = useSound();

const order = ref<number[]>(props.cards.map((_, i) => i));
const index = ref(0);
const flipped = ref(false);

const current = computed(() => props.cards[order.value[index.value]!]);
const total = computed(() => props.cards.length);

// grading: the page hands over a new queue after every answer
watch(
  () => props.cards,
  (cards) => {
    order.value = cards.map((_, i) => i);
    index.value = 0;
    flipped.value = false;
  },
);

function gradeCard(remembered: boolean) {
  const c = current.value;
  if (!c || !flipped.value) return;
  if (remembered) sound.hit();
  else sound.wrong();
  emit('grade', c, remembered);
}

function next() {
  flipped.value = false;
  index.value = (index.value + 1) % total.value;
}

function prev() {
  flipped.value = false;
  index.value = (index.value - 1 + total.value) % total.value;
}

function flip() {
  flipped.value = !flipped.value;
  sound.blip();
}

function shuffle() {
  const arr = order.value.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j]!, arr[i]!];
  }
  order.value = arr;
  index.value = 0;
  flipped.value = false;
}

// ←/→ change card from anywhere on the page, unless the student is typing.
function handleKeydown(e: KeyboardEvent) {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  const target = e.target as HTMLElement | null;
  if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
  if (props.grading) {
    // ← chưa nhớ, → nhớ rồi (once the card shows its meaning)
    if (!flipped.value || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
    e.preventDefault();
    gradeCard(e.key === 'ArrowRight');
    return;
  }
  if (e.key === 'ArrowRight') {
    e.preventDefault();
    next();
  } else if (e.key === 'ArrowLeft') {
    e.preventDefault();
    prev();
  }
}

onMounted(() => window.addEventListener('keydown', handleKeydown));
onBeforeUnmount(() => window.removeEventListener('keydown', handleKeydown));
</script>

<template>
  <div class="deck">
    <p v-if="grading" class="progress font-arcade" aria-live="polite">
      <span class="sr-only">Còn</span> {{ String(total).padStart(2, '0') }} <span class="left-k">LEFT</span>
    </p>
    <p v-else class="progress font-arcade" aria-live="polite">
      <span class="sr-only">Thẻ</span> {{ String(index + 1).padStart(2, '0') }} / {{ String(total).padStart(2, '0') }}
    </p>

    <div
      class="card"
      :class="{ flipped }"
      role="button"
      tabindex="0"
      :aria-pressed="flipped"
      :aria-label="flipped ? `Nghĩa: ${current?.meaning}. Bấm để xem từ` : `Từ: ${current?.term}. Bấm để xem nghĩa`"
      @click="flip"
      @keydown.enter.prevent="flip"
      @keydown.space.prevent="flip"
    >
      <div class="card-inner">
        <div class="card-face front" :aria-hidden="flipped">
          <span class="corner font-arcade" aria-hidden="true">EN</span>
          <span v-fit-text="{ min: 20 }" class="card-text">{{ current?.term }}</span>
          <span v-if="current?.pos" class="pos-tag card-pos">{{ posShort(current.pos) }}</span>
          <span class="corner bottom font-arcade" aria-hidden="true">EN</span>
        </div>
        <div class="card-face back" :aria-hidden="!flipped">
          <span class="corner font-arcade" aria-hidden="true">VI</span>
          <span v-fit-text="{ min: 20 }" class="card-text">{{ current?.meaning }}</span>
          <span class="corner bottom font-arcade" aria-hidden="true">VI</span>
        </div>
      </div>
    </div>
    <WordInfo v-if="current" :term="current.term" :pos="current.pos" />

    <template v-if="grading">
      <div v-if="flipped" class="controls grade" role="group" aria-label="Tự chấm">
        <PixelButton variant="danger" size="lg" @click="gradeCard(false)">✗ Chưa nhớ</PixelButton>
        <PixelButton variant="success" size="lg" @click="gradeCard(true)">✓ Nhớ rồi</PixelButton>
      </div>
      <p class="hint">
        <template v-if="flipped">Tự chấm: nhớ rồi thì thẻ quay lại sau vài ngày, chưa nhớ thì gặp lại ngay<span class="keys"> · ← chưa nhớ, → nhớ rồi</span></template>
        <template v-else>Nghĩ xem nghĩa là gì, rồi chạm thẻ để lật và tự chấm<span class="keys"> · Space/Enter để lật</span></template>
      </p>
    </template>
    <p v-else class="hint">Chạm thẻ để lật<span class="keys"> · Space/Enter để lật, ← → để chuyển thẻ</span></p>

    <div v-if="!grading" class="controls">
      <PixelButton @click="prev">◄ Trước</PixelButton>
      <PixelButton variant="info" @click="shuffle">Xáo trộn</PixelButton>
      <PixelButton @click="next">Sau ►</PixelButton>
    </div>
  </div>
</template>

<style scoped>
.deck {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--sp-5);
}
.progress {
  font-size: var(--fs-arcade-md);
  color: var(--color-highlight);
}
.left-k {
  color: var(--color-text-muted);
  font-size: var(--fs-arcade-sm);
}
.card {
  width: 100%;
  max-width: 440px;
  height: 280px;
  perspective: 1000px;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.card:focus-visible {
  outline: var(--border) solid var(--color-focus);
  outline-offset: 8px;
}
.card-inner {
  position: relative;
  width: 100%;
  height: 100%;
  transform-style: preserve-3d;
}
@media (prefers-reduced-motion: no-preference) {
  .card-inner {
    transition: transform 0.4s steps(6);
  }
}
.card.flipped .card-inner {
  transform: rotateY(180deg);
}
.card-face {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--sp-10) var(--sp-6);
  text-align: center;
  backface-visibility: hidden;
  border: var(--border) solid var(--color-shadow);
  box-shadow:
    inset 0 0 0 var(--border) var(--color-outline),
    inset 0 0 0 calc(var(--border) * 2) var(--color-shadow),
    var(--shadow-lg);
}
.card-face.front {
  background: var(--color-accent);
  color: var(--color-text-on-light);
}
.card-face.back {
  background: var(--color-fill-info);
  color: var(--color-text-on-light);
  transform: rotateY(180deg);
}
.card-text {
  display: block;
  width: 100%;
  font-size: var(--fs-xl);
  line-height: 1.1;
}
.corner {
  position: absolute;
  top: var(--sp-4);
  left: var(--sp-4);
  font-size: var(--fs-arcade-sm);
}
.corner.bottom {
  top: auto;
  left: auto;
  bottom: var(--sp-4);
  right: var(--sp-4);
}
.hint {
  font-size: var(--fs-sm);
  color: var(--color-text-muted);
  text-align: center;
}
.controls {
  display: flex;
  justify-content: center;
  gap: var(--sp-3);
}
@media (max-width: 480px) {
  .controls {
    gap: var(--sp-2);
  }
  .controls :deep(.px-btn) {
    padding-inline: var(--sp-3);
  }
}
/* keyboard shortcuts mean nothing on a touch-only phone */
@media (hover: none) and (pointer: coarse) {
  .keys {
    display: none;
  }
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
.card-pos {
  margin: var(--sp-2) 0 0;
  font-size: var(--fs-md);
}
</style>
