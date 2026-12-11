import type { ThemeDef } from './types';

/** Thần thoại Hy Lạp — colors: assets/css/themes/myth.css */
export const theme: ThemeDef = {
  id: 'myth',
  name: 'Thần thoại Hy Lạp',
  themeColor: '#2b4c7e',
  preview: ['#2b4c7e', '#f7f3e9', '#d4af37'],
  deco: ['#d4af37', '#588157', '#4ea8de', '#f7f3e9'],
  particles: [
    { art: { rows: ["11", "11"] }, scale: 2, motion: 'rise', speed: [14, 22], glow: true },
  ],
  correct: { rows: ["11", "11"] },
  clear: 'rise',
  streak: { rows: [".....111", "....111.", "...111..", "..111111", "....111.", "...111..", "..111...", ".11....."] },
  icons: [
    { name: 'Vòng nguyệt quế', art: { rows: [".2......2.", "2.2....2.2", ".2......2.", "2........2", ".2......2.", "..2....2..", "...2..2...", "....11...."] } },
    { name: 'Cú mèo', art: { rows: ["4........4", "4444444444", "4ww4444ww4", "wkw4444wkw", "4ww4114ww4", ".44444444.", ".44n44n44.", "..444444.."] } },
    { name: 'Cột đá', art: { rows: ["4444444444", ".44444444.", "..4k4k4k..", "..4k4k4k..", "..4k4k4k..", "..4k4k4k..", ".44444444.", "4444444444"] } },
  ],
};
