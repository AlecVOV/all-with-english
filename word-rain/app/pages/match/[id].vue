<script setup lang="ts">
import { posShort } from '../../utils/wordLine';
/** Ghép cặp: memory game, an English word and its meaning make a pair. */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { createMatchGame, dealMatch, type MatchCard } from '../../utils/miniGames';

const route = useRoute();
const wordSetId = computed(() => String(route.params.id));
const { title, words, loading, error, load } = useLessonWords(() => wordSetId.value);
const sound = useSound();
const music = useMusic();
const speech = useSpeech();
const achievements = useAchievements();
const themeFx = useThemeFx();

const MISS_SHOW_MS = 900;
const BEST_KEY = () => `wordrain:match:${wordSetId.value}`;

const cards = ref<MatchCard[]>([]);
let game = createMatchGame([]);
/** bumps on every change, so the template re-reads the game */
const tick = ref(0);
const status = ref('');
const startedAt = ref<number | null>(null);
const seconds = ref(0);
const best = ref<number | null>(null);
const newBest = ref(false);
let clock: ReturnType<typeof setInterval> | null = null;
let missTimer: ReturnType<typeof setTimeout> | null = null;

const done = computed(() => (tick.value, game.done));
const moves = computed(() => (tick.value, game.moves));
const isUp = (i: number) => (tick.value, game.open.includes(i) || game.isMatched(i));
const isMatched = (i: number) => (tick.value, game.isMatched(i));
const pairs = computed(() => cards.value.length / 2);
const time = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

