/**
 * --vvh: the height of what is actually visible, keyboard excluded. The
 * viewport meta asks Android to shrink the layout for the keyboard
 * (interactive-widget=resizes-content), but Samsung Internet and some
 * WebViews ignore it and only shrink the *visual* viewport, so dvh-sized
 * game fields ended up under the keyboard. visualViewport is right on all.
 *
 * A layout marked [data-fit-viewport] is as tall as --vvh; when the keyboard
 * opens or closes while one of its fields has focus, it is scrolled back to
 * the top of the visible area, which keeps its input just above the keyboard.
 */
export default defineNuxtPlugin(() => {
  const root = document.documentElement;
  const vv = window.visualViewport;
  let frame = 0;

  function update() {
    frame = 0;
    const h = vv ? vv.height : window.innerHeight;
    root.style.setProperty('--vvh', `${Math.round(h)}px`);
    const active = document.activeElement as HTMLElement | null;
    const box = active?.closest?.<HTMLElement>('[data-fit-viewport]');
    if (box && /^(INPUT|TEXTAREA)$/.test(active!.tagName)) box.scrollIntoView({ block: 'start' });
  }
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(update);
  };

  update();
  vv?.addEventListener('resize', schedule);
  window.addEventListener('resize', schedule);
  window.addEventListener('orientationchange', schedule);
});
