/**
 * Pure helpers for the teacher's progress page: filter saved rounds, group
 * them per class + student + lesson, and export CSV. Student names are typed
 * by the students, so the same child may write "Minh Anh" and "minh anh ":
 * names are compared case- and space-insensitively.
 */
export interface ResultLike {
  wordSetId: string;
  classId?: string | null;
  studentName: string;
  points: number;
  cleared: number;
  misses: number;
  completed: boolean;
  missedWordIds?: (string | null)[] | null;
  createdAt?: string | null;
}

export interface ProgressFilters {
  /** a class id, NO_CLASS for rounds saved without a code, or null for all */
  classId?: string | null;
  wordSetId?: string | null;
  /** YYYY-MM-DD, local days, both inclusive */
  from?: string | null;
  to?: string | null;
}

export const NO_CLASS = '__none__';

export function studentKey(name: string): string {
  return name.normalize('NFC').replace(/\s+/g, ' ').trim().toLocaleLowerCase('vi');
}

function dayStart(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y!, m! - 1, d!).getTime();
}

export function filterResults<R extends ResultLike>(rows: readonly R[], f: ProgressFilters): R[] {
  const from = f.from ? dayStart(f.from) : -Infinity;
  const to = f.to ? dayStart(f.to) + 24 * 3600 * 1000 : Infinity;
  return rows.filter((r) => {
    if (f.classId === NO_CLASS ? r.classId : f.classId && r.classId !== f.classId) return false;
    if (f.wordSetId && r.wordSetId !== f.wordSetId) return false;
    const t = r.createdAt ? Date.parse(r.createdAt) : NaN;
    if ((f.from || f.to) && !(t >= from && t < to)) return false;
    return true;
  });
}

export interface ProgressCell {
  key: string;
  classId: string | null;
  /** the most recent spelling the student used */
  student: string;
  wordSetId: string;
  plays: number;
  completedPlays: number;
  bestPoints: number;
  /** misses / (misses + words cleared), 0–1 */
  missRate: number;
  lastPlayed: string | null;
  /** word id → rounds in which it was missed */
  missedCounts: Map<string, number>;
}

export function aggregate(rows: readonly ResultLike[]): ProgressCell[] {
  const cells = new Map<string, ProgressCell & { _misses: number; _cleared: number }>();
  const byTime = [...rows].sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
  for (const r of byTime) {
    const key = `${r.classId ?? NO_CLASS}|${studentKey(r.studentName)}|${r.wordSetId}`;
    let c = cells.get(key);
    if (!c) {
      c = { key, classId: r.classId ?? null, student: '', wordSetId: r.wordSetId, plays: 0, completedPlays: 0, bestPoints: 0, missRate: 0, lastPlayed: null, missedCounts: new Map(), _misses: 0, _cleared: 0 };
      cells.set(key, c);
    }
    c.student = r.studentName.replace(/\s+/g, ' ').trim();
    c.plays += 1;
    if (r.completed) c.completedPlays += 1;
    c.bestPoints = Math.max(c.bestPoints, r.points);
    c._misses += r.misses;
    c._cleared += r.cleared;
    c.lastPlayed = r.createdAt ?? c.lastPlayed;
    for (const id of new Set(r.missedWordIds ?? [])) if (id) c.missedCounts.set(id, (c.missedCounts.get(id) ?? 0) + 1);
  }
  return [...cells.values()].map(({ _misses, _cleared, ...c }) => ({
    ...c,
    missRate: _misses + _cleared ? _misses / (_misses + _cleared) : 0,
  }));
}

/** The n words missed in the most rounds (ties: the order they were first missed). */
export function topMissed(cell: ProgressCell, n = 5): Array<[string, number]> {
  return [...cell.missedCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
}

function csvField(v: string | number): string {
  const s = String(v);
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export interface CsvNames {
  className: (classId: string | null) => string;
  lessonTitle: (wordSetId: string) => string;
  wordTerm: (wordId: string) => string;
}

/** CSV for Excel/Sheets: UTF-8 with BOM (so Vietnamese shows right), CRLF lines. */
export function toCsv(cells: readonly ProgressCell[], names: CsvNames): string {
  const header = ['Lớp', 'Học sinh (tự ghi)', 'Bài', 'Số lượt', 'Lượt hoàn thành', 'Điểm cao nhất', 'Tỉ lệ trượt (%)', 'Lần chơi gần nhất', 'Từ hay trượt'];
  const lines = cells.map((c) =>
    [
      names.className(c.classId),
      c.student,
      names.lessonTitle(c.wordSetId),
      c.plays,
      c.completedPlays,
      c.bestPoints,
      Math.round(c.missRate * 100),
      c.lastPlayed ?? '',
      topMissed(c)
        .map(([id, n]) => `${names.wordTerm(id)} (${n})`)
        .join(', '),
    ]
      .map(csvField)
      .join(','),
  );
  return '\uFEFF' + [header.map(csvField).join(','), ...lines].join('\r\n') + '\r\n';
}

// ---------- chart data ----------

/** Rounds played per local day, for the `days` days ending on `endDay` (YYYY-MM-DD), oldest first. */
export function dailyCounts(rows: readonly { createdAt?: string | null }[], endDay: string, days = 14): Array<{ day: string; count: number }> {
  const [y, m, d] = endDay.split('-').map(Number);
  const out: Array<{ day: string; count: number }> = [];
  const idx = new Map<string, number>();
  for (let i = days - 1; i >= 0; i--) {
    const dt = new Date(y!, m! - 1, d! - i);
    const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    idx.set(key, out.length);
    out.push({ day: key, count: 0 });
  }
  for (const r of rows) {
    if (!r.createdAt) continue;
    const dt = new Date(r.createdAt);
    const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    const i = idx.get(key);
    if (i !== undefined) out[i]!.count++;
  }
  return out;
}

/** Words missed in the most rounds across `rows` (a word counts once per round). */
export function missedTotals(rows: readonly { missedWordIds?: (string | null)[] | null }[], n = 8): Array<[string, number]> {
  const counts = new Map<string, number>();
  for (const r of rows) for (const id of new Set(r.missedWordIds ?? [])) if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n);
}

/** One cell's rounds (same class, student, lesson), oldest first: its points over time. */
export function roundsOfCell<R extends ResultLike>(rows: readonly R[], cell: Pick<ProgressCell, 'classId' | 'student' | 'wordSetId'>): R[] {
  const k = studentKey(cell.student);
  return rows
    .filter((r) => (r.classId ?? null) === (cell.classId ?? null) && r.wordSetId === cell.wordSetId && studentKey(r.studentName) === k)
    .sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
}
