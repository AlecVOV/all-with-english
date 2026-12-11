import { describe, expect, it } from 'vitest';
import { BADGE_GROUPS, BADGES, badgeTitle, loadStats, loadUnlocked, recordActivity, type Activity } from '../app/utils/achievements';

function memStore() {
  const data: Record<string, string> = {};
  return { data, getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => void (data[k] = v) };
}
const DAY = '2027-07-01'; // no holiday season
const ids = (o: { newBadges: { id: string }[] }) => o.newBadges.map((b) => b.id);

const battle = (over: Partial<Extract<Activity, { kind: 'battle' }>> = {}): Activity => ({
  kind: 'battle',
  rank: 4,
  players: 10,
  correct: 3,
  questions: 10,
  bossDefeated: false,
  finalBlow: false,
  ...over,
});
const chain = (over: Partial<Extract<Activity, { kind: 'chain' }>> = {}): Activity => ({
  kind: 'chain',
  mode: 'cpu',
  difficulty: 'easy',
  won: false,
  chainLength: 4,
  longestWord: 5,
  rareFinish: false,
  ...over,
});

describe('badge list', () => {
  it('has unique ids, a known group and a progress bar for counted badges', () => {
    expect(new Set(BADGES.map((b) => b.id)).size).toBe(BADGES.length);
    for (const b of BADGES) {
      expect(Object.keys(BADGE_GROUPS)).toContain(b.group);
      if (!b.season) expect(b.progress, b.id).toBeDefined();
    }
    expect(BADGES.length).toBeGreaterThanOrEqual(15 + 25);
  });

  it('keeps the round-4 ids (they are stored on students’ devices)', () => {
    for (const id of ['first-clear', 'words-100', 'words-500', 'combo-10', 'combo-20', 'boss-1', 'boss-10', 'flawless', 'survivor', 'ears', 'memory', 'speller', 'reviewer', 'streak-3', 'streak-7']) {
      expect(BADGES.some((b) => b.id === id), id).toBe(true);
    }
  });

  it('rewards nothing about playing late or for hours', () => {
    const text = JSON.stringify(BADGES.map((b) => [b.name, b.desc])).toLowerCase();
    for (const bad of ['khuya', 'đêm', 'nửa đêm', 'liên tục', 'giờ liền']) expect(text).not.toContain(bad);
  });
});

describe('battle badges', () => {
  it('first battle, a win, a perfect battle and the final blow', () => {
    const s = memStore();
    expect(ids(recordActivity(s, battle(), DAY))).toContain('battle-1');
    const o = recordActivity(s, battle({ rank: 1, correct: 10, bossDefeated: true, finalBlow: true, bossKind: 'robot' }), DAY);
    expect(ids(o)).toEqual(expect.arrayContaining(['battle-win', 'battle-perfect', 'battle-final-blow']));
    expect(loadStats(s).bossKinds).toEqual(['robot']);
  });

  it('a win needs at least two players; a final blow needs the boss down', () => {
    const s = memStore();
    const o = recordActivity(s, battle({ rank: 1, players: 1, finalBlow: true }), DAY);
    expect(ids(o)).not.toContain('battle-win');
    expect(ids(o)).not.toContain('battle-final-blow');
  });

  it('top 3 five times, ten battles', () => {
    const s = memStore();
    for (let i = 0; i < 9; i++) recordActivity(s, battle({ rank: (i % 3) + 1 }), DAY);
    expect(loadStats(s).battleTop3).toBe(9);
    expect(loadUnlocked(s)).toContain('battle-top3');
    expect(loadUnlocked(s)).not.toContain('battle-10');
    expect(ids(recordActivity(s, battle(), DAY))).toContain('battle-10');
  });
});

describe('word-chain badges', () => {
  it('chain length, long word, hard win, rare finish, online wins', () => {
    const s = memStore();
    expect(ids(recordActivity(s, chain({ chainLength: 26, longestWord: 11 }), DAY))).toEqual(
      expect.arrayContaining(['chain-10', 'chain-25', 'chain-long']),
    );
    expect(ids(recordActivity(s, chain({ won: true, difficulty: 'hard', rareFinish: true }), DAY))).toEqual(
      expect.arrayContaining(['chain-hard', 'chain-rare']),
    );
    for (let i = 0; i < 4; i++) recordActivity(s, chain({ mode: 'online', won: true }), DAY);
    expect(loadUnlocked(s)).not.toContain('chain-pk-5');
    expect(ids(recordActivity(s, chain({ mode: 'online', won: true }), DAY))).toContain('chain-pk-5');
  });

  it('a hard win against the computer is not an online win', () => {
    const s = memStore();
    recordActivity(s, chain({ won: true, difficulty: 'hard' }), DAY);
    expect(loadStats(s).chainPkWins).toBe(0);
  });
});

