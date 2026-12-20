import { describe, expect, it } from 'vitest';
import { parseProfile } from '../app/utils/profile';
import {
  accountDocument,
  applyProgress,
  collectProgress,
  fitProgress,
  isProgressKey,
  localSettingsAt,
  mergeProgress,
  parseProgress,
  progressBytes,
  PROGRESS_MAX_BYTES,
  sameProgress,
  settingsFingerprint,
  SYNC_META_KEY,
  type Progress,
} from '../app/utils/progressSync';
import { recordActivity } from '../app/utils/achievements';
import { makeBackup } from '../app/utils/backup';

const NOW = new Date('2026-12-16T10:00:00.000Z');
const prog = (data: Record<string, unknown>, settingsAt: string | null = null): Progress => ({
  v: 3,
  savedAt: '2026-12-15T00:00:00.000Z',
  settingsAt,
  data: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)])),
});
const get = (p: Progress, k: string) => JSON.parse(p.data[k]!);

function keyStore(seed: Record<string, string> = {}) {
  const data = new Map(Object.entries(seed));
  return {
    data,
    get length() {
      return data.size;
    },
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

describe('mergeProgress: two devices, nothing lost', () => {
  it('badges: the union, each with the earliest day it was earned', () => {
    const a = prog({ 'wordrain:badges': ['first', 'streak3'], 'wordrain:badge-dates': { first: '2026-12-01', streak3: '2026-12-10' } });
    const b = prog({ 'wordrain:badges': ['first', 'boss'], 'wordrain:badge-dates': { first: '2026-11-20', boss: '2026-12-12' } });
    const m = mergeProgress(a, b, NOW);
    expect(get(m, 'wordrain:badges')).toEqual(['boss', 'first', 'streak3']);
    expect(get(m, 'wordrain:badge-dates')).toEqual({ first: '2026-11-20', streak3: '2026-12-10', boss: '2026-12-12' });
  });

  it('streak: runs that do not touch: the latest day played wins; the same day, the longer count; best is the larger', () => {
    const a = prog({ 'wordrain:streak': { last: '2026-12-16', count: 2, best: 9 } });
    // (2026-12-20) was last 15/12 count 7: that run overlaps a's [15/12, 16/12], and is now joined (see "streak runs" below)
    const b = prog({ 'wordrain:streak': { last: '2026-12-13', count: 7, best: 7 } });
    expect(get(mergeProgress(a, b, NOW), 'wordrain:streak')).toEqual({ last: '2026-12-16', count: 2, best: 9 });
    const c = prog({ 'wordrain:streak': { last: '2026-12-16', count: 5, best: 5 } });
    expect(get(mergeProgress(a, c, NOW), 'wordrain:streak')).toEqual({ last: '2026-12-16', count: 5, best: 9 });
    expect(get(mergeProgress(c, a, NOW), 'wordrain:streak')).toEqual({ last: '2026-12-16', count: 5, best: 9 });
  });

  describe('streak runs (2026-12-20): each streak is the days [last − count + 1, last]', () => {
    const streak = (x: unknown, y: unknown) => {
      const ab = get(mergeProgress(prog({ 'wordrain:streak': x }), prog({ 'wordrain:streak': y }), NOW), 'wordrain:streak');
      const ba = get(mergeProgress(prog({ 'wordrain:streak': y }), prog({ 'wordrain:streak': x }), NOW), 'wordrain:streak');
      expect(ab).toEqual(ba); // whichever device merges
      return ab;
    };

    it('touching: 5 days on the old phone up to 19/12 + 1 day on the new phone on 20/12 = 6', () => {
      expect(streak({ last: '2026-12-19', count: 5, best: 5 }, { last: '2026-12-20', count: 1, best: 1 })).toEqual({ last: '2026-12-20', count: 6, best: 6 });
    });

    it('overlapping: from the earliest start to the latest day', () => {
      // [10/12, 16/12] and [14/12, 18/12] → [10/12, 18/12]
      expect(streak({ last: '2026-12-16', count: 7, best: 7 }, { last: '2026-12-18', count: 5, best: 12 })).toEqual({ last: '2026-12-18', count: 9, best: 12 });
      // one inside the other
      expect(streak({ last: '2026-12-18', count: 10, best: 10 }, { last: '2026-12-15', count: 2, best: 2 })).toEqual({ last: '2026-12-18', count: 10, best: 10 });
      // across a month end
      expect(streak({ last: '2026-11-30', count: 3, best: 3 }, { last: '2026-12-02', count: 2, best: 2 })).toEqual({ last: '2026-12-02', count: 5, best: 5 });
    });

    it('a day missing between them (2 days apart): not joined, the latest day played wins', () => {
      expect(streak({ last: '2026-12-17', count: 5, best: 5 }, { last: '2026-12-19', count: 1, best: 1 })).toEqual({ last: '2026-12-19', count: 1, best: 5 });
    });

    it('the same day: the longer count', () => {
      expect(streak({ last: '2026-12-20', count: 3, best: 4 }, { last: '2026-12-20', count: 6, best: 6 })).toEqual({ last: '2026-12-20', count: 6, best: 6 });
    });

    it('one side empty: the other one', () => {
      expect(get(mergeProgress(prog({}), prog({ 'wordrain:streak': { last: '2026-12-19', count: 5, best: 5 } }), NOW), 'wordrain:streak')).toEqual({ last: '2026-12-19', count: 5, best: 5 });
      expect(streak({ last: '2026-12-19', count: 5, best: 5 }, { last: '', count: 0, best: 0 })).toEqual({ last: '2026-12-19', count: 5, best: 5 });
    });

    it('broken data: a side with no real day or no count is no run; nothing throws', () => {
      expect(streak({ last: '2026-12-19', count: 5, best: 5 }, { last: '2026-13-45', count: 9, best: 9 })).toEqual({ last: '2026-12-19', count: 5, best: 9 });
      expect(streak({ last: '2026-12-19', count: 5, best: 5 }, { last: '2026-12-20', count: 'x', best: 2 })).toEqual({ last: '2026-12-19', count: 5, best: 5 });
      expect(streak({ last: '2026-12-19', count: 5, best: 5 }, { last: '2026-12-20', count: -3 })).toEqual({ last: '2026-12-19', count: 5, best: 5 });
      expect(streak({ last: '2026-12-19', count: 5, best: 5 }, 'garbage')).toEqual({ last: '2026-12-19', count: 5, best: 5 });
      expect(() => streak({ last: 7, count: null }, { last: 'x', count: 2.5 })).not.toThrow();
    });
  });

  it('stats: every counter the larger (never added), lists united', () => {
    const a = prog({ 'wordrain:stats': { wordsCleared: 120, roundsCleared: 3, lessonIds: ['l1', 'l2'], bossKinds: ['slime'] } });
    const b = prog({ 'wordrain:stats': { wordsCleared: 80, roundsCleared: 9, lessonIds: ['l2', 'l3'], chainBest: 12 } });
    expect(get(mergeProgress(a, b, NOW), 'wordrain:stats')).toEqual({ wordsCleared: 120, roundsCleared: 9, lessonIds: ['l1', 'l2', 'l3'], bossKinds: ['slime'], chainBest: 12 });
    // the same text whichever device merges: no rewriting back and forth
    expect(mergeProgress(a, b, NOW).data['wordrain:stats']).toBe(mergeProgress(b, a, NOW).data['wordrain:stats']);
  });

  it('spaced repetition: per word, the latest review wins', () => {
    // apple: a reviewed it on 12-14 (box 3 → due 12-17), b on 12-10 (box 4 → due 12-17): a is newer
    const a = prog({ 'wordrain:srs:l1': { apple: { box: 3, due: '2026-12-17' }, pear: { box: 1, due: '2026-12-01' } } });
    const b = prog({ 'wordrain:srs:l1': { apple: { box: 4, due: '2026-12-17' }, pear: { box: 2, due: '2026-12-16' }, kiwi: { box: 1, due: '2026-12-02' } } });
    expect(get(mergeProgress(a, b, NOW), 'wordrain:srs:l1')).toEqual({
      apple: { box: 3, due: '2026-12-17' },
      pear: { box: 2, due: '2026-12-16' },
      kiwi: { box: 1, due: '2026-12-02' },
    });
  });

  it('recent rounds: united by time and lesson, newest first, 50 kept', () => {
    const round = (at: string, id = 'l1') => ({ at, wordSetId: id, title: 't', points: 1 });
    const a = prog({ 'wordrain:history': [round('2026-12-16T09:00:00Z'), round('2026-12-14T09:00:00Z')] });
    const b = prog({ 'wordrain:history': [round('2026-12-15T09:00:00Z'), round('2026-12-14T09:00:00Z')] });
    expect(get(mergeProgress(a, b, NOW), 'wordrain:history').map((e: { at: string }) => e.at)).toEqual(['2026-12-16T09:00:00Z', '2026-12-15T09:00:00Z', '2026-12-14T09:00:00Z']);
    const many = (from: number) => Array.from({ length: 40 }, (_, i) => round(`2026-11-${String(from + (i % 20)).padStart(2, '0')}T0${i % 10}:00:00Z`, `l${i}`));
    expect(get(mergeProgress(prog({ 'wordrain:history': many(1) }), prog({ 'wordrain:history': many(5) }), NOW), 'wordrain:history')).toHaveLength(50);
  });

  it('records: the higher score per variant, the fewest moves in Ghép cặp; cleared lessons: the latest time', () => {
    const a = prog({ 'wordrain:best:l1': { fast: 90, slow: 10 }, 'wordrain:match:l1': '14', 'wordrain:cleared': { l1: '2026-12-01T00:00:00Z' } });
    const b = prog({ 'wordrain:best:l1': { fast: 50, turbo: 70 }, 'wordrain:match:l1': '11', 'wordrain:cleared': { l1: '2026-12-09T00:00:00Z', l2: '2026-12-02T00:00:00Z' } });
    const m = mergeProgress(a, b, NOW);
    expect(get(m, 'wordrain:best:l1')).toEqual({ fast: 90, slow: 10, turbo: 70 });
    expect(m.data['wordrain:match:l1']).toBe('11');
    expect(get(m, 'wordrain:cleared')).toEqual({ l1: '2026-12-09T00:00:00Z', l2: '2026-12-02T00:00:00Z' });
  });

  it('settings and theme: the side changed last; the other side’s values never mix in', () => {
    const a = prog({ 'wordrain:theme': 'noel', 'wordrain:sound': 'off' }, '2026-12-16T08:00:00Z');
    const b = prog({ 'wordrain:theme': 'summer', 'wordrain:sound': 'on', 'wordrain:music': 'off' }, '2026-12-10T08:00:00Z');
    const m = mergeProgress(a, b, NOW);
    expect(m.data['wordrain:theme']).toBe('noel');
    expect(m.data['wordrain:sound']).toBe('off');
    expect(m.data['wordrain:music']).toBe('off'); // only one side has it
    expect(m.settingsAt).toBe('2026-12-16T08:00:00Z');
    expect(mergeProgress(b, a, NOW).data['wordrain:theme']).toBe('noel');
  });

  it('a tie (no dates either side) goes to the account, so two devices settle on one value', () => {
    const a = prog({ 'wordrain:theme': 'noel', 'wordrain:student': { v: 2, name: 'An', classes: [] } });
    const b = prog({ 'wordrain:theme': 'tet', 'wordrain:student': { v: 2, name: 'Bình', classes: [] } });
    const m = mergeProgress(a, b, NOW);
    expect(m.data['wordrain:theme']).toBe('tet');
    expect(get(m, 'wordrain:student').name).toBe('Bình');
  });

  it('a device that never synced takes the account’s settings', () => {
    const fresh = prog({ 'wordrain:theme': 'arcade' }, null);
    const account = prog({ 'wordrain:theme': 'tet' }, '2026-12-01T00:00:00Z');
    expect(mergeProgress(fresh, account, NOW).data['wordrain:theme']).toBe('tet');
  });

  it('profile: classes united, name and avatar from the side changed last', () => {
    const cls = (classId: string, joinedAt: string) => ({ code: classId.toUpperCase(), classId, className: classId, teacher: 't', joinedAt });
    const a = prog({ 'wordrain:student': { v: 2, name: 'Lan', avatar: { kind: 'cat', color: 'red' }, classes: [cls('c1', '2026-12-05')], activeClassId: 'c1' } }, '2026-12-16T00:00:00Z');
    const b = prog({ 'wordrain:student': { v: 2, name: 'Lan Anh', avatar: { kind: 'dog', color: 'blue' }, classes: [cls('c1', '2026-12-01'), cls('c2', '2026-12-02')], activeClassId: 'c2' } }, '2026-12-01T00:00:00Z');
    const p = get(mergeProgress(a, b, NOW), 'wordrain:student');
    expect(p.name).toBe('Lan');
    expect(p.avatar.kind).toBe('cat');
    expect(p.classes.map((c: { classId: string }) => c.classId)).toEqual(['c1', 'c2']);
    expect(p.classes[0].joinedAt).toBe('2026-12-01');
    expect(p.activeClassId).toBe('c1');
  });

  it('keeps a readable side when the other is damaged, and keys only one side has', () => {
    const a = prog({ 'wordrain:stats': '{broken', 'wordrain:srs:l9': { x: { box: 1, due: '2026-12-01' } } });
    const b = prog({ 'wordrain:stats': { wordsCleared: 5 } });
    const m = mergeProgress(a, b, NOW);
    expect(get(m, 'wordrain:stats')).toEqual({ wordsCleared: 5 });
    expect(get(m, 'wordrain:srs:l9')).toEqual({ x: { box: 1, due: '2026-12-01' } });
  });

  it('is the same whichever device merges (apart from settings ties)', () => {
    const a = prog({ 'wordrain:badges': ['a'], 'wordrain:streak': { last: '2026-12-16', count: 1, best: 4 }, 'wordrain:stats': { wordsCleared: 3 } }, '2026-12-16T00:00:00Z');
    const b = prog({ 'wordrain:badges': ['b'], 'wordrain:streak': { last: '2026-12-15', count: 3, best: 3 }, 'wordrain:stats': { wordsCleared: 9 } }, '2026-12-01T00:00:00Z');
    const ab = mergeProgress(a, b, NOW);
    const ba = mergeProgress(b, a, NOW);
    expect(get(ab, 'wordrain:streak')).toEqual(get(ba, 'wordrain:streak'));
    expect(get(ab, 'wordrain:stats')).toEqual(get(ba, 'wordrain:stats'));
    expect(ab.data['wordrain:badges']).toBe(ba.data['wordrain:badges']);
    // merging again changes nothing
    expect(sameProgress(mergeProgress(ab, ab, NOW), ab)).toBe(true);
  });

  it('nothing on the account yet: this device as it is', () => {
    const a = prog({ 'wordrain:badges': ['a'] });
    expect(mergeProgress(a, null, NOW).data).toEqual(a.data);
  });
});

describe('the account document', () => {
  it('reads v3, and the round-8 profile (v2) as a document holding only the profile', () => {
    const v3 = prog({ 'wordrain:badges': ['a'] });
    expect(parseProgress(JSON.stringify(v3))).toEqual({ ok: true, progress: v3 });
    const old = parseProgress({ v: 2, name: 'Lan', avatar: { kind: 'cat', color: 'red' }, classes: [] });
    expect(old.ok && old.progress?.data['wordrain:student']).toContain('"name":"Lan"');
    expect(old.ok && Object.keys(old.progress!.data)).toEqual(['wordrain:student']);
    expect(parseProgress(null)).toEqual({ ok: true, progress: null });
  });

  it('an app still on round 9 reads the v3 document as the right profile (not an empty one)', () => {
    const student = { v: 2, name: 'Lan', avatar: { kind: 'cat', color: 'red' }, classes: [{ code: 'ABC123', classId: 'c1', className: '9A', teacher: 't', joinedAt: '2026-12-01' }], activeClassId: 'c1' };
    const doc = accountDocument(prog({ 'wordrain:student': student, 'wordrain:badges': ['a'] }));
    expect(parseProfile(JSON.parse(JSON.stringify(doc)))).toEqual(parseProfile(student));
    // and round 10 reads it back as the same progress
    const back = parseProgress(JSON.stringify(doc));
    expect(back.ok && back.progress?.data).toEqual(prog({ 'wordrain:student': student, 'wordrain:badges': ['a'] }).data);
  });

  it('leaves alone a document from a newer app, or a broken one', () => {
    expect(parseProgress({ v: 4, data: {} })).toEqual({ ok: false, error: 'newer' });
    expect(parseProgress('{oops')).toEqual({ ok: false, error: 'broken' });
  });

  it('never carries keys that are not the app’s, caches, or this device’s sync notes', () => {
    const store = keyStore({
      'wordrain:badges': '["a"]',
      'wordrain:dict:v2': '{}',
      'wordrain:dict-check': '{}',
      'wordrain:offline:list': '[]',
      'wordrain:folders': '[]',
      [SYNC_META_KEY]: '{}',
      'CognitoIdentityServiceProvider.x.idToken': 'secret',
      other: '1',
    });
    expect(Object.keys(collectProgress(store, null, NOW).data)).toEqual(['wordrain:badges']);
    const doc = parseProgress({ v: 3, data: { 'wordrain:badges': '["a"]', 'CognitoIdentityServiceProvider.x.idToken': 'x', 'wordrain:dict:v2': '{}' } });
    expect(doc.ok && Object.keys(doc.progress!.data)).toEqual(['wordrain:badges']);
    expect(isProgressKey(SYNC_META_KEY)).toBe(false);
    expect(Object.keys(makeBackup(store).data)).toEqual(['wordrain:badges']); // the backup file skips the sync notes too
  });

  it('writes only what changed on this device', () => {
    const store = keyStore({ 'wordrain:badges': '["a"]', 'wordrain:theme': 'noel' });
    const changed = applyProgress(store, prog({ 'wordrain:badges': '["a","b"]', 'wordrain:theme': 'noel', 'wordrain:streak': { last: '2026-12-16', count: 1, best: 1 } }));
    expect(changed.sort()).toEqual(['wordrain:badges', 'wordrain:streak']);
    expect(store.data.get('wordrain:badges')).toBe('["a","b"]');
  });
});

describe('size limit (100 KB, the same count as the guard)', () => {
  it('counts non-ASCII characters as 3 bytes', () => {
    expect(progressBytes('abc')).toBe(3);
    expect(progressBytes('ăn')).toBe(4);
  });

  it('drops the oldest rounds first to fit', () => {
    const rounds = Array.from({ length: 50 }, (_, i) => ({ at: `2026-12-${String(1 + (i % 28)).padStart(2, '0')}`, wordSetId: `l${i}`, title: 'ă'.repeat(800) }));
    const p = prog({ 'wordrain:history': rounds, 'wordrain:badges': ['a'] });
    expect(progressBytes(JSON.stringify(p))).toBeGreaterThan(PROGRESS_MAX_BYTES);
    const fit = fitProgress(p)!;
    expect(progressBytes(JSON.stringify(fit))).toBeLessThanOrEqual(PROGRESS_MAX_BYTES);
    expect(get(fit, 'wordrain:history')[0]).toEqual(rounds[0]);
    expect(get(fit, 'wordrain:badges')).toEqual(['a']);
  });

  it('gives up (null) when it cannot fit without the rounds', () => {
    expect(fitProgress(prog({ 'wordrain:srs:l1': { x: 'y'.repeat(120_000) } }))).toBeNull();
  });
});

describe('when did this device change its settings?', () => {
  it('never synced: unknown (null); changed since the last sync: now; else the noted time', () => {
    const store = keyStore({ 'wordrain:theme': 'noel' });
    expect(localSettingsAt(store, NOW)).toBeNull();
    store.setItem(SYNC_META_KEY, JSON.stringify({ settings: settingsFingerprint(store), settingsAt: '2026-12-01T00:00:00Z', syncedAt: '2026-12-01T00:00:00Z' }));
    expect(localSettingsAt(store, NOW)).toBe('2026-12-01T00:00:00Z');
    store.setItem('wordrain:theme', 'tet');
    expect(localSettingsAt(store, NOW)).toBe(NOW.toISOString());
  });

  it('a new name counts as a change, a new class does not', () => {
    const store = keyStore({ 'wordrain:student': JSON.stringify({ v: 2, name: 'Lan', classes: [] }) });
    const before = settingsFingerprint(store);
    store.setItem('wordrain:student', JSON.stringify({ v: 2, name: 'Lan', classes: [{ classId: 'c1' }] }));
    expect(settingsFingerprint(store)).toBe(before);
    store.setItem('wordrain:student', JSON.stringify({ v: 2, name: 'Lan Anh', classes: [] }));
    expect(settingsFingerprint(store)).not.toBe(before);
  });
});

describe('badges remember the day they were earned', () => {
  it('recordActivity writes wordrain:badge-dates for new badges only', () => {
    const store = keyStore();
    const out = recordActivity(store, { kind: 'match' }, '2026-12-16');
    expect(out.newBadges.length).toBeGreaterThan(0);
    const dates = JSON.parse(store.data.get('wordrain:badge-dates')!);
    for (const b of out.newBadges) expect(dates[b.id]).toBe('2026-12-16');
    recordActivity(store, { kind: 'match' }, '2026-12-17');
    const again = JSON.parse(store.data.get('wordrain:badge-dates')!);
    for (const b of out.newBadges) expect(again[b.id]).toBe('2026-12-16');
  });
});
