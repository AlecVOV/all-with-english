/**
 * Daily streak, lifetime stats and badges, kept in this browser only (no AWS).
 * Every finished activity calls recordActivity(), which updates the streak and
 * stats and returns the badges it unlocked.
 *
 * No badge rewards playing late at night or for hours on end: the players
 * are students.
 */
import { addDays, dayKey, readJson, writeJson, type Store } from './localStore';
import { seasonOn } from '../themes/seasons';
import type { ThemeId } from '../themes/types';

const STREAK_KEY = 'wordrain:streak';
const STATS_KEY = 'wordrain:stats';
const BADGES_KEY = 'wordrain:badges';
/** badge id → the day it was earned (round 10; badges from before have none) */
const BADGE_DATES_KEY = 'wordrain:badge-dates';

export interface Streak {
  /** last day anything was finished */
  last: string | null;
  count: number;
  best: number;
}

export interface Stats {
  wordsCleared: number;
  roundsCleared: number;
  bestCombo: number;
  bossesDefeated: number;
  flawlessRounds: number;
  livesCleared: number;
  listenCleared: number;
  matchesDone: number;
  perfectSpells: number;
  cardsReviewed: number;
  daysPlayed: number;
  /** lessons cleared at least once (Word Rain) */
  lessonIds: string[];
  /** boss kinds defeated (Word Rain or battle) */
  bossKinds: string[];
  /** kinds of activity tried: rain, match, spell, review, battle, chain */
  gameKinds: string[];
  battlesPlayed: number;
  battlesWon: number;
  battleTop3: number;
  battlePerfect: number;
  finalBlows: number;
  /** longest word chain in one game, and the longest word used */
  chainBest: number;
  chainLongestWord: number;
  chainHardWins: number;
  chainPkWins: number;
  chainRareFinishes: number;
  /** seasons played in their own theme, e.g. "tet-2027" */
  seasons: string[];
  /** themes used at least once (counted from useTheme) */
  themesTried: number;
  /** (round 11) Word Form: right answers in all, and rounds with every answer right */
  wordFormCorrect: number;
  perfectWordForms: number;
}

const EMPTY_STATS: Stats = {
  wordsCleared: 0,
  roundsCleared: 0,
  bestCombo: 0,
  bossesDefeated: 0,
  flawlessRounds: 0,
  livesCleared: 0,
  listenCleared: 0,
  matchesDone: 0,
  perfectSpells: 0,
  cardsReviewed: 0,
  daysPlayed: 0,
  lessonIds: [],
  bossKinds: [],
  gameKinds: [],
  battlesPlayed: 0,
  battlesWon: 0,
  battleTop3: 0,
  battlePerfect: 0,
  finalBlows: 0,
  chainBest: 0,
  chainLongestWord: 0,
  chainHardWins: 0,
  chainPkWins: 0,
  chainRareFinishes: 0,
  seasons: [],
  themesTried: 0,
  wordFormCorrect: 0,
  perfectWordForms: 0,
};

export type Activity =
  | {
      kind: 'round';
      cleared: number;
      maxCombo: number;
      completed: boolean;
      misses: number;
      rule: string;
      style: string;
      bossWon: boolean;
      bossKind?: string;
      wordSetId?: string;
    }
  | { kind: 'match' }
  | { kind: 'spell'; score: number; total: number }
  | { kind: 'review'; cards: number }
  | { kind: 'wordform'; correct: number; total: number }
  | {
      kind: 'battle';
      rank: number;
      players: number;
      correct: number;
      questions: number;
      bossDefeated: boolean;
      finalBlow: boolean;
      bossKind?: string;
    }
  | {
      kind: 'chain';
      mode: 'cpu' | 'online';
      difficulty?: 'easy' | 'medium' | 'hard';
      won: boolean;
      /** words in the whole chain */
      chainLength: number;
      longestWord: number;
      /** won with a word ending in x, z or q that the other side could not answer */
      rareFinish: boolean;
    };

/** Context the page knows: the theme in use and how many themes this browser tried. */
export interface ActivityContext {
  theme?: ThemeId;
  themesTried?: number;
}

