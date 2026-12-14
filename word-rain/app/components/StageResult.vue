<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount } from 'vue';
import type { GameResult } from './WordRainGame.vue';
import type { HighScoreResult } from '../utils/highScore';
import { LIVES, SPEED_LABELS } from '../composables/useGameState';
import { APP_OUTDATED_TEXT, CLOCK_SKEW_TEXT } from '../utils/apiGuard';

const props = defineProps<{
  result: GameResult;
  wordSetId: string;
  record?: HighScoreResult | null;
  /** saving the round for the teacher's progress page */
  /** 'skipped' (no class code) shows nothing */
  saveStatus?: 'saving' | 'saved' | 'failed' | 'skipped' | 'clock' | 'outdated' | null;
  /** class the round was saved for; null when no class code was given */
  savedClass?: string | null;
}>();

const emit = defineEmits<{
  replay: [];
}>();

const sound = useSound();
const themeFx = useThemeFx();
const shownScore = ref(0);
const replayRef = ref<{ focus: () => void } | null>(null);
let rafId: number | null = null;

const pad = (n: number, width: number) => String(n).padStart(width, '0');
const time = (s: number) => `${pad(Math.floor(s / 60), 2)}:${pad(s % 60, 2)}`;

// Count the score up like an arcade tally; jump straight to it if the player
// prefers reduced motion.
function countUp() {
  const target = props.result.points;
  if (target === 0 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    shownScore.value = target;
    return;
  }
  const duration = Math.min(1500, 300 + target * 40);
  const start = performance.now();
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / duration);
    const next = Math.round(target * t);
    if (next !== shownScore.value) {
      shownScore.value = next;
      sound.key();
    }
    if (t < 1) rafId = requestAnimationFrame(step);
  };
  rafId = requestAnimationFrame(step);
}

onMounted(() => {
  if (props.result.completed) {
    sound.clear();
    themeFx.celebrate('clear');
  }
  else sound.miss();
  countUp();
  replayRef.value?.focus();
});

onBeforeUnmount(() => {
  if (rafId !== null) cancelAnimationFrame(rafId);
});
</script>

