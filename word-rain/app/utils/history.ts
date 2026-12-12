/**
 * The last rounds played on this device (`wordrain:history`, newest first,
 * HISTORY_MAX kept), for the profile page. Guests cannot read GameResult on
 * AWS, so this is the student's own record; it never leaves the device
 * except in a backup file the student downloads.
 */
import { readJson, writeJson, type Store } from './localStore';

export const HISTORY_KEY = 'wordrain:history';
export const HISTORY_MAX = 50;

export interface HistoryEntry {
  /** ISO time the round ended */
  at: string;
  wordSetId: string;
  title: string;
  style: string;
  speed: string;
  rule: string;
  points: number;
  cleared: number;
  misses: number;
  completed: boolean;
  /** the class it counted for, if any */
  className: string | null;
}

const isEntry = (e: unknown): e is HistoryEntry =>
  !!e && typeof e === 'object' && typeof (e as HistoryEntry).at === 'string' && typeof (e as HistoryEntry).wordSetId === 'string' && typeof (e as HistoryEntry).points === 'number';

export function loadHistory(store: Store | null): HistoryEntry[] {
  const v = readJson<unknown>(store, HISTORY_KEY, []);
  return Array.isArray(v) ? v.filter(isEntry) : [];
}

export function addHistory(store: Store | null, entry: HistoryEntry): HistoryEntry[] {
  const next = [entry, ...loadHistory(store)].slice(0, HISTORY_MAX);
  writeJson(store, HISTORY_KEY, next);
  return next;
}
