import type { ThemeDef } from './types';

/** Giáng sinh — colors: assets/css/themes/noel.css */
export const theme: ThemeDef = {
  id: 'noel',
  name: 'Giáng sinh',
  themeColor: '#1b2a4a',
  preview: ['#1b2a4a', '#fff8ec', '#ffd166'],
  deco: ['#d63b3b', '#2e6f40', '#ffd166', '#fff8ec'],
  particles: [
    { art: { rows: ["ww", "ww"] }, scale: 3, motion: 'fall', speed: [10, 18] },
    { art: { rows: [".ww.", "wwww", "wwww", ".ww."] }, scale: 2, motion: 'fall', speed: [12, 22] },
  ],
  correct: { rows: ["..3..", ".333.", "33333", ".3.3."] },
  clear: 'burst',
  streak: { rows: ["....3....", "...333...", "333333333", ".3333333.", "..33333..", "..33.33..", ".33...33."] },
  icons: [
    { name: 'Cây thông', art: { rows: ["....3....", "....1....", "...222...", "..22122..", "...222...", "..2222222", ".2212222.", "222222212", "....nn...", "....nn..."] } },
    { name: 'Hộp quà', art: { rows: ["..1...1..", "...1.1...", "3333133333", "3333133333", "1111111111", "3333133333", "3333133333", "3333133333"] } },
    { name: 'Người tuyết', art: { rows: ["...kkk...", "..kkkkk..", "...www...", "..wkwkw..", "..wwoww..", "...www...", "..wwwww..", ".ww1w1ww.", ".wwwwwww.", "..wwwww.."] } },
  ],
  motif: [[1568,  0.08],  [2093,  0.16]],
};