export const BADGE_GROUPS = {
  words: 'Từ vựng',
  streak: 'Chuỗi ngày',
  play: 'Word Rain',
  battle: 'Thi đấu',
  chain: 'Nối từ',
  variety: 'Đa dạng',
  review: 'Ôn tập',
  season: 'Theo mùa',
  collect: 'Sưu tầm',
} as const;
export type BadgeGroup = keyof typeof BADGE_GROUPS;

/** small glyph on the medal (PixelMedal) */
export type BadgeSymbol =
  | 'star'
  | 'book'
  | 'flame'
  | 'sword'
  | 'chain'
  | 'crown'
  | 'heart'
  | 'note'
  | 'leaf'
  | 'check'
  | 'bolt'
  | 'cards'
  | 'moon'
  | 'gift'
  | 'skull'
  | 'palette';

export interface Badge {
  id: string;
  name: string;
  desc: string;
  group: BadgeGroup;
  /** palette color of the medal */
  tone: 'yellow' | 'cyan' | 'lime' | 'orange' | 'red';
  symbol: BadgeSymbol;
  test: (s: Stats, streak: Streak) => boolean;
  /** [now, goal] for the progress bar of a locked badge */
  progress?: (s: Stats, streak: Streak) => [number, number];
  /** seasonal badges: their season's theme (the name gets the year) */
  season?: string;
}

const count = (goal: number, of: (s: Stats, k: Streak) => number) => ({
  test: (s: Stats, k: Streak) => of(s, k) >= goal,
  progress: (s: Stats, k: Streak): [number, number] => [Math.min(goal, of(s, k)), goal],
});

const ALL_KINDS = ['rain', 'match', 'spell', 'review', 'battle', 'chain'];
const BOSS_COUNT = 5;
const HOLIDAY_THEMES = 11;

