/**
 * Class features computed in the browser: the leaderboard snapshot a teacher
 * publishes to a class, and who has done an assignment. Pure functions over
 * GameResult rows, so they are tested without AWS.
 */
import { addDays, dayKey } from './localStore';
import { studentKey } from './progress';

export interface BoardRow {
  name: string;
  points: number;
  rounds: number;
}

export const BOARD_SIZE = 10;
export const BOARD_DAYS = 7;

interface RowLike {
  classId?: string | null;
  wordSetId: string;
  studentName: string;
  points: number;
  completed: boolean;
  createdAt?: string | null;
}

/**
 * Top BOARD_SIZE students of a class by points summed over the last
 * BOARD_DAYS days (today included). Names that differ only in case or spaces
 * count as one student, shown as first seen. Ties: fewer rounds first, then name.
 */
export function leaderboardOf(rows: readonly RowLike[], classId: string, now: Date = new Date()): BoardRow[] {
  const since = addDays(dayKey(now), -(BOARD_DAYS - 1));
  const by = new Map<string, BoardRow>();
  for (const r of rows) {
    if (r.classId !== classId || !r.createdAt || dayKey(new Date(r.createdAt)) < since) continue;
    const k = studentKey(r.studentName);
    const row = by.get(k) ?? { name: r.studentName.trim(), points: 0, rounds: 0 };
    row.points += r.points;
    row.rounds += 1;
    by.set(k, row);
  }
  return [...by.values()]
    .filter((r) => r.points > 0)
    .sort((a, b) => b.points - a.points || a.rounds - b.rounds || a.name.localeCompare(b.name, 'vi'))
    .slice(0, BOARD_SIZE);
}

/** AWSJSON comes back as a string (or already parsed): keep only well-formed rows. */
export function parseBoard(value: unknown): BoardRow[] {
  let v = value;
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(v)) return [];
  return v
    .filter((r): r is BoardRow => !!r && typeof r.name === 'string' && typeof r.points === 'number' && typeof r.rounds === 'number')
    .slice(0, BOARD_SIZE);
}

export function sameBoard(a: readonly BoardRow[], b: readonly BoardRow[]): boolean {
  return a.length === b.length && a.every((r, i) => r.name === b[i]!.name && r.points === b[i]!.points && r.rounds === b[i]!.rounds);
}

// ---------- assignments ----------

export interface AssignmentLike {
  classId: string;
  wordSetId: string;
  createdAt?: string | null;
}

export interface AssignmentStatus {
  /** cleared the lesson at least once since it was given */
  done: string[];
  /** played it since, never to the end */
  started: string[];
  /** seen in the class (any round, any time), not played it since */
  notYet: string[];
}

/** Who did an assignment, among the students who ever played in its class. */
export function assignmentStatus(a: AssignmentLike, rows: readonly RowLike[]): AssignmentStatus {
  const since = a.createdAt ?? '';
  const names = new Map<string, string>();
  const done = new Set<string>();
  const started = new Set<string>();
  for (const r of rows) {
    if (r.classId !== a.classId) continue;
    const k = studentKey(r.studentName);
    if (!names.has(k)) names.set(k, r.studentName.trim());
    if (r.wordSetId !== a.wordSetId || (r.createdAt ?? '') < since) continue;
    if (r.completed) done.add(k);
    else started.add(k);
  }
  const pick = (keys: Iterable<string>) => [...keys].map((k) => names.get(k)!).sort((x, y) => x.localeCompare(y, 'vi'));
  return {
    done: pick(done),
    started: pick([...started].filter((k) => !done.has(k))),
    notYet: pick([...names.keys()].filter((k) => !done.has(k) && !started.has(k))),
  };
}

/** "Hạn hôm nay", "Còn 3 ngày", "Quá hạn 2 ngày", or null without a due date. */
export function dueLabel(dueDate: string | null | undefined, today: string = dayKey()): { text: string; late: boolean } | null {
  if (!dueDate) return null;
  const [y1, m1, d1] = dueDate.split('-').map(Number);
  const [y2, m2, d2] = today.split('-').map(Number);
  const days = Math.round((Date.UTC(y1!, m1! - 1, d1!) - Date.UTC(y2!, m2! - 1, d2!)) / 86_400_000);
  if (days === 0) return { text: 'Hạn hôm nay', late: false };
  if (days > 0) return { text: `Còn ${days} ngày`, late: false };
  return { text: `Quá hạn ${-days} ngày`, late: true };
}

// ---------- the student's own record of cleared lessons (this browser) ----------

const DONE_KEY = 'wordrain:cleared';

/** wordSetId → ISO time this browser last cleared the lesson in Word Rain. */
export function loadCleared(store: Pick<Storage, 'getItem'> | null): Record<string, string> {
  try {
    const v = JSON.parse(store?.getItem(DONE_KEY) ?? '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

export function markCleared(store: Pick<Storage, 'getItem' | 'setItem'> | null, wordSetId: string, at = new Date().toISOString()) {
  try {
    store?.setItem(DONE_KEY, JSON.stringify({ ...loadCleared(store), [wordSetId]: at }));
  } catch {
    // ignore
  }
}

export interface ClassSummary {
  id: string;
  name: string;
  code: string;
  /** different student names that saved a round for the class */
  students: number;
  assignments: number;
}

/** For the teacher's profile: each class with how many students played and how many lessons were given. */
export function classSummaries(
  classes: ReadonlyArray<{ id: string; name: string; code: string }>,
  assignments: ReadonlyArray<{ classId: string }>,
  results: ReadonlyArray<{ classId?: string | null; studentName: string }>,
): ClassSummary[] {
  return classes.map((c) => ({
    id: c.id,
    name: c.name,
    code: c.code,
    students: new Set(results.filter((r) => r.classId === c.id).map((r) => r.studentName.normalize('NFC').replace(/\s+/g, ' ').trim().toLocaleLowerCase('vi'))).size,
    assignments: assignments.filter((a) => a.classId === c.id).length,
  }));
}
