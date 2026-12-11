import { ref } from 'vue';

/**
 * Theme celebrations, drawn by ThemeParticles (one instance in app.vue):
 * 'correct' pops a few pieces where the answer landed, 'clear' plays the
 * theme's end-of-round show (fireworks, lanterns, confetti…).
 */
export interface FxBurst {
  id: number;
  kind: 'correct' | 'clear';
  /** viewport px; null = centre */
  x: number | null;
  y: number | null;
}

/** most bursts kept at once (each holds a handful of elements) */
export const MAX_BURSTS = 4;

const bursts = ref<FxBurst[]>([]);
let counter = 0;

export function useThemeFx() {
  function celebrate(kind: FxBurst['kind'], at?: { x: number; y: number } | null) {
    const id = ++counter;
    bursts.value = [...bursts.value.slice(-(MAX_BURSTS - 1)), { id, kind, x: at?.x ?? null, y: at?.y ?? null }];
    setTimeout(() => (bursts.value = bursts.value.filter((b) => b.id !== id)), kind === 'clear' ? 3200 : 1100);
    if (kind === 'correct') {
      const motif = useTheme().def.value.motif;
      if (motif) setTimeout(() => useSound().motif(motif), 180);
    }
  }

  /** Celebrate at an element's centre. */
  function celebrateAt(kind: FxBurst['kind'], el: Element | null | undefined) {
    const r = el?.getBoundingClientRect();
    celebrate(kind, r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null);
  }

  return { bursts, celebrate, celebrateAt };
}
