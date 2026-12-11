import type { ThemeDef } from './types';

/** Thể thao — colors: assets/css/themes/sports.css */
export const theme: ThemeDef = {
  id: 'sports',
  name: 'Thể thao',
  themeColor: '#3aa85a',
  preview: ['#3aa85a', '#f8f9fa', '#ffb703'],
  deco: ['#ffb703', '#e63946', '#1d3557', '#ffffff'],
  particles: [
    { art: { rows: ["1", "1", "1"] }, scale: 3, motion: 'fall', speed: [11, 18] },
    { art: { rows: ["2", "2", "2"] }, scale: 3, motion: 'fall', speed: [12, 20] },
    { art: { rows: ["44", "44"] }, scale: 3, motion: 'fall', speed: [13, 21] },
  ],
  correct: { rows: ["1", "1", "1"] },
  clear: 'confetti',
  streak: { rows: ["...2.1....", "..21112...", "..21112...", "...111....", "..33333...", "...333....", "...333....", "....3....."] },
  icons: [
    { name: 'Cúp', art: { rows: ["1.111111.1", "1.111111.1", ".11111111.", "...1111...", "....11....", "....11....", "...1111...", "..333333.."] } },
    { name: 'Huy chương', art: { rows: ["22....33", ".22..33.", "..2233..", "...11...", "..1111..", ".111111.", "..1111..", "...11..."] } },
    { name: 'Quả bóng', art: { rows: ["..wwww..", ".wwkkww.", "wwkkkkww", "wkwwwwkw", "wwwkkwww", ".wkwwkw.", "..wwww.."] } },
  ],
};