export const BADGES: readonly Badge[] = [
  // ---- the first 15 (round 4); ids must never change: they are stored ----
  { id: 'first-clear', name: 'Khởi động', desc: 'Hạ hết từ của một bài', group: 'play', tone: 'lime', symbol: 'star', ...count(1, (s) => s.roundsCleared) },
  { id: 'words-100', name: '100 từ', desc: 'Gõ đúng tổng cộng 100 từ', group: 'words', tone: 'cyan', symbol: 'book', ...count(100, (s) => s.wordsCleared) },
  { id: 'words-500', name: '500 từ', desc: 'Gõ đúng tổng cộng 500 từ', group: 'words', tone: 'yellow', symbol: 'book', ...count(500, (s) => s.wordsCleared) },
  { id: 'combo-10', name: 'Combo x3', desc: 'Đúng 10 từ liên tiếp', group: 'play', tone: 'orange', symbol: 'bolt', ...count(10, (s) => s.bestCombo) },
  { id: 'combo-20', name: 'Bất bại', desc: 'Đúng 20 từ liên tiếp', group: 'play', tone: 'red', symbol: 'bolt', ...count(20, (s) => s.bestCombo) },
  { id: 'boss-1', name: 'Diệt boss', desc: 'Hạ boss lần đầu', group: 'play', tone: 'red', symbol: 'skull', ...count(1, (s) => s.bossesDefeated) },
  { id: 'boss-10', name: 'Thợ săn boss', desc: 'Hạ boss 10 lần', group: 'play', tone: 'yellow', symbol: 'skull', ...count(10, (s) => s.bossesDefeated) },
  { id: 'flawless', name: 'Không trượt', desc: 'Xong một bài mà không để từ nào chạm đất', group: 'play', tone: 'cyan', symbol: 'check', ...count(1, (s) => s.flawlessRounds) },
  { id: 'survivor', name: 'Sống sót', desc: 'Xong một bài ở chế độ 3 mạng', group: 'play', tone: 'orange', symbol: 'heart', ...count(1, (s) => s.livesCleared) },
  { id: 'ears', name: 'Tai thính', desc: 'Xong 3 bài ở chế độ Nghe chép', group: 'review', tone: 'cyan', symbol: 'note', ...count(3, (s) => s.listenCleared) },
  { id: 'memory', name: 'Trí nhớ tốt', desc: 'Ghép xong một bàn Ghép cặp', group: 'variety', tone: 'lime', symbol: 'cards', ...count(1, (s) => s.matchesDone) },
  { id: 'speller', name: 'Chính tả 10/10', desc: 'Điền chữ đúng hết một lượt', group: 'variety', tone: 'yellow', symbol: 'check', ...count(1, (s) => s.perfectSpells) },
  { id: 'wordform-50', name: 'Biến hoá', desc: 'Đúng 50 câu Word Form (biến đổi từ)', group: 'words', tone: 'cyan', symbol: 'bolt', ...count(50, (s) => s.wordFormCorrect) },
  { id: 'wordform-perfect', name: 'Thợ rèn từ', desc: 'Đúng hết một lượt Word Form (ít nhất 5 câu)', group: 'words', tone: 'yellow', symbol: 'check', ...count(1, (s) => s.perfectWordForms) },
  { id: 'reviewer', name: 'Chăm ôn', desc: 'Ôn 50 thẻ ở mục "Ôn hôm nay"', group: 'review', tone: 'lime', symbol: 'cards', ...count(50, (s) => s.cardsReviewed) },
  { id: 'streak-3', name: 'Lửa nhỏ', desc: 'Học 3 ngày liên tiếp', group: 'streak', tone: 'orange', symbol: 'flame', ...count(3, (_s, k) => k.best) },
  { id: 'streak-7', name: 'Lửa lớn', desc: 'Học 7 ngày liên tiếp', group: 'streak', tone: 'red', symbol: 'flame', ...count(7, (_s, k) => k.best) },

  // ---- vocabulary ----
  { id: 'words-1000', name: 'Nghìn từ', desc: 'Gõ đúng tổng cộng 1000 từ', group: 'words', tone: 'lime', symbol: 'book', ...count(1000, (s) => s.wordsCleared) },
  { id: 'words-2000', name: 'Hai nghìn từ', desc: 'Gõ đúng tổng cộng 2000 từ', group: 'words', tone: 'orange', symbol: 'book', ...count(2000, (s) => s.wordsCleared) },
  { id: 'words-5000', name: 'Từ điển sống', desc: 'Gõ đúng tổng cộng 5000 từ', group: 'words', tone: 'red', symbol: 'crown', ...count(5000, (s) => s.wordsCleared) },
  { id: 'lessons-5', name: 'Năm bài', desc: 'Xong 5 bài học khác nhau', group: 'words', tone: 'cyan', symbol: 'star', ...count(5, (s) => s.lessonIds.length) },
  { id: 'lessons-20', name: 'Hai mươi bài', desc: 'Xong 20 bài học khác nhau', group: 'words', tone: 'yellow', symbol: 'crown', ...count(20, (s) => s.lessonIds.length) },

  // ---- streak ----
  { id: 'streak-14', name: 'Hai tuần', desc: 'Học 14 ngày liên tiếp', group: 'streak', tone: 'yellow', symbol: 'flame', ...count(14, (_s, k) => k.best) },
  { id: 'streak-30', name: 'Một tháng', desc: 'Học 30 ngày liên tiếp', group: 'streak', tone: 'cyan', symbol: 'flame', ...count(30, (_s, k) => k.best) },
  { id: 'streak-100', name: 'Trăm ngày', desc: 'Học 100 ngày liên tiếp', group: 'streak', tone: 'lime', symbol: 'crown', ...count(100, (_s, k) => k.best) },

  // ---- battle ----
  { id: 'battle-1', name: 'Ra trận', desc: 'Tham gia trận thi đấu đầu tiên', group: 'battle', tone: 'cyan', symbol: 'sword', ...count(1, (s) => s.battlesPlayed) },
  { id: 'battle-win', name: 'Vô địch', desc: 'Đứng hạng 1 một trận (có ít nhất 2 người)', group: 'battle', tone: 'yellow', symbol: 'crown', ...count(1, (s) => s.battlesWon) },
  { id: 'battle-top3', name: 'Bục vinh quang', desc: 'Vào top 3 năm lần', group: 'battle', tone: 'orange', symbol: 'star', ...count(5, (s) => s.battleTop3) },
  { id: 'battle-perfect', name: 'Hoàn hảo', desc: 'Trả lời đúng hết một trận', group: 'battle', tone: 'lime', symbol: 'check', ...count(1, (s) => s.battlePerfect) },
  { id: 'battle-final-blow', name: 'Đòn kết liễu', desc: 'Góp đòn cuối hạ boss của cả lớp', group: 'battle', tone: 'red', symbol: 'sword', ...count(1, (s) => s.finalBlows) },
  { id: 'battle-10', name: 'Chiến binh', desc: 'Tham gia 10 trận thi đấu', group: 'battle', tone: 'red', symbol: 'sword', ...count(10, (s) => s.battlesPlayed) },

  // ---- word chain ----
  { id: 'chain-10', name: 'Nối dài', desc: 'Chuỗi 10 từ trong một ván nối từ', group: 'chain', tone: 'cyan', symbol: 'chain', ...count(10, (s) => s.chainBest) },
  { id: 'chain-25', name: 'Chuỗi vàng', desc: 'Chuỗi 25 từ trong một ván nối từ', group: 'chain', tone: 'yellow', symbol: 'chain', ...count(25, (s) => s.chainBest) },
  { id: 'chain-hard', name: 'Thắng máy khó', desc: 'Thắng máy ở mức khó', group: 'chain', tone: 'red', symbol: 'bolt', ...count(1, (s) => s.chainHardWins) },
  { id: 'chain-pk-5', name: 'Cao thủ PK', desc: 'Thắng 5 ván nối từ online', group: 'chain', tone: 'orange', symbol: 'sword', ...count(5, (s) => s.chainPkWins) },
  { id: 'chain-long', name: 'Từ dài', desc: 'Dùng một từ từ 10 chữ cái trở lên', group: 'chain', tone: 'lime', symbol: 'book', ...count(10, (s) => s.chainLongestWord) },
  { id: 'chain-rare', name: 'Chữ hiểm', desc: 'Thắng bằng một từ kết thúc bằng x, z hoặc q', group: 'chain', tone: 'red', symbol: 'skull', ...count(1, (s) => s.chainRareFinishes) },

  // ---- variety ----
  { id: 'all-rounder', name: 'Đa tài', desc: 'Chơi đủ mọi kiểu: Word Rain, Ghép cặp, Điền chữ, Ôn hôm nay, Thi đấu, Nối từ', group: 'variety', tone: 'yellow', symbol: 'star', ...count(ALL_KINDS.length, (s) => ALL_KINDS.filter((k) => s.gameKinds.includes(k)).length) },
  { id: 'boss-collector', name: 'Thợ săn trọn bộ', desc: 'Hạ đủ 5 loại boss', group: 'variety', tone: 'red', symbol: 'skull', ...count(BOSS_COUNT, (s) => s.bossKinds.length) },

  // ---- review ----
  { id: 'cards-200', name: 'Hai trăm thẻ', desc: 'Ôn 200 thẻ ở mục "Ôn hôm nay"', group: 'review', tone: 'cyan', symbol: 'cards', ...count(200, (s) => s.cardsReviewed) },
  { id: 'cards-1000', name: 'Nghìn thẻ', desc: 'Ôn 1000 thẻ ở mục "Ôn hôm nay"', group: 'review', tone: 'yellow', symbol: 'cards', ...count(1000, (s) => s.cardsReviewed) },
  { id: 'listen-10', name: 'Đôi tai vàng', desc: 'Xong 10 bài ở chế độ Nghe chép', group: 'review', tone: 'orange', symbol: 'note', ...count(10, (s) => s.listenCleared) },

  // ---- seasons: play during the holiday in its theme ----
  { id: 'season-noel', name: 'Giáng sinh', desc: 'Chơi một bài trong mùa Giáng sinh bằng theme Giáng sinh', group: 'season', tone: 'red', symbol: 'gift', season: 'noel', test: (s) => s.seasons.some((x) => x.startsWith('noel-')) },
  { id: 'season-tet', name: 'Tết', desc: 'Chơi một bài dịp Tết bằng theme Tết', group: 'season', tone: 'yellow', symbol: 'gift', season: 'tet', test: (s) => s.seasons.some((x) => x.startsWith('tet-')) },
  { id: 'season-trungthu', name: 'Trung Thu', desc: 'Chơi một bài dịp Trung Thu bằng theme Trung Thu', group: 'season', tone: 'orange', symbol: 'moon', season: 'trungthu', test: (s) => s.seasons.some((x) => x.startsWith('trungthu-')) },
  { id: 'season-halloween', name: 'Halloween', desc: 'Chơi một bài dịp Halloween bằng theme Halloween', group: 'season', tone: 'orange', symbol: 'skull', season: 'halloween', test: (s) => s.seasons.some((x) => x.startsWith('halloween-')) },
  { id: 'season-valentine', name: 'Valentine', desc: 'Chơi một bài dịp Valentine bằng theme Valentine', group: 'season', tone: 'red', symbol: 'heart', season: 'valentine', test: (s) => s.seasons.some((x) => x.startsWith('valentine-')) },
  { id: 'season-school', name: 'Tựu trường', desc: 'Chơi một bài dịp tựu trường bằng theme Tựu trường', group: 'season', tone: 'cyan', symbol: 'book', season: 'school', test: (s) => s.seasons.some((x) => x.startsWith('school-')) },

  // ---- collecting ----
  { id: 'themes-all', name: 'Nhà sưu tầm', desc: 'Thử đủ 11 theme lễ hội', group: 'collect', tone: 'lime', symbol: 'palette', ...count(HOLIDAY_THEMES, (s) => s.themesTried) },
];