function readBest(): number | null {
  try {
    const n = Number(localStorage.getItem(BEST_KEY()));
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

function deal() {
  if (missTimer) clearTimeout(missTimer);
  if (clock) clearInterval(clock);
  cards.value = dealMatch(words.value);
  game = createMatchGame(cards.value);
  startedAt.value = null;
  seconds.value = 0;
  newBest.value = false;
  best.value = readBest();
  status.value = '';
  tick.value++;
}

function flip(i: number) {
  if (!startedAt.value) {
    startedAt.value = Date.now();
    clock = setInterval(() => (seconds.value = Math.round((Date.now() - startedAt.value!) / 1000)), 500);
  }
  const card = cards.value[i]!;
  const r = game.flip(i);
  tick.value++;
  if (!r) return;
  if (r === 'open') {
    sound.blip();
    status.value = `Đã lật: ${card.text}`;
  } else if (r === 'match') {
    sound.hit();
    themeFx.celebrateAt('correct', document.querySelectorAll('.grid .card')[i]);
    const term = cards.value.find((c) => c.pairId === card.pairId && c.side === 'term')!.text;
    speech.speak(term);
    status.value = `Đúng cặp: ${term}`;
    if (game.done) finish();
  } else {
    sound.wrong();
    status.value = `${card.text}: không khớp`;
    missTimer = setTimeout(() => {
      game.closeMissed();
      tick.value++;
    }, MISS_SHOW_MS);
  }
}

function finish() {
  if (clock) clearInterval(clock);
  seconds.value = Math.round((Date.now() - (startedAt.value ?? Date.now())) / 1000);
  const prev = readBest();
  if (prev === null || game.moves < prev) {
    newBest.value = prev !== null;
    try {
      localStorage.setItem(BEST_KEY(), String(game.moves));
    } catch {
      // ignore
    }
  }
  best.value = readBest();
  achievements.record({ kind: 'match' });
  themeFx.celebrate('clear');
  setTimeout(() => sound.clear(), 300);
}

onMounted(async () => {
  music.setScene('game');
  await load();
  deal();
});
onBeforeUnmount(() => {
  if (clock) clearInterval(clock);
  if (missTimer) clearTimeout(missTimer);
  music.setScene('menu');
});
</script>

<template>
  <main class="page">
    <NuxtLink :to="`/games/${wordSetId}`" class="back-link">◄ Chọn trò khác</NuxtLink>
    <p v-if="loading" class="status" role="status">Đang tải<span class="blink">_</span></p>
    <p v-else-if="error" class="alert" role="alert">{{ error }}</p>
    <template v-else>
      <h1 class="page-title">Ghép cặp · {{ title }}</h1>

      <PixelPanel v-if="pairs < 2" tone="sunken">
        <p>Bài này cần ít nhất 2 từ (khác nghĩa nhau) để chơi ghép cặp.</p>
      </PixelPanel>

      <template v-else>
        <div class="hud font-arcade px-sunken">
          <p><span class="k">PAIRS</span> {{ cards.filter((_, i) => isMatched(i)).length / 2 }}/{{ pairs }}</p>
          <p><span class="k">MOVES</span> {{ moves }}</p>
          <p><span class="k">TIME</span> {{ time(seconds) }}</p>
        </div>

        <ul class="grid" :class="{ big: pairs > 6 }">
          <li v-for="(c, i) in cards" :key="c.key">
            <button
              type="button"
              class="card"
              :class="{ up: isUp(i), matched: isMatched(i), meaning: c.side === 'meaning' }"
              :disabled="isMatched(i)"
              :aria-label="isUp(i) ? c.text : `Thẻ úp số ${i + 1}`"
              @click="flip(i)"
            >
              <span v-if="isUp(i)" v-fit-text="{ min: 14 }" class="text" :class="{ term: c.side === 'term' }">{{ c.text }}</span>
              <span v-if="isUp(i) && c.pos" class="pos-tag">{{ posShort(c.pos) }}</span>
              <span v-else class="back font-arcade" aria-hidden="true">?</span>
            </button>
          </li>
        </ul>
        <p class="sr-only" aria-live="polite">{{ status }}</p>

        <PixelPanel v-if="done" tone="accent" class="done" role="status">
          <p class="headline font-arcade">ALL MATCHED!</p>
          <p>
            Ghép xong {{ pairs }} cặp trong <strong>{{ moves }}</strong> lượt, {{ time(seconds) }}.
            <template v-if="newBest"> Kỷ lục mới!</template>
            <template v-else-if="best"> Kỷ lục: {{ best }} lượt.</template>
          </p>
          <div class="actions">
            <PixelButton variant="primary" size="lg" @click="deal">▶ Chơi lại</PixelButton>
            <PixelButton :to="`/games/${wordSetId}`">Trò khác</PixelButton>
          </div>
        </PixelPanel>
      </template>
    </template>
  </main>
</template>

<style scoped>
.hud {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: var(--sp-3);
  margin-bottom: var(--sp-4);
  padding: var(--sp-3);
  background: var(--color-surface-sunken);
  border: var(--border) solid var(--color-border-dim);
  color: var(--color-highlight);
  font-size: var(--fs-arcade-sm);
}
.k {
  color: var(--color-text-muted);
}
.grid {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--sp-3);
}
@media (max-width: 560px) {
  .grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--sp-2);
  }
}
.card {
  display: grid;
  place-items: center;
  width: 100%;
  min-height: 96px;
  padding: var(--sp-2);
  background: var(--color-fill-neutral);
  background-image: var(--pattern-stars);
  color: var(--color-text-on-neutral);
  border: var(--border) solid var(--color-border);
  box-shadow: var(--shadow);
  font: inherit;
  cursor: pointer;
}
.card:hover:not(:disabled) {
  filter: brightness(1.12);
}
.card.up {
  background: var(--color-accent);
  color: var(--color-text-on-accent);
}
.card.up.meaning {
  background: var(--color-fill-info);
}
.card.matched {
  background: var(--color-fill-success);
  color: var(--color-text-on-accent);
  border-color: var(--color-outline);
  cursor: default;
}
.back {
  color: var(--color-text-on-neutral);
  font-size: var(--fs-arcade-lg);
  text-shadow: 3px 3px 0 var(--color-shadow);
}
.text {
  display: block;
  width: 100%;
  font-size: var(--fs-md);
  line-height: 1.1;
}
.text.term {
  font-weight: 700;
}
@keyframes flip-in {
  from {
    transform: scaleX(0.1);
  }
}
@keyframes match-pop {
  50% {
    transform: scale(1.06);
  }
}
@media (prefers-reduced-motion: no-preference) {
  .card.up {
    animation: flip-in 0.18s steps(3);
  }
  .card.matched {
    animation: match-pop 0.3s steps(3);
  }
}
.done {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--sp-4);
  margin-top: var(--sp-6);
  text-align: center;
}
.headline {
  color: var(--color-success);
  font-size: var(--fs-arcade-lg);
  text-shadow: 3px 3px 0 var(--color-shadow);
}
.actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: var(--sp-3);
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
