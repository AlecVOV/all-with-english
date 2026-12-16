/**
 * Backup file for moving to another device before accounts exist: every
 * `wordrain:*` entry of this browser's localStorage (profile and classes,
 * streak, stats, badges, settings, theme, spaced-repetition boxes, records,
 * play history) as one JSON file the student downloads, and restores on the
 * other device.
 *
 * Left out: caches that can be fetched again (offline lessons, dictionary,
 * folder list). Nothing sensitive is in it: no teacher session (Amplify keeps
 * that under other keys), no other site's data, nothing from AWS.
 */
export const BACKUP_FORMAT = 'word-rain-backup';
export const BACKUP_VERSION = 1;
/** a backup of real data is a few hundred KB at most */
export const BACKUP_MAX_BYTES = 2_000_000;

const PREFIX = 'wordrain:';
/** caches, and this device's account-sync notes (utils/progressSync.ts) */
const SKIP = ['wordrain:offline:', 'wordrain:dict', 'wordrain:folders', 'wordrain:sync'];

export interface KeyStore {
  readonly length: number;
  key(i: number): string | null;
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string;
  /** localStorage key → its stored string */
  data: Record<string, string>;
}

export const isBackupKey = (k: string) => k.startsWith(PREFIX) && !SKIP.some((s) => k.startsWith(s));

function keys(store: KeyStore, keep: (k: string) => boolean): string[] {
  const out: string[] = [];
  for (let i = 0; i < store.length; i++) {
    const k = store.key(i);
    if (k && keep(k)) out.push(k);
  }
  return out.sort();
}

export function makeBackup(store: KeyStore, now = new Date()): BackupFile {
  const data: Record<string, string> = {};
  for (const k of keys(store, isBackupKey)) data[k] = store.getItem(k) ?? '';
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: now.toISOString(), data };
}

export type ParsedBackup = { ok: true; backup: BackupFile } | { ok: false; error: string };

/** Check a file before anything is written: format, version, and only our own keys with text values. */
export function parseBackup(text: string): ParsedBackup {
  if (text.length > BACKUP_MAX_BYTES) return { ok: false, error: 'File quá lớn, không phải bản sao lưu Word Rain.' };
  let v: unknown;
  try {
    v = JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    return { ok: false, error: 'File không đọc được (không phải JSON).' };
  }
  const o = v as Partial<BackupFile> | null;
  if (!o || typeof o !== 'object' || o.format !== BACKUP_FORMAT) return { ok: false, error: 'Đây không phải bản sao lưu Word Rain.' };
  if (typeof o.version !== 'number' || !Number.isInteger(o.version) || o.version < 1) return { ok: false, error: 'Bản sao lưu bị hỏng (thiếu phiên bản).' };
  if (o.version > BACKUP_VERSION) return { ok: false, error: 'Bản sao lưu này từ phiên bản app mới hơn: tải lại trang (cập nhật app) rồi thử lại.' };
  if (!o.data || typeof o.data !== 'object' || Array.isArray(o.data)) return { ok: false, error: 'Bản sao lưu bị hỏng (thiếu dữ liệu).' };
  const data: Record<string, string> = {};
  for (const [k, val] of Object.entries(o.data)) {
    if (!isBackupKey(k) || typeof val !== 'string') return { ok: false, error: `Bản sao lưu có mục lạ (${k.slice(0, 40)}), không khôi phục.` };
    data[k] = val;
  }
  return { ok: true, backup: { format: BACKUP_FORMAT, version: o.version, exportedAt: typeof o.exportedAt === 'string' ? o.exportedAt : '', data } };
}

/** Replace this device's Word Rain data with the backup's (caches are kept). */
export function applyBackup(store: KeyStore, backup: BackupFile) {
  for (const k of keys(store, isBackupKey)) store.removeItem(k);
  for (const [k, v] of Object.entries(backup.data)) store.setItem(k, v);
}

/** "Xoá dữ liệu trên máy này": every Word Rain entry, caches included. Other sites and the teacher sign-in are untouched. */
export function clearWordRainData(store: KeyStore) {
  for (const k of keys(store, (k) => k.startsWith(PREFIX))) store.removeItem(k);
}

export function backupFileName(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `word-rain-sao-luu-${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}.json`;
}
