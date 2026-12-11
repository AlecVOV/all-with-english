<script setup lang="ts">
/** The class's shared boss with its health bar (projector and phones). */
import { BOSS_NAMES, type BossKind } from '../composables/useBoss';

defineProps<{
  kind: BossKind;
  hpLeft: number;
  hpMax: number;
  /** flash + shake: a hit just landed */
  hurt?: boolean;
  /** end of battle: explode (defeated) or fly away (escaped) */
  outcome?: 'defeated' | 'escaped' | null;
  size?: 'sm' | 'lg';
}>();
</script>

<template>
  <div class="boss" :class="[size ?? 'lg']">
    <p class="name font-arcade">{{ BOSS_NAMES[kind] }}</p>
    <div class="sprite" :class="{ hurt, dead: outcome === 'defeated', gone: outcome === 'escaped' }">
      <BossSprite :kind="kind" />
      <span v-if="outcome === 'defeated'" class="boom" aria-hidden="true" />
    </div>
    <div class="hp" role="meter" :aria-valuenow="hpLeft" aria-valuemin="0" :aria-valuemax="hpMax" :aria-label="`Máu boss ${hpLeft}/${hpMax}`">
      <span class="hp-fill" :style="{ width: `${(hpLeft / Math.max(1, hpMax)) * 100}%` }" />
    </div>
    <p class="hp-num font-arcade">HP {{ hpLeft }}/{{ hpMax }}</p>
  </div>
</template>

<style scoped>
.boss {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--sp-2);
  width: 100%;
}
.name {
  color: var(--color-danger);
  font-size: var(--fs-arcade-sm);
}
.sprite {
  position: relative;
  width: 200px;
  height: 150px;
}
.sm .sprite {
  width: 112px;
  height: 84px;
}
.sprite.hurt :deep(svg) {
  filter: brightness(2.6);
}
.hp {
  width: min(100%, 260px);
  height: 18px;
  padding: 2px;
  background: var(--color-shadow);
  border: 2px solid var(--color-outline);
}
.hp-fill {
  display: block;
  height: 100%;
  background: var(--color-bar-danger);
  transition: width 0.3s steps(4);
}
.hp-num {
  color: var(--color-text-muted);
  font-size: var(--fs-arcade-sm);
}
.boom {
  position: absolute;
  inset: 20% 30%;
  background:
    radial-gradient(circle, var(--t-d3) 0 20%, transparent 21%),
    radial-gradient(circle, var(--t-d1) 0 45%, transparent 46%);
  opacity: 0;
}
@keyframes boss-bob {
  50% {
    transform: translateY(-6px);
  }
}
@keyframes shake {
  25% {
    transform: translateX(-6px);
  }
  75% {
    transform: translateX(6px);
  }
}
@keyframes die {
  to {
    transform: translateY(30px) scale(0.2);
    opacity: 0;
  }
}
@keyframes flee {
  to {
    transform: translate(40vw, -60vh) scale(0.5);
    opacity: 0;
  }
}
@keyframes boom {
  0% {
    opacity: 1;
    transform: scale(0.3);
  }
  100% {
    opacity: 0;
    transform: scale(2.4);
  }
}
@media (prefers-reduced-motion: no-preference) {
  .sprite {
    animation: boss-bob 1s steps(2) infinite;
  }
  .sprite.hurt {
    animation: shake 0.3s steps(4);
  }
  .sprite.dead :deep(svg) {
    animation: die 1.2s steps(8) 0.3s forwards;
  }
  .sprite.dead .boom {
    animation: boom 0.9s steps(6) forwards;
  }
  .sprite.gone {
    animation: flee 1.6s steps(10) 0.3s forwards;
  }
}
/* reduced motion: show the result without movement */
@media (prefers-reduced-motion: reduce) {
  .sprite.dead,
  .sprite.gone {
    opacity: 0.3;
  }
}
</style>
