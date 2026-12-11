import type { ThemeDef } from './types';

/** Mùa hè — colors: assets/css/themes/summer.css */
export const theme: ThemeDef = {
  id: 'summer',
  name: 'Mùa hè',
  themeColor: '#2ec4b6',
  preview: ['#2ec4b6', '#fffcf7', '#ffd166'],
  deco: ['#ff6b6b', '#ffd166', '#fde4cf', '#ffffff'],
  particles: [
    { art: { rows: [".w.", "www", ".w."] }, scale: 2, motion: 'float', speed: [8, 14] },
    { art: { rows: [".ww.", "w..w", "w..w", ".ww."] }, scale: 2, motion: 'rise', speed: [12, 20] },
  ],
  correct: { rows: [".ww.", "w..w", "w..w", ".ww."] },
  clear: 'rise',
  streak: { rows: ["2...22...2", ".22222222.", "..222222..", "2kkk22kkk2", ".kkk..kkk.", "..222222..", ".22222222.", "2...22...2"] },
  icons: [
    { name: 'Dưa hấu', art: { rows: ["gggggggggg", "GGGGGGGGGG", "1k111k111k", ".11111111.", "..1k11k1..", "...1111...", "....11...."] } },
    { name: 'Trái dừa', art: { rows: ["..nnnnnn..", ".nnnnnnnn.", "nnnwnnnnnn", "nnnnnnnnnn", ".nnnnnnnn.", "..nnnnnn.."] } },
    { name: 'Phao bơi', art: { rows: ["...1111...", "..1w11w1..", ".11....11.", ".w......w.", ".11....11.", "..1w11w1..", "...1111..."] } },
  ],
};
