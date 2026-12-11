import type { ThemeDef } from './types';

/** Arcade — colors: assets/css/themes/arcade.css */
export const theme: ThemeDef = {
  id: 'arcade',
  name: 'Arcade',
  themeColor: '#171b36',
  preview: ['#171b36', '#252c5c', '#ffd23f'],
  deco: ['#ffd23f', '#4fd1ee', '#ff5a6e', '#7ce35b'],
  particles: [
  ],
  correct: { rows: ["..3..", ".333.", "33333", ".3.3."] },
  clear: 'burst',
  streak: { rows: [".....1.....", "....111....", "...11111...", "..1111111..", "..1111111..", ".111131111.", ".111333111.", ".113333311.", "..1333331..", "...33333..."] },
  icons: [
  ],
};
