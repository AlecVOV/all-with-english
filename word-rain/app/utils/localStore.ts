/** localStorage that may be missing or throw (private mode, tests): null then. */
export type Store = Pick<Storage, 'getItem' | 'setItem'>;

export function browserStore(): Store | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** Does a parsed value have the fallback's shape (array / object / same primitive type)? A null fallback takes anything. */
function sameShape(value: unknown, fallback: unknown): boolean {
  if (fallback === null || fallback === undefined) return true;
  if (Array.isArray(fallback)) return Array.isArray(value);
  if (typeof fallback === 'object') return !!value && typeof value === 'object' && !Array.isArray(value);
  return typeof value === typeof fallback;
}

/**
 * A stored JSON value, or `fallback` when it is missing, unreadable, or of
 * another shape than the fallback (e.g. "null" or "5" where a list is
 * expected: a damaged entry or an odd backup must not break the page).
 */
export function readJson<T>(store: Store | null, key: string, fallback: T): T {
  try {
    const raw = store?.getItem(key);
    if (!raw) return fallback;
    const value: unknown = JSON.parse(raw);
    return sameShape(value, fallback) ? (value as T) : fallback;
  } catch {
    return fallback;
  }
}

export function writeJson(store: Store | null, key: string, value: unknown) {
  try {
    store?.setItem(key, JSON.stringify(value));
  } catch {
    // full or unavailable: progress is a convenience
  }
}

/** Local calendar day as YYYY-MM-DD (the student's day, not UTC). */
export function dayKey(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return dayKey(new Date(y!, m! - 1, d! + n));
}