/** "Tết 2027" for a seasonal badge earned that year, otherwise the plain name. */
export function badgeTitle(b: Badge, s: Stats): string {
  if (!b.season) return b.name;
  const years = s.seasons.filter((x) => x.startsWith(`${b.season}-`)).map((x) => x.split('-')[1]);
  return years.length ? `${b.name} ${years.sort().at(-1)}` : b.name;
}

export function loadStreak(store: Store | null): Streak {
  const s = readJson<Partial<Streak>>(store, STREAK_KEY, {});
  return {
    last: typeof s.last === 'string' ? s.last : null,
    count: typeof s.count === 'number' ? s.count : 0,
    best: typeof s.best === 'number' ? s.best : 0,
  };
}

/** The streak still counts today if the last day was today or yesterday. */
export function liveStreak(streak: Streak, today: string = dayKey()): number {
  return streak.last === today || streak.last === addDays(today, -1) ? streak.count : 0;
}

export function loadStats(store: Store | null): Stats {
  const raw = readJson<Partial<Stats>>(store, STATS_KEY, {});
  const out: Stats = { ...EMPTY_STATS, ...raw };
  // arrays written by an older version (or damaged) start empty
  for (const k of ['lessonIds', 'bossKinds', 'gameKinds', 'seasons'] as const) if (!Array.isArray(out[k])) out[k] = [];
  return out;
}

