import { describe, expect, it } from 'vitest';
import { assignmentStatus, BOARD_SIZE, dueLabel, leaderboardOf, loadCleared, markCleared, parseBoard, sameBoard } from '../app/utils/classroom';
import { dailyCounts, missedTotals, roundsOfCell } from '../app/utils/progress';

const now = new Date(2026, 11, 11, 15, 0);
const at = (daysAgo: number) => new Date(2026, 11, 11 - daysAgo, 9, 0).toISOString();
const row = (studentName: string, points: number, daysAgo = 0, extra: Partial<{ classId: string; wordSetId: string; completed: boolean }> = {}) => ({
  classId: 'c1',
  wordSetId: 'L1',
  completed: true,
  studentName,
  points,
  createdAt: at(daysAgo),
  ...extra,
});

describe('leaderboardOf', () => {
  it('sums the last 7 days per student, best first', () => {
    const board = leaderboardOf(
      [row('An', 10), row('an ', 5, 2), row('Bình', 12), row('Chi', 50, 7), row('Dũng', 3, 0, { classId: 'c2' })],
      'c1',
      now,
    );
    expect(board).toEqual([
      { name: 'An', points: 15, rounds: 2 },
      { name: 'Bình', points: 12, rounds: 1 },
    ]);
  });

  it('keeps 10 at most and breaks ties by fewer rounds', () => {
    const rows = Array.from({ length: 15 }, (_, i) => row(`S${i}`, 10 + i));
    expect(leaderboardOf(rows, 'c1', now)).toHaveLength(BOARD_SIZE);
    const tie = leaderboardOf([row('A', 5), row('A', 5), row('B', 10)], 'c1', now);
    expect(tie.map((r) => r.name)).toEqual(['B', 'A']);
  });

  it('round-trips through the stored JSON', () => {
    const b = leaderboardOf([row('An', 10)], 'c1', now);
    expect(parseBoard(JSON.stringify(b))).toEqual(b);
    expect(parseBoard(b)).toEqual(b);
    expect(parseBoard('oops')).toEqual([]);
    expect(parseBoard([{ name: 1 }])).toEqual([]);
    expect(sameBoard(b, parseBoard(JSON.stringify(b)))).toBe(true);
    expect(sameBoard(b, [])).toBe(false);
  });
});

describe('assignmentStatus', () => {
  const a = { classId: 'c1', wordSetId: 'L1', createdAt: at(3) };

  it('splits the class into done, started and not yet', () => {
    const s = assignmentStatus(a, [
      row('An', 10, 1),
      row('Bình', 4, 1, { completed: false }),
      row('Chi', 9, 5), // before it was given
      row('Dũng', 9, 1, { wordSetId: 'L2' }),
      row('An', 2, 0, { completed: false }),
      row('Em', 9, 1, { classId: 'c2' }),
    ]);
    expect(s).toEqual({ done: ['An'], started: ['Bình'], notYet: ['Chi', 'Dũng'] });
  });
});

describe('dueLabel', () => {
  it('counts days to or past the due date', () => {
    expect(dueLabel('2026-12-11', '2026-12-11')).toEqual({ text: 'Hạn hôm nay', late: false });
    expect(dueLabel('2026-12-14', '2026-12-11')).toEqual({ text: 'Còn 3 ngày', late: false });
    expect(dueLabel('2026-12-09', '2026-12-11')).toEqual({ text: 'Quá hạn 2 ngày', late: true });
    expect(dueLabel(null)).toBeNull();
  });
});

describe('cleared lessons on this browser', () => {
  it('remembers when each lesson was last cleared', () => {
    const data: Record<string, string> = {};
    const store = { getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => void (data[k] = v) };
    markCleared(store, 'L1', '2026-12-11T01:00:00.000Z');
    markCleared(store, 'L2', '2026-12-11T02:00:00.000Z');
    expect(loadCleared(store)).toEqual({ L1: '2026-12-11T01:00:00.000Z', L2: '2026-12-11T02:00:00.000Z' });
    expect(loadCleared(null)).toEqual({});
  });
});

describe('progress chart data', () => {
  it('counts rounds per day over the last 14 days', () => {
    const rows = [{ createdAt: at(0) }, { createdAt: at(0) }, { createdAt: at(2) }, { createdAt: at(20) }, { createdAt: null }];
    const days = dailyCounts(rows, '2026-12-11');
    expect(days).toHaveLength(14);
    expect(days[0]!.day).toBe('2026-11-28');
    expect(days.at(-1)).toEqual({ day: '2026-12-11', count: 2 });
    expect(days.at(-3)).toEqual({ day: '2026-12-09', count: 1 });
    expect(days.reduce((s, d) => s + d.count, 0)).toBe(3);
  });

  it('ranks the words missed in the most rounds', () => {
    const rows = [{ missedWordIds: ['a', 'b', 'a'] }, { missedWordIds: ['a'] }, { missedWordIds: null }, { missedWordIds: ['c', null] }];
    expect(missedTotals(rows)).toEqual([
      ['a', 2],
      ['b', 1],
      ['c', 1],
    ]);
    expect(missedTotals(rows, 1)).toEqual([['a', 2]]);
  });

  it('lists one cell\'s rounds oldest first', () => {
    const rows = [row('An', 3, 1), row('an', 7, 0), row('An', 9, 2, { wordSetId: 'L2' }), row('Bình', 1, 0)];
    expect(roundsOfCell(rows, { classId: 'c1', student: 'An', wordSetId: 'L1' }).map((r) => r.points)).toEqual([3, 7]);
  });
});

describe('classSummaries (teacher profile)', () => {
  it('counts distinct students and given lessons per class', async () => {
    const { classSummaries } = await import('../app/utils/classroom');
    const out = classSummaries(
      [{ id: 'c1', name: '9A1', code: 'AAAAAA' }, { id: 'c2', name: '9A2', code: 'BBBBBB' }],
      [{ classId: 'c1' }, { classId: 'c1' }, { classId: 'c2' }],
      [
        { classId: 'c1', studentName: 'Lan' },
        { classId: 'c1', studentName: ' lan ' },
        { classId: 'c1', studentName: 'Minh' },
        { classId: null, studentName: 'X' },
      ],
    );
    expect(out).toEqual([
      { id: 'c1', name: '9A1', code: 'AAAAAA', students: 2, assignments: 2 },
      { id: 'c2', name: '9A2', code: 'BBBBBB', students: 0, assignments: 1 },
    ]);
  });
});
