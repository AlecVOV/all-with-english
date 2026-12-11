import type { ThemeDef } from './types';

/** Halloween — colors: assets/css/themes/halloween.css */
export const theme: ThemeDef = {
  id: 'halloween',
  name: 'Halloween',
  themeColor: '#1f1633',
  preview: ['#1f1633', '#2d2147', '#ff7518'],
  deco: ['#ff7518', '#6eeb83', '#f4ede1', '#8a5cd6'],
  particles: [
    { art: { rows: ["22", "22"] }, scale: 3, motion: 'float', speed: [8, 14], glow: true },
    { art: { rows: ["k.....k", "kk.k.kk", ".kkkkk."] }, scale: 3, motion: 'fly', speed: [14, 22] },
  ],
  correct: { rows: ["o.y", "yoy", "y.o"] },
  clear: 'rise',
  streak: { rows: ["....gg....", "..111111..", ".11111111.", "1k1111k111", "1kk11kk111", "1111111111", "1k1k1k1k11", ".11111111.", "..111111.."] },
  icons: [
    { name: 'Bí ngô', art: { rows: ["....gg....", "..111111..", ".11111111.", "1k1111k111", "1111111111", "1k1k1k1k11", ".11111111."] } },
    { name: 'Mũ phù thuỷ', art: { rows: ["......44..", ".....444..", "....4444..", "...44444..", "...44444..", "..1111111.", "4444444444"] } },
    { name: 'Ma vải', art: { rows: ["..wwwww..", ".wwwwwww.", "wwkwwwkww", "wwkwwwkww", "wwwwwwwww", "wwwwkwwww", "wwwwwwwww", "w.ww.ww.w"] } },
  ],
};
