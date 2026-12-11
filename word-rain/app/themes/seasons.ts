/**
 * Holiday seasons, for suggesting a theme ("Đổi sang theme Tết?") and for
 * the seasonal badges. Never switches the theme by itself.
 *
 * Lunar holidays are a fixed table, not computed. Vietnamese dates (UTC+7)
 * can differ by a day from the Chinese calendar: Tết 2030 is 2 Feb in
 * Vietnam but 3 Feb in China, because the new moon falls just before
 * midnight in Vietnam.
 *
 * Tết Nguyên Đán (mùng 1 tháng Giêng), checked 2026-12-11:
 *   2027-02-06 — VTC News, https://vtcnews.vn/tet-nguyen-dan-2027-la-ngay-nao-duong-lich-ar1053523.html
 *   2028-01-26 — QPP Studio, https://www.qppstudio.net/global-holidays-observances/tet-nguyen-dan-vietnamese-new-year.htm
 *   2029-02-13 — QPP Studio (same page)
 *   2030-02-02 — Báo Lâm Đồng âm dương lịch, https://baolamdong.vn/am-duong-lich-ngay-2-thang-2-nam-2030.html
 * Tết Trung Thu (rằm tháng Tám):
 *   2027-09-15 — Báo Lâm Đồng, https://baolamdong.vn/am-duong-lich-ngay-15-thang-9-nam-2027.html
 *   2028-10-03, 2029-09-22, 2030-09-12 — Travel China Guide,
 *     https://www.travelchinaguide.com/essential/holidays/when-is-mid-autumn-festival.htm
 *     (same days in Vietnam for these years: holidayfyi.com/vi/holiday/mid-autumn-festival/<year>/)
 */
import { addDays, dayKey } from '../utils/localStore';
import type { ThemeId } from './types';

export const TET: Record<number, string> = { 2027: '2027-02-06', 2028: '2028-01-26', 2029: '2029-02-13', 2030: '2030-02-02' };
export const TRUNG_THU: Record<number, string> = { 2027: '2027-09-15', 2028: '2028-10-03', 2029: '2029-09-22', 2030: '2030-09-12' };

export type SeasonalThemeId = Extract<ThemeId, 'tet' | 'trungthu' | 'noel' | 'valentine' | 'halloween' | 'school'>;

export interface Season {
  theme: SeasonalThemeId;
  /** first and last day (YYYY-MM-DD) the season counts */
  from: string;
  to: string;
  /** the year it belongs to (Tết 2027 can start in January) */
  year: number;
}

const md = (year: number, m: number, d: number) => `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/** Every season of one Gregorian year, Tết first (it wins an overlap with Valentine). */
export function seasonsOf(year: number): Season[] {
  const out: Season[] = [];
  if (TET[year]) out.push({ theme: 'tet', from: addDays(TET[year]!, -21), to: addDays(TET[year]!, 6), year });
  if (TRUNG_THU[year]) out.push({ theme: 'trungthu', from: addDays(TRUNG_THU[year]!, -14), to: addDays(TRUNG_THU[year]!, 1), year });
  out.push(
    { theme: 'valentine', from: md(year, 2, 1), to: md(year, 2, 14), year },
    { theme: 'school', from: md(year, 8, 25), to: md(year, 9, 10), year },
    { theme: 'halloween', from: md(year, 10, 15), to: md(year, 10, 31), year },
    { theme: 'noel', from: md(year, 12, 1), to: md(year, 12, 26), year },
  );
  return out;
}

/** The season `day` falls in, if any. */
export function seasonOn(day: string = dayKey()): Season | null {
  const year = Number(day.slice(0, 4));
  // Tết can begin in the last days of the previous December's table year, so look at both
  for (const y of [year, year + 1]) {
    const hit = seasonsOf(y).find((s) => s.from <= day && day <= s.to);
    if (hit) return hit;
  }
  return null;
}

/** Key for "Thôi" on the suggestion banner: hidden until the next season. */
export function seasonKey(s: Season): string {
  return `${s.theme}-${s.year}`;
}
