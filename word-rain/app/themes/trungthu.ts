import type { ThemeDef } from './types';

/** Trung Thu — colors: assets/css/themes/trungthu.css */
export const theme: ThemeDef = {
  id: 'trungthu',
  name: 'Trung Thu',
  themeColor: '#1a2350',
  preview: ['#1a2350', '#fff6e0', '#ffd45c'],
  deco: ['#ffd45c', '#e03c31', '#ff9f1c', '#3fc1c9'],
  particles: [
    { art: { rows: ["11", "11"] }, scale: 3, motion: 'float', speed: [9, 15], glow: true },
    { art: { rows: ["ww", "ww"] }, scale: 2, motion: 'float', speed: [12, 20] },
  ],
  correct: { rows: ["11", "11"] },
  clear: 'lanterns',
  streak: { rows: [".....1.....", "....111....", "11111111111", ".111121111.", "..1122211..", "..1112111..", ".111...111.", ".11.....11."] },
  icons: [
    { name: 'Đèn ông sao', art: { rows: [".....2.....", "....222....", "22222222222", ".222212222.", "..2211122..", "..2221222..", ".222...222.", ".22.....22."] } },
    { name: 'Bánh trung thu', art: { rows: ["..333333..", ".33333333.", "3332332333", "3323223233", "3332332333", ".33333333.", "..333333.."] } },
    { name: 'Thỏ ngọc', art: { rows: [".w...w....", ".w...w....", ".wp..wp...", ".wwwww....", "wwkwwkw...", "wwwwwwwww.", ".wwwwwwww.", "..wwwwww.."] } },
  ],
};
