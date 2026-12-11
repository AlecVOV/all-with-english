import type { ThemeDef } from './types';

/** Valentine — colors: assets/css/themes/valentine.css */
export const theme: ThemeDef = {
  id: 'valentine',
  name: 'Valentine',
  themeColor: '#ffe5ec',
  preview: ['#ffe5ec', '#fffdf9', '#ff4d6d'],
  deco: ['#ff4d6d', '#5c3a21', '#ffd6a5', '#ff8fab'],
  particles: [
    { art: { rows: ["11.11", "11111", ".111.", "..1.."] }, scale: 2, motion: 'rise', speed: [14, 22] },
  ],
  correct: { rows: ["11.11", "11111", ".111.", "..1.."] },
  clear: 'rise',
  streak: { rows: ["44..11..11..44", "444111111114444", ".441111111144.", "...11111111...", "....111111....", ".....1111.....", "......11......"] },
  icons: [
    { name: 'Sô-cô-la', art: { rows: ["3333333333", "3322222222", "3322k22k22", "3322222222", "3322k22k22", "3322222222", "3333333333"] } },
    { name: 'Hoa hồng', art: { rows: ["...111....", "..11111...", ".1111111..", ".1111111..", "..11111...", "....g.....", "...gg.g...", "....ggg...", "....g....."] } },
    { name: 'Lá thư', art: { rows: ["wwwwwwwwww", "wkwwwwwwkw", "wwkwwwwkww", "wwwk11kwww", "wwww11wwww", "wwwwwwwwww"] } },
  ],
  motif: [[1319,  0.06],  [1760,  0.1]],
};
