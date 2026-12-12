/**
 * Pixel avatars: a few 16×16 characters drawn in PixelAvatar.vue, in one
 * of the palette colours. Chosen from this set only (no uploads, no images
 * from outside).
 */
export const AVATAR_KINDS = ['cat', 'robot', 'ninja', 'astronaut', 'frog', 'knight', 'owl', 'dino'] as const;
export type AvatarKind = (typeof AVATAR_KINDS)[number];

export const AVATAR_NAMES: Record<AvatarKind, string> = {
  cat: 'Mèo',
  robot: 'Rô-bốt',
  ninja: 'Ninja',
  astronaut: 'Phi hành gia',
  frog: 'Ếch',
  knight: 'Hiệp sĩ',
  owl: 'Cú',
  dino: 'Khủng long',
};

/** main colour of the avatar: names of --px-* palette colours */
export const AVATAR_COLORS = ['cyan', 'yellow', 'red', 'lime', 'orange', 'blue', 'mist', 'green'] as const;
export type AvatarColor = (typeof AVATAR_COLORS)[number];

export const AVATAR_COLOR_NAMES: Record<AvatarColor, string> = {
  cyan: 'Xanh ngọc',
  yellow: 'Vàng',
  red: 'Đỏ',
  lime: 'Xanh lá mạ',
  orange: 'Cam',
  blue: 'Xanh dương',
  mist: 'Xám bạc',
  green: 'Xanh lá',
};
