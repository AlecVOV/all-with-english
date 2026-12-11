/**
 * Daily streak, lifetime stats and badges, kept in this browser only (no AWS).
 * Every finished activity calls recordActivity(), which updates the streak and
 * stats and returns the badges it unlocked.
 */
import { addDays, dayKey, readJson, writeJson, type Store } from './localStore';

const STREAK_KEY = 'wordrain:streak';
const STATS_KEY = 'wordrain:stats';
const BADGES_KEY = 'wordrain:badges';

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
    }
  | { kind: 'match' }
  | { kind: 'spell'; score: number; total: number }
  | { kind: 'review'; cards: number };

export interface Badge {
  id: string;
  name: string;
  desc: string;
  /** palette color of the medal */
  tone: 'yellow' | 'cyan' | 'lime' | 'orange' | 'red';
  test: (s: Stats, streak: Streak) => boolean;
}

export const BADGES: readonly Badge[] = [
  { id: 'first-clear', name: 'Khởi động', desc: 'Hạ hết từ của một bài', tone: 'lime', test: (s) => s.roundsCleared >= 1 },
  { id: 'words-100', name: '100 từ', desc: 'Gõ đúng tổng cộng 100 từ', tone: 'cyan', test: (s) => s.wordsCleared >= 100 },
  { id: 'words-500', name: '500 từ', desc: 'Gõ đúng tổng cộng 500 từ', tone: 'yellow', test: (s) => s.wordsCleared >= 500 },
  { id: 'combo-10', name: 'Combo x3', desc: 'Đúng 10 từ liên tiếp', tone: 'orange', test: (s) => s.bestCombo >= 10 },
  { id: 'combo-20', name: 'Bất bại', desc: 'Đúng 20 từ liên tiếp', tone: 'red', test: (s) => s.bestCombo >= 20 },
  { id: 'boss-1', name: 'Diệt boss', desc: 'Hạ boss lần đầu', tone: 'red', test: (s) => s.bossesDefeated >= 1 },
  { id: 'boss-10', name: 'Thợ săn boss', desc: 'Hạ boss 10 lần', tone: 'yellow', test: (s) => s.bossesDefeated >= 10 },
  { id: 'flawless', name: 'Không trượt', desc: 'Xong một bài mà không để từ nào chạm đất', tone: 'cyan', test: (s) => s.flawlessRounds >= 1 },
  { id: 'survivor', name: 'Sống sót', desc: 'Xong một bài ở chế độ 3 mạng', tone: 'orange', test: (s) => s.livesCleared >= 1 },
  { id: 'ears', name: 'Tai thính', desc: 'Xong 3 bài ở chế độ Nghe chép', tone: 'cyan', test: (s) => s.listenCleared >= 3 },
  { id: 'memory', name: 'Trí nhớ tốt', desc: 'Ghép xong một bàn Ghép cặp', tone: 'lime', test: (s) => s.matchesDone >= 1 },
  { id: 'speller', name: 'Chính tả 10/10', desc: 'Điền chữ đúng hết một lượt', tone: 'yellow', test: (s) => s.perfectSpells >= 1 },
  { id: 'reviewer', name: 'Chăm ôn', desc: 'Ôn 50 thẻ ở mục "Ôn hôm nay"', tone: 'lime', test: (s) => s.cardsReviewed >= 50 },
  { id: 'streak-3', name: 'Lửa nhỏ', desc: 'Học 3 ngày liên tiếp', tone: 'orange', test: (_s, k) => k.best >= 3 },
  { id: 'streak-7', name: 'Lửa lớn', desc: 'Học 7 ngày liên tiếp', tone: 'red', test: (_s, k) => k.best >= 7 },
];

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
  return { ...EMPTY_STATS, ...readJson<Partial<Stats>>(store, STATS_KEY, {}) };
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

function nextStats(s: Stats, a: Activity, newDay: boolean): Stats {
  const n = { ...s, daysPlayed: s.daysPlayed + (newDay ? 1 : 0) };
  if (a.kind === 'round') {
    n.wordsCleared += a.cleared;
    n.bestCombo = Math.max(n.bestCombo, a.maxCombo);
    if (a.bossWon) n.bossesDefeated++;
    if (a.completed) {
      n.roundsCleared++;
      if (a.misses === 0) n.flawlessRounds++;
      if (a.rule === 'lives') n.livesCleared++;
      if (a.style === 'listen') n.listenCleared++;
    }
  } else if (a.kind === 'match') n.matchesDone++;
  else if (a.kind === 'spell') {
    if (a.total > 0 && a.score === a.total) n.perfectSpells++;
  } else n.cardsReviewed += a.cards;
  return n;
}

export interface ActivityOutcome {
  streak: Streak;
  /** the streak went up today with this activity */
  streakUp: boolean;
  stats: Stats;
  newBadges: Badge[];
}

export function recordActivity(store: Store | null, a: Activity, today: string = dayKey()): ActivityOutcome {
  const before = loadStreak(store);
  const streak = nextStreak(before, today);
  const stats = nextStats(loadStats(store), a, before.last !== today);
  const unlocked = new Set(loadUnlocked(store));
  const newBadges = BADGES.filter((b) => !unlocked.has(b.id) && b.test(stats, streak));
  writeJson(store, STREAK_KEY, streak);
  writeJson(store, STATS_KEY, stats);
  if (newBadges.length) writeJson(store, BADGES_KEY, [...unlocked, ...newBadges.map((b) => b.id)]);
  return { streak, streakUp: before.last !== today, stats, newBadges };
}
