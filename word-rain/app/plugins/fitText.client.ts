/**
 * v-fit-text: shrink an element's font so its longest word fits on one line
 * (phrases still wrap at spaces; words never break). The size the CSS gives
 * is the maximum. The letter width comes from measuring the longest word in
 * the element's own font, so it works for Press Start 2P and VT323 alike.
 *
 *   <p v-fit-text>…</p>                    fit the parent's content width
 *   <p v-fit-text="{ min: 14 }">…</p>      with a floor (default 10px)
 *   <span v-fit-text="{ width: 240 }">     fit a width the caller knows
 *
 * Elements whose own width depends on their text must not be measured
 * themselves (that would shrink forever), hence the parent by default.
 */
import type { Directive } from 'vue';
import { fitFontSize, longestToken } from '../utils/fitText';

interface FitBinding {
  width?: number;
  min?: number;
  max?: number;
}

const DEFAULT_MIN = 10;
let ctx: CanvasRenderingContext2D | null = null;

function letterEm(el: HTMLElement, word: string, style: CSSStyleDeclaration): number {
  ctx ??= document.createElement('canvas').getContext('2d');
  if (!ctx || !word) return 0.6;
  ctx.font = `${style.fontStyle} ${style.fontWeight} 100px ${style.fontFamily}`;
  return ctx.measureText(word).width / 100 / [...word].length;
}

function availableWidth(el: HTMLElement, opts: FitBinding): number {
  if (opts.width !== undefined) return opts.width;
  const parent = el.parentElement;
  if (!parent) return 0;
  const ps = getComputedStyle(parent);
  return parent.clientWidth - parseFloat(ps.paddingLeft) - parseFloat(ps.paddingRight);
}

function fit(el: HTMLElement, opts: FitBinding = {}) {
  const text = el.textContent ?? '';
  // start from the size the stylesheet gives (it can change with media queries)
  el.style.fontSize = '';
  const style = getComputedStyle(el);
  const max = opts.max ?? parseFloat(style.fontSize);
  const word = longestToken(text);
  if (!word) return;
  const spacing = parseFloat(style.letterSpacing) || 0;
  const own = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) + parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth);
  const size = fitFontSize(text, availableWidth(el, opts) - own, {
    charEm: letterEm(el, word, style),
    spacingPx: spacing,
    maxPx: max,
    minPx: Math.min(max, opts.min ?? DEFAULT_MIN),
  });
  if (size < max) el.style.fontSize = `${size}px`;
}

interface FitState {
  observer: ResizeObserver | null;
  text: string;
  opts: FitBinding;
}
const states = new WeakMap<HTMLElement, FitState>();

export const fitText: Directive<HTMLElement, FitBinding | undefined> = {
  mounted(el, binding) {
    const state: FitState = { observer: null, text: el.textContent ?? '', opts: binding.value ?? {} };
    states.set(el, state);
    fit(el, state.opts);
    const target = binding.value?.width === undefined ? el.parentElement : null;
    if (target && typeof ResizeObserver !== 'undefined') {
      let lastWidth = target.clientWidth;
      state.observer = new ResizeObserver(() => {
        if (target.clientWidth === lastWidth) return;
        lastWidth = target.clientWidth;
        fit(el, state.opts);
      });
      state.observer.observe(target);
    }
    // the pixel fonts load after first paint: measure again once they are in
    void document.fonts?.ready.then(() => el.isConnected && fit(el, state.opts));
  },
  updated(el, binding) {
    const state = states.get(el);
    if (!state) return;
    const text = el.textContent ?? '';
    const opts = binding.value ?? {};
    if (text === state.text && opts.width === state.opts.width && opts.min === state.opts.min && opts.max === state.opts.max) return;
    state.text = text;
    state.opts = opts;
    fit(el, opts);
  },
  unmounted(el) {
    states.get(el)?.observer?.disconnect();
    states.delete(el);
  },
};

export default defineNuxtPlugin((nuxtApp) => {
  nuxtApp.vueApp.directive('fit-text', fitText);
});