describe('variety, collecting and seasons', () => {
  it('"Đa tài" needs every kind of game', () => {
    const s = memStore();
    const kinds: Activity[] = [
      { kind: 'round', cleared: 1, maxCombo: 1, completed: false, misses: 0, rule: 'practice', style: 'type', bossWon: false },
      { kind: 'match' },
      { kind: 'spell', score: 1, total: 10 },
      { kind: 'review', cards: 1 },
      battle(),
    ];
    for (const a of kinds) recordActivity(s, a, DAY);
    expect(loadUnlocked(s)).not.toContain('all-rounder');
    expect(ids(recordActivity(s, chain(), DAY))).toContain('all-rounder');
  });

  it('"Thợ săn trọn bộ" needs all five bosses', () => {
    const s = memStore();
    for (const k of ['storm', 'slime', 'robot', 'ghost']) recordActivity(s, battle({ bossDefeated: true, bossKind: k }), DAY);
    expect(loadUnlocked(s)).not.toContain('boss-collector');
    expect(ids(recordActivity(s, battle({ bossDefeated: true, bossKind: 'dragon' }), DAY))).toContain('boss-collector');
  });

  it('counts different lessons cleared', () => {
    const s = memStore();
    const round = (id: string): Activity => ({ kind: 'round', cleared: 5, maxCombo: 2, completed: true, misses: 1, rule: 'practice', style: 'type', bossWon: false, wordSetId: id });
    for (const id of ['a', 'b', 'a', 'c', 'd']) recordActivity(s, round(id), DAY);
    expect(loadStats(s).lessonIds).toEqual(['a', 'b', 'c', 'd']);
    expect(ids(recordActivity(s, round('e'), DAY))).toContain('lessons-5');
  });

  it('a seasonal badge needs the holiday and its theme, and names the year', () => {
    const s = memStore();
    // Christmas season, but in another theme: nothing
    expect(ids(recordActivity(s, { kind: 'match' }, '2026-12-20', { theme: 'arcade' }))).not.toContain('season-noel');
    const o = recordActivity(s, { kind: 'match' }, '2026-12-20', { theme: 'noel' });
    expect(ids(o)).toContain('season-noel');
    const b = BADGES.find((x) => x.id === 'season-noel')!;
    expect(badgeTitle(b, loadStats(s))).toBe('Giáng sinh 2026');
    // Tết 2027 (6 Feb) in the Tết theme
    expect(ids(recordActivity(s, { kind: 'match' }, '2027-02-01', { theme: 'tet' }))).toContain('season-tet');
  });

  it('"Nhà sưu tầm" after all 11 holiday themes', () => {
    const s = memStore();
    expect(ids(recordActivity(s, { kind: 'match' }, DAY, { themesTried: 10 }))).not.toContain('themes-all');
    expect(ids(recordActivity(s, { kind: 'match' }, DAY, { themesTried: 11 }))).toContain('themes-all');
  });

  it('reads stats saved by round 4 (no arrays yet)', () => {
    const s = memStore();
    s.setItem('wordrain:stats', JSON.stringify({ wordsCleared: 120, roundsCleared: 3 }));
    const st = loadStats(s);
    expect(st.wordsCleared).toBe(120);
    expect(st.lessonIds).toEqual([]);
    expect(st.battlesPlayed).toBe(0);
  });

  it('a locked badge shows how far along it is', () => {
    const s = memStore();
    recordActivity(s, { kind: 'round', cleared: 372, maxCombo: 3, completed: true, misses: 2, rule: 'practice', style: 'type', bossWon: false }, DAY);
    const b = BADGES.find((x) => x.id === 'words-500')!;
    expect(b.progress!(loadStats(s), { last: null, count: 0, best: 0 })).toEqual([372, 500]);
  });
});