export function loadUnlocked(store: Store | null): string[] {
  const v = readJson<unknown>(store, BADGES_KEY, []);
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

function nextStreak(streak: Streak, today: string): Streak {
  if (streak.last === today) return streak;
  const count = streak.last === addDays(today, -1) ? streak.count + 1 : 1;
  return { last: today, count, best: Math.max(streak.best, count) };
}

const addOnce = (list: string[], v: string | undefined) => (v && !list.includes(v) ? [...list, v] : list);

function nextStats(s: Stats, a: Activity, newDay: boolean, today: string, ctx: ActivityContext): Stats {
  const n: Stats = { ...s, daysPlayed: s.daysPlayed + (newDay ? 1 : 0) };
  if (ctx.themesTried !== undefined) n.themesTried = Math.max(n.themesTried, ctx.themesTried);
  if (a.kind === 'round') {
    n.gameKinds = addOnce(n.gameKinds, 'rain');
    n.wordsCleared += a.cleared;
    n.bestCombo = Math.max(n.bestCombo, a.maxCombo);
    if (a.bossWon) {
      n.bossesDefeated++;
      n.bossKinds = addOnce(n.bossKinds, a.bossKind);
    }
    if (a.completed) {
      n.roundsCleared++;
      n.lessonIds = addOnce(n.lessonIds, a.wordSetId);
      if (a.misses === 0) n.flawlessRounds++;
      if (a.rule === 'lives') n.livesCleared++;
      if (a.style === 'listen') n.listenCleared++;
    }
  } else if (a.kind === 'match') {
    n.gameKinds = addOnce(n.gameKinds, 'match');
    n.matchesDone++;
  } else if (a.kind === 'spell') {
    n.gameKinds = addOnce(n.gameKinds, 'spell');
    if (a.total > 0 && a.score === a.total) n.perfectSpells++;
  } else if (a.kind === 'wordform') {
    n.gameKinds = addOnce(n.gameKinds, 'wordform');
    n.wordFormCorrect += Math.max(0, a.correct);
    if (a.total >= 5 && a.correct === a.total) n.perfectWordForms++;
  } else if (a.kind === 'review') {
    n.gameKinds = addOnce(n.gameKinds, 'review');
    n.cardsReviewed += a.cards;
  } else if (a.kind === 'battle') {
    n.gameKinds = addOnce(n.gameKinds, 'battle');
    n.battlesPlayed++;
    if (a.rank === 1 && a.players >= 2) n.battlesWon++;
    if (a.rank >= 1 && a.rank <= 3) n.battleTop3++;
    if (a.questions > 0 && a.correct >= a.questions) n.battlePerfect++;
    if (a.finalBlow && a.bossDefeated) n.finalBlows++;
    if (a.bossDefeated) n.bossKinds = addOnce(n.bossKinds, a.bossKind);
  } else {
    n.gameKinds = addOnce(n.gameKinds, 'chain');
    n.chainBest = Math.max(n.chainBest, a.chainLength);
    n.chainLongestWord = Math.max(n.chainLongestWord, a.longestWord);
    if (a.won && a.mode === 'cpu' && a.difficulty === 'hard') n.chainHardWins++;
    if (a.won && a.mode === 'online') n.chainPkWins++;
    if (a.won && a.rareFinish) n.chainRareFinishes++;
  }
  // a seasonal badge: anything played in the holiday's own theme, during the holiday
  const season = seasonOn(today);
  if (season && ctx.theme === season.theme) n.seasons = addOnce(n.seasons, `${season.theme}-${season.year}`);
  return n;
}

export interface ActivityOutcome {
  streak: Streak;
  /** the streak went up today with this activity */
  streakUp: boolean;
  stats: Stats;
  newBadges: Badge[];
}

export function recordActivity(store: Store | null, a: Activity, today: string = dayKey(), ctx: ActivityContext = {}): ActivityOutcome {
  const before = loadStreak(store);
  const streak = nextStreak(before, today);
  const stats = nextStats(loadStats(store), a, before.last !== today, today, ctx);
  const unlocked = new Set(loadUnlocked(store));
  const newBadges = BADGES.filter((b) => !unlocked.has(b.id) && b.test(stats, streak));
  writeJson(store, STREAK_KEY, streak);
  writeJson(store, STATS_KEY, stats);
  if (newBadges.length) {
    writeJson(store, BADGES_KEY, [...unlocked, ...newBadges.map((b) => b.id)]);
    const dates = readJson<Record<string, string>>(store, BADGE_DATES_KEY, {});
    for (const b of newBadges) dates[b.id] = dates[b.id] ?? today;
    writeJson(store, BADGE_DATES_KEY, dates);
  }
  return { streak, streakUp: before.last !== today, stats, newBadges };
}
