<script setup lang="ts">
/** Streak, lifetime stats and badges: all kept in this browser. */
import { computed } from 'vue';
import { BADGES, liveStreak, loadStats, loadStreak, loadUnlocked } from '../utils/achievements';
import { browserStore } from '../utils/localStore';

const store = browserStore();
const streak = loadStreak(store);
const stats = loadStats(store);
const unlocked = new Set(loadUnlocked(store));
const current = liveStreak(streak);
const got = computed(() => BADGES.filter((b) => unlocked.has(b.id)).length);

const STAT_ROWS = [
  { k: 'WORDS', vi: 'từ gõ đúng', v: stats.wordsCleared },
  { k: 'CLEARS', vi: 'bài đã xong', v: stats.roundsCleared },
  { k: 'BOSSES', vi: 'boss đã hạ', v: stats.bossesDefeated },
  { k: 'COMBO', vi: 'chuỗi dài nhất', v: stats.bestCombo },
  { k: 'CARDS', vi: 'thẻ đã ôn', v: stats.cardsReviewed },
  { k: 'DAYS', vi: 'ngày đã học', v: stats.daysPlayed },
];
</script>

<template>
  <main class="page">
    <NuxtLink to="/" class="back-link">◄ Danh sách bài học</NuxtLink>
    <h1 class="page-title">Huy hiệu</h1>

    <PixelPanel class="streak" tone="accent">
      <StreakIcon :size="56" :locked="current === 0" />
      <div>
        <p class="streak-num font-arcade">{{ current }} <span class="unit">DAY</span></p>
        <p v-if="current > 0">Chuỗi {{ current }} ngày học liên tiếp. Học hôm nay để giữ lửa!</p>
        <p v-else>Chưa có chuỗi. Chơi xong một bài hôm nay để bắt đầu.</p>
        <p class="muted">Kỷ lục: {{ streak.best }} ngày</p>
      </div>
    </PixelPanel>

    <dl class="stats">
      <div v-for="r in STAT_ROWS" :key="r.k" class="stat px-sunken">
        <dt><span class="font-arcade k" aria-hidden="true">{{ r.k }}</span><span class="vi">{{ r.vi }}</span></dt>
        <dd class="font-arcade">{{ r.v }}</dd>
      </div>
    </dl>

    <h2 class="section-title font-arcade">BADGES {{ got }}/{{ BADGES.length }}</h2>
    <ul class="badges">
      <li v-for="b in BADGES" :key="b.id" class="badge" :class="unlocked.has(b.id) ? 'px-surface' : ['locked', 'px-sunken']">
        <PixelMedal :tone="b.tone" :locked="!unlocked.has(b.id)" :size="48" />
        <span class="name">{{ b.name }}</span>
        <span class="desc">{{ b.desc }}</span>
        <span class="sr-only">{{ unlocked.has(b.id) ? 'đã có' : 'chưa có' }}</span>
      </li>
    </ul>
    <p class="muted note">Huy hiệu và chuỗi ngày lưu trên máy này, đổi máy hay xoá dữ liệu trình duyệt sẽ mất.</p>
  </main>
</template>

<style scoped>
.streak {
  display: flex;
  align-items: center;
  gap: var(--sp-5);
  margin-bottom: var(--sp-6);
}
.streak-num {
  color: var(--color-warm);
  font-size: var(--fs-arcade-xl);
  text-shadow: 3px 3px 0 var(--color-shadow);
}
.unit {
  font-size: var(--fs-arcade-sm);
  color: var(--color-text-muted);
}
.muted {
  color: var(--color-text-muted);
  font-size: var(--fs-sm);
}
.stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--sp-3);
  margin: 0 0 var(--sp-6);
}
@media (max-width: 560px) {
  .stats {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
.stat {
  display: flex;
  flex-direction: column-reverse;
  gap: var(--sp-1);
  padding: var(--sp-3);
  background: var(--color-surface-sunken);
  border: 2px solid var(--color-border-dim);
}
.stat dt {
  display: flex;
  flex-direction: column;
}
.k {
  color: var(--color-text-muted);
  font-size: var(--fs-arcade-xs);
}
.vi {
  font-size: var(--fs-sm);
  color: var(--color-text-muted);
}
.stat dd {
  margin: 0;
  color: var(--color-highlight);
  font-size: var(--fs-arcade-lg);
}
.section-title {
  margin: var(--sp-4) 0;
  color: var(--color-highlight);
  font-size: var(--fs-arcade-md);
}
.badges {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: var(--sp-3);
}
.badge {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--sp-1);
  padding: var(--sp-4) var(--sp-2);
  background: var(--color-surface);
  border: var(--border) solid var(--color-accent);
  box-shadow: var(--shadow);
  text-align: center;
}
.badge.locked {
  background: var(--color-surface-sunken);
  border-color: var(--color-border-dim);
  box-shadow: none;
}
.name {
  font-size: var(--fs-md);
}
.locked .name {
  color: var(--color-text-muted);
}
.desc {
  font-size: var(--fs-sm);
  color: var(--color-text-muted);
}
.note {
  margin-top: var(--sp-6);
}
</style>
