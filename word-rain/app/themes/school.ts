import type { ThemeDef } from './types';

/** Tựu trường — colors: assets/css/themes/school.css */
export const theme: ThemeDef = {
  id: 'school',
  name: 'Tựu trường',
  themeColor: '#264653',
  preview: ['#264653', '#fffce8', '#f4a261'],
  deco: ['#f4a261', '#e76f51', '#2a9d8f', '#fffce8'],
  particles: [
    { art: { rows: ["ww", "ww"] }, scale: 2, motion: 'float', speed: [10, 18] },
  ],
  correct: { rows: ["....2", "...22", "2.22.", "222..", ".2..."] },
  clear: 'burst',
  streak: { rows: ["...2222...", "..222222..", ".22w22w22.", ".2w2w2w22.", ".2www2www.", ".2w2w2w22.", "..222222..", "...2222..."] },
  icons: [
    { name: 'Ba lô', art: { rows: ["...3333...", "..3....3..", ".33333333.", ".33kkkk33.", ".33k33k33.", ".33kkkk33.", ".33333333."] } },
    { name: 'Bút chì', art: { rows: ["22w1111111kk", "22w1111111kk", "22w11111113k"] } },
    { name: 'Chồng sách', art: { rows: [".11111111.", ".1wwwwww1.", "222222222.", "2wwwwwww2.", ".33333333.", ".3wwwwww3."] } },
  ],
};
