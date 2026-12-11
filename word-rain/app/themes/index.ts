import { theme as arcade } from './arcade';
import { theme as halloween } from './halloween';
import { theme as music } from './music';
import { theme as myth } from './myth';
import { theme as noel } from './noel';
import { theme as sakura } from './sakura';
import { theme as school } from './school';
import { theme as sports } from './sports';
import { theme as summer } from './summer';
import { theme as tet } from './tet';
import { theme as trungthu } from './trungthu';
import { theme as valentine } from './valentine';
import { THEME_IDS, type ThemeDef, type ThemeId } from './types';

export { THEME_IDS };
export type { ThemeDef, ThemeId };

export const THEMES: Record<ThemeId, ThemeDef> = {
  arcade,
  noel,
  tet,
  halloween,
  valentine,
  trungthu,
  sakura,
  summer,
  school,
  music,
  sports,
  myth,
};

export const DEFAULT_THEME: ThemeId = 'arcade';

export function isThemeId(v: unknown): v is ThemeId {
  return typeof v === 'string' && (THEME_IDS as readonly string[]).includes(v);
}
