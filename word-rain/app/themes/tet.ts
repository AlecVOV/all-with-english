import type { ThemeDef } from './types';

/** Tết — colors: assets/css/themes/tet.css */
export const theme: ThemeDef = {
  id: 'tet',
  name: 'Tết',
  themeColor: '#7a1c1c',
  preview: ['#7a1c1c', '#fff5dc', '#f5b700'],
  deco: ['#e02424', '#f5b700', '#ff8fab', '#fff5dc'],
  particles: [
    { art: { rows: [".2.", "222", ".2."] }, scale: 3, motion: 'diagonal', speed: [11, 18] },
    { art: { rows: [".3.", "333", ".3."] }, scale: 3, motion: 'diagonal', speed: [12, 20] },
  ],
  correct: { rows: [".2.", "222", ".2."] },
  clear: 'fireworks',
  streak: { rows: ["....22....", "...2222...", "..111111..", ".11111111.", ".11211211.", ".11111111.", "..111111..", "...2222...", "....22....", "....22...."] },
  icons: [
    { name: 'Bánh chưng', art: { rows: ["gggg4ggggg", "gGGG4GGGGg", "4444444444", "gGGG4GGGGg", "gGGG4GGGGg", "gggg4ggggg"] } },
    { name: 'Lì xì', art: { rows: ["1111111111", "1112222111", "1122222211", "1112222111", "1111221111", "1111111111", "1111111111", "1111111111"] } },
    { name: 'Chậu quất', art: { rows: ["..gg2gg...", ".g2gggg2g.", "gggg2ggggg", ".g2ggg2gg.", "..gggggg..", "....nn....", "..111111..", "..122221..", "...1111..."] } },
  ],
  motif: [[784,  0.06],  [1175,  0.1]],
};
