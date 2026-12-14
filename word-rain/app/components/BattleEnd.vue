<script setup lang="ts">
/** End of a battle, on the projector and on phones: the winner, the podium and the boss's fate. */
import { ROOM_NOT_KEPT } from '../utils/rooms';
import { computed, onMounted } from 'vue';
import type { BossKind } from '../composables/useBoss';
import type { PlayerLike } from '../utils/battle';

const props = defineProps<{
  ranked: PlayerLike[];
  bossKind: BossKind;
  bossDown: boolean;
  hpLeft: number;
  hpMax: number;
  /** this phone's player, to mark "em" on the podium */
  meId?: string | null;
  big?: boolean;
}>();

const sound = useSound();
const themeFx = useThemeFx();
const winner = computed(() => props.ranked[0] ?? null);
const podium = computed(() => props.ranked.slice(0, 3));

onMounted(() => {
  if (props.bossDown) sound.bossWin();
  else sound.bossLose();
  themeFx.celebrate('clear');
});
</script>

<template>
  <div class="end" :class="{ big }" role="status">
    <BattleBoss :kind="bossKind" :hp-left="hpLeft" :hp-max="hpMax" :outcome="bossDown ? 'defeated' : 'escaped'" :size="big ? 'lg' : 'sm'" />
    <p class="fate font-arcade" :class="{ win: bossDown }">{{ bossDown ? 'BOSS DEFEATED!' : 'BOSS ESCAPED!' }}</p>
    <p class="fate-vi">{{ bossDown ? 'Cả lớp đã hạ boss!' : `Còn ${hpLeft} máu nữa là hạ được boss. Lần sau cố lên!` }}</p>

    <template v-if="winner">
      <p class="winner-k font-arcade">WINNER</p>
      <p class="winner">{{ winner.name }}<template v-if="winner.id === meId"> (em)</template></p>
      <p class="winner-score font-arcade">{{ winner.score }}</p>

      <ol class="podium" aria-label="Bục vinh quang">
        <li v-for="(p, i) in podium" :key="p.id" class="step px-surface" :class="[`p${i + 1}`, { me: p.id === meId }]">
          <span class="medal font-arcade">{{ i + 1 }}</span>
          <span class="pname">{{ p.name }}</span>
          <span class="pscore font-arcade">{{ p.score }}</span>
        </li>
      </ol>
    </template>
    <p class="not-kept">{{ ROOM_NOT_KEPT }}</p>
  </div>
</template>

<style scoped>
.not-kept {
  margin-top: var(--sp-3);
  color: var(--color-text-muted);
  text-align: center;
}
.end {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--sp-3);
  text-align: center;
}
.fate {
  color: var(--color-warm);
  font-size: var(--fs-arcade-md);
  text-shadow: 3px 3px 0 var(--color-shadow);
}
.big .fate {
  font-size: var(--fs-arcade-lg);
}
.fate.win {
  color: var(--color-success);
}
.fate-vi {
  color: var(--color-text-muted);
}
.winner-k {
  margin-top: var(--sp-2);
  color: var(--color-highlight);
  font-size: var(--fs-arcade-sm);
}
.winner {
  font-size: clamp(36px, 8vw, 72px);
  line-height: 1;
  text-shadow: 4px 4px 0 var(--color-shadow);
  overflow-wrap: anywhere;
}
.winner-score {
  color: var(--color-highlight);
  font-size: var(--fs-arcade-md);
}
/* podium: 2 · 1 · 3, the winner's step tallest */
.podium {
  list-style: none;
  margin: var(--sp-2) 0 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  align-items: end;
  gap: var(--sp-2);
  width: min(100%, 520px);
}
.step {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--sp-1);
  padding: var(--sp-2);
  background: var(--color-surface);
  border: var(--border) solid var(--color-outline);
  box-shadow: var(--shadow);
}
.p1 {
  order: 2;
  min-height: 140px;
  border-color: var(--color-accent);
}
.p2 {
  order: 1;
  min-height: 110px;
}
.p3 {
  order: 3;
  min-height: 90px;
}
.step.me {
  box-shadow: 0 0 0 3px var(--color-focus), var(--shadow);
}
.medal {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  background: var(--color-fill-info);
  color: var(--color-text-on-accent);
  font-size: var(--fs-arcade-sm);
}
.p1 .medal {
  background: var(--color-accent);
}
.p3 .medal {
  background: var(--color-fill-success);
}
.pname {
  overflow-wrap: anywhere;
  font-size: var(--fs-md);
}
.pscore {
  color: var(--color-highlight);
  font-size: var(--fs-arcade-xs);
}
.big .pscore {
  font-size: var(--fs-arcade-sm);
}
</style>
