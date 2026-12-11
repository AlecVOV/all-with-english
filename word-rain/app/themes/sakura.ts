import type { ThemeDef } from './types';

/** Hoa anh đào — colors: assets/css/themes/sakura.css */
export const theme: ThemeDef = {
  id: 'sakura',
  name: 'Hoa anh đào',
  themeColor: '#fadadd',
  preview: ['#fadadd', '#fff9f5', '#f2849e'],
  deco: ['#f2849e', '#c83e37', '#5e433a', '#ffffff'],
  particles: [
    { art: { rows: [".11", "111", "11."] }, scale: 3, motion: 'diagonal', speed: [10, 17] },
  ],
  correct: { rows: [".11", "111", "11."] },
  clear: 'rise',
  streak: { rows: ["...2222...", "..444444..", ".44444444.", ".42444424.", ".44444444.", "..444444..", "...2222..."] },
  icons: [
    { name: 'Cổng torii', art: { rows: ["2222222222", ".22222222.", "..2....2..", "2222222222", "..2....2..", "..2....2..", "..2....2.."] } },
    { name: 'Dango', art: { rows: ["....3....", "...111...", "..11111..", "...111...", "...444...", "..44444..", "...444...", "...ggg...", "..ggggg..", "...ggg...", "....3...."] } },
    { name: 'Ly matcha', art: { rows: [".GGGGGG.", "wggggggw", "wwwwwwww", ".wwwwww.", "..wwww.."] } },
  ],
};
