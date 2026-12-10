import { describe, expect, it } from 'vitest';
import { aggregate, filterResults, NO_CLASS, studentKey, toCsv, topMissed, type ResultLike } from '../app/utils/progress';

const r = (over: Partial<ResultLike>): ResultLike => ({
  wordSetId: 'set-1',
  classId: 'c-1',
  studentName: 'Minh Anh',
  points: 5,
  cleared: 5,
  misses: 0,
  completed: true,
  missedWordIds: [],
  createdAt: '2026-12-05T03:00:00.000Z',
  ...over,
});

describe('studentKey', () => {
  it('treats case and spacing variants of a typed name as one student', () => {
    expect(studentKey(' minh   ANH ')).toBe(studentKey('Minh Anh'));
    expect(studentKey('Bảo')).not.toBe(studentKey('Bao'));
  });
});

describe('filterResults', () => {
  const rows = [
    r({ classId: 'c-1', createdAt: new Date(2026, 11, 5, 9).toISOString() }),
    r({ classId: 'c-2', wordSetId: 'set-2', createdAt: new Date(2026, 11, 8, 23, 30).toISOString() }),
    r({ classId: null, createdAt: new Date(2026, 11, 9, 0, 10).toISOString() }),
  ];

  it('keeps everything without filters', () => {
    expect(filterResults(rows, {})).toHaveLength(3);
  });

  it('filters by class, including rounds saved without a class', () => {
    expect(filterResults(rows, { classId: 'c-2' })).toHaveLength(1);
    expect(filterResults(rows, { classId: NO_CLASS })).toEqual([rows[2]]);
  });

  it('filters by lesson', () => {
    expect(filterResults(rows, { wordSetId: 'set-2' })).toEqual([rows[1]]);
  });

  it('treats the date range as whole local days, both ends included', () => {
    expect(filterResults(rows, { from: '2026-12-08', to: '2026-12-08' })).toEqual([rows[1]]);
    expect(filterResults(rows, { from: '2026-12-06' })).toEqual([rows[1], rows[2]]);
    expect(filterResults(rows, { to: '2026-12-05' })).toEqual([rows[0]]);
  });
});

describe('aggregate', () => {
  const rows = [
    r({ studentName: 'Minh Anh', points: 8, cleared: 6, misses: 2, missedWordIds: ['w1', 'w2'], createdAt: '2026-12-05T01:00:00Z' }),
    r({ studentName: 'minh anh ', points: 4, cleared: 4, misses: 4, completed: false, missedWordIds: ['w1', 'w1', 'w3'], createdAt: '2026-12-08T01:00:00Z' }),
    r({ studentName: 'Bảo', points: 6, misses: 0, createdAt: '2026-12-06T01:00:00Z' }),
    r({ studentName: 'Minh Anh', classId: 'c-2', createdAt: '2026-12-07T01:00:00Z' }),
    r({ studentName: 'Minh Anh', wordSetId: 'set-2', createdAt: '2026-12-07T02:00:00Z' }),
  ];
  const cells = aggregate(rows);
  const minh = cells.find((c) => c.classId === 'c-1' && c.wordSetId === 'set-1' && c.student.toLowerCase().startsWith('minh'))!;

  it('groups per class + student + lesson', () => {
    expect(cells).toHaveLength(4);
  });

  it('counts plays, completions, best points and the miss rate', () => {
    expect(minh.plays).toBe(2);
    expect(minh.completedPlays).toBe(1);
    expect(minh.bestPoints).toBe(8);
    expect(minh.missRate).toBeCloseTo(6 / 16);
  });

  it('keeps the latest spelling and date', () => {
    expect(minh.student).toBe('minh anh');
    expect(minh.lastPlayed).toBe('2026-12-08T01:00:00Z');
  });

  it('counts each word once per round in the missed list', () => {
    expect(topMissed(minh)).toEqual([
      ['w1', 2],
      ['w2', 1],
      ['w3', 1],
    ]);
  });

  it('gives a zero miss rate when nothing happened', () => {
    expect(aggregate([r({ cleared: 0, misses: 0 })])[0]!.missRate).toBe(0);
  });
});

describe('toCsv', () => {
  it('writes a UTF-8 BOM, quotes commas and quotes, and names things', () => {
    const cells = aggregate([r({ studentName: 'An, "Bé"', misses: 1, cleared: 3, missedWordIds: ['w1'] })]);
    const csv = toCsv(cells, {
      className: (id) => (id === 'c-1' ? '7A' : '—'),
      lessonTitle: () => 'Unit 1',
      wordTerm: (id) => (id === 'w1' ? 'apple' : id),
    });
    expect(csv.startsWith('\uFEFF')).toBe(true);
    const lines = csv.slice(1).trimEnd().split('\r\n');
    expect(lines[0]).toBe('Lớp,Học sinh (tự ghi),Bài,Số lượt,Lượt hoàn thành,Điểm cao nhất,Tỉ lệ trượt (%),Lần chơi gần nhất,Từ hay trượt');
    expect(lines[1]).toBe('7A,"An, ""Bé""",Unit 1,1,1,5,25,2026-12-05T03:00:00.000Z,apple (1)');
  });
});