<template>
  <PixelPanel tone="accent" class="result px-sunken" aria-labelledby="result-title">
    <h2 id="result-title" class="headline font-arcade" :class="{ over: !result.completed }">
      {{ result.completed ? 'STAGE CLEAR!' : 'GAME OVER' }}
    </h2>
    <p v-if="result.completed" class="sub">
      Xuất sắc! Bạn đã {{ result.style === 'reverse' ? 'chọn đúng nghĩa' : result.style === 'listen' ? 'nghe và chép đúng' : result.style === 'copy' ? 'gõ theo đúng' : 'gõ đúng' }} hết các từ.
    </p>
    <p v-else-if="result.outOfLives" class="sub ended-early">Hết mạng! Còn {{ result.left }} từ chưa hạ được.</p>
    <p v-else class="sub ended-early">Kết thúc sớm, còn {{ result.left }} từ chưa hạ được.</p>
    <p v-if="result.boss" class="boss-line" :class="{ won: result.boss.won }">
      <template v-if="result.boss.won">Đã hạ BOSS: +{{ result.boss.bonus }} điểm thưởng!</template>
      <template v-else>Boss trốn thoát (hạ được {{ result.boss.defeated }}/{{ result.boss.words }} từ), lần sau cố lên!</template>
    </p>

    <p v-if="record?.isNew" class="new-record font-arcade" role="status">
      <span class="blink">NEW HIGH SCORE!</span>
      <span class="sr-only">Kỷ lục mới</span>
    </p>

    <dl class="tally">
      <div class="row">
        <dt class="font-arcade">SCORE</dt>
        <dd class="font-arcade score" aria-live="off">
          <span class="sr-only">{{ result.points }} điểm, {{ result.cleared }} từ đúng</span>
          <span aria-hidden="true">{{ pad(shownScore, 4) }}</span>
        </dd>
      </div>
      <div v-if="result.boss" class="row">
        <dt class="font-arcade">BOSS</dt>
        <dd class="font-arcade" :class="result.boss.won ? 'boss-won' : 'miss'">
          <span class="sr-only">boss: {{ result.boss.won ? 'đã hạ' : 'trốn thoát' }}</span>
          <span aria-hidden="true">{{ result.boss.won ? `+${result.boss.bonus}` : `${result.boss.defeated}/${result.boss.words}` }}</span>
        </dd>
      </div>
      <div class="row">
        <dt class="font-arcade">BEST COMBO</dt>
        <dd class="font-arcade">
          <span class="sr-only">chuỗi đúng liên tiếp dài nhất: {{ result.maxCombo }}</span>
          <span aria-hidden="true">{{ pad(result.maxCombo, 2) }}</span>
        </dd>
      </div>
      <div class="row">
        <dt class="font-arcade">MISS</dt>
        <dd class="font-arcade miss">
          <span class="sr-only">{{ result.misses }} lần trượt</span>
          <span aria-hidden="true">{{ pad(result.misses, 2) }}</span>
        </dd>
      </div>
      <div class="row">
        <dt class="font-arcade">WRONG</dt>
        <dd class="font-arcade miss">
          <span class="sr-only">{{ result.wrong ?? 0 }} lần {{ result.style === 'reverse' ? 'chọn' : 'gõ' }} sai</span>
          <span aria-hidden="true">{{ pad(result.wrong ?? 0, 2) }}</span>
        </dd>
      </div>
      <div class="row">
        <dt class="font-arcade">TIME</dt>
        <dd class="font-arcade">
          <span class="sr-only">{{ result.seconds }} giây</span>
          <span aria-hidden="true">{{ time(result.seconds) }}</span>
        </dd>
      </div>
      <div v-if="record?.best" class="row">
        <dt class="font-arcade">HI-SCORE</dt>
        <dd class="font-arcade best">
          <span class="sr-only">kỷ lục: {{ record.best }} điểm</span>
          <span aria-hidden="true">{{ pad(record.best, 4) }}</span>
        </dd>
      </div>
    </dl>
    <p v-if="record?.best" class="record-note">
      Kỷ lục ở tốc độ {{ SPEED_LABELS[result.speed] }}<template v-if="result.style === 'reverse'">, chọn nghĩa</template
      ><template v-else-if="result.style === 'listen'">, nghe chép</template
      ><template v-else-if="result.style === 'copy'">, gõ theo</template
      ><template v-if="result.rule === 'lives'">, {{ LIVES }} mạng</template>,
      chỉ lưu trên máy này.
    </p>

    <PixelButton
      v-if="result.missedIds.length"
      variant="info"
      :to="`/review/${wordSetId}?only=${result.missedIds.join(',')}`"
    >
      Ôn {{ result.missedIds.length }} từ vừa trượt
    </PixelButton>

    <p v-if="saveStatus && saveStatus !== 'skipped'" class="save-line" :class="saveStatus" role="status">
      <template v-if="saveStatus === 'saving'">Đang lưu kết quả…</template>
      <template v-else-if="saveStatus === 'saved' && savedClass">Đã lưu kết quả vào lớp {{ savedClass }}.</template>
      <template v-else-if="saveStatus === 'saved'">Đã lưu kết quả. Nhập mã lớp ở màn PRESS START để giáo viên thấy.</template>
      <template v-else-if="saveStatus === 'clock'">Chưa lưu được kết quả: {{ CLOCK_SKEW_TEXT }}</template>
      <template v-else-if="saveStatus === 'outdated'">Chưa lưu được kết quả: {{ APP_OUTDATED_TEXT }}</template>
      <template v-else>Chưa lưu được kết quả (mạng?). Không sao, cứ chơi tiếp.</template>
    </p>

    <div class="actions">
      <PixelButton ref="replayRef" variant="primary" size="lg" @click="emit('replay')">▶ Chơi lại</PixelButton>
      <PixelButton :to="`/games/${wordSetId}`" size="lg">Trò khác</PixelButton>
      <PixelButton to="/" size="lg">Về danh sách</PixelButton>
    </div>
  </PixelPanel>
</template>

<style scoped>
.result {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--sp-5);
  padding: var(--sp-10) var(--sp-4);
  text-align: center;
  background-color: var(--color-surface-sunken);
  background-image: var(--pattern-stars);
}
.headline {
  font-size: var(--fs-arcade-xl);
  line-height: 1.3;
  color: var(--color-success);
  text-shadow: 4px 4px 0 var(--color-shadow);
}
.headline.over {
  color: var(--color-danger);
}
.sub {
  font-size: var(--fs-md);
}
.ended-early {
  color: var(--color-warm);
}
.boss-line {
  font-size: var(--fs-md);
  color: var(--color-warm);
}
.boss-line.won,
dd.boss-won {
  color: var(--color-success);
}
.tally {
  display: flex;
  flex-direction: column;
  gap: var(--sp-3);
  width: min(100%, 320px);
  margin: 0;
}
.row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--sp-4);
  padding-bottom: var(--sp-2);
  border-bottom: 2px dashed var(--color-border-dim);
}
dt {
  color: var(--color-text-muted);
  font-size: var(--fs-arcade-sm);
}
dd {
  margin: 0;
  color: var(--color-highlight);
  font-size: var(--fs-arcade-md);
}
dd.score {
  font-size: var(--fs-arcade-lg);
}
dd.miss {
  color: var(--color-danger);
}
dd.best {
  color: var(--color-info);
}
.new-record {
  font-size: var(--fs-arcade-md);
  line-height: 1.4;
  color: var(--color-highlight);
  text-shadow: 2px 2px 0 var(--color-shadow);
}
.save-line {
  font-size: var(--fs-sm);
  color: var(--color-text-muted);
}
.save-line.saved {
  color: var(--color-success);
}
.save-line.failed,
.save-line.clock,
.save-line.outdated {
  color: var(--color-warm);
}
.record-note {
  margin-top: calc(-1 * var(--sp-2));
  font-size: var(--fs-sm);
  color: var(--color-text-muted);
}
.actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: var(--sp-4);
}
</style>
