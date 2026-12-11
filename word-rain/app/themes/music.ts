import type { ThemeDef } from './types';

/** Lễ hội âm nhạc — colors: assets/css/themes/music.css */
export const theme: ThemeDef = {
  id: 'music',
  name: 'Lễ hội âm nhạc',
  themeColor: '#120d26',
  preview: ['#120d26', '#1f1842', '#ffe600'],
  deco: ['#ff2e93', '#00f5d4', '#ffe600', '#ffffff'],
  particles: [
    { art: { rows: ["..11", "..1.", "..1.", "111.", "11.."] }, scale: 2, motion: 'rise', speed: [12, 20], glow: true },
    { art: { rows: ["..22", "..2.", "..2.", "222.", "22.."] }, scale: 2, motion: 'rise', speed: [14, 22], glow: true },
  ],
  correct: { rows: ["..11", "..1.", "..1.", "111.", "11.."] },
  clear: 'rise',
  streak: { rows: [".....333", "....333.", "...333..", "..333333", "....333.", "...333..", "..333...", ".33....."] },
  icons: [
    { name: 'Tai nghe', art: { rows: ["..111111..", ".1......1.", "1........1", "1........1", "kk......kk", "kk......kk", "kk......kk"] } },
    { name: 'Băng cassette', art: { rows: ["2222222222", "2wwwwwwww2", "2wkwwwwkw2", "2wwwwwwww2", "2222222222", "22.2222.22"] } },
    { name: 'Đĩa than', art: { rows: ["..kkkkkk..", ".kkwkkkkk.", "kkkk11kkkk", "kkk1kk1kkk", "kkkk11kkkk", ".kkkkkkkk.", "..kkkkkk.."] } },
  ],
  motif: [[1047,  0.05],  [1319,  0.05],  [1568,  0.08]],
};
