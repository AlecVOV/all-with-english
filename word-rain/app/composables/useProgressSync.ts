import { ref, watch } from 'vue';
import { ensureSession, useTeacher } from './useTeacher';
import { reloadSettings, useSettings } from './useSettings';
import { loadTheme, loadTried, useTheme } from './useTheme';
import { useProfile } from './useProfile';
import type { KeyStore } from '../utils/backup';
import {
  accountDocument,
  applyProgress,
  collectProgress,
  fitProgress,
  localSettingsAt,
  mergeProgress,
  parseProgress,
  readSyncMeta,
  sameProgress,
  settingsFingerprint,
  SETTING_KEYS,
  SYNC_META_KEY,
  type Progress,
} from '../utils/progressSync';
import { parseProfile } from '../utils/profile';

/**
 * Keeps the signed-in student's progress on their account (round 10,
 * utils/progressSync.ts for what and how it merges):
 * - after signing in (and when the app opens with a session): pull, merge
 *   into this device, push if the account lacks something;
 * - after that, a push (pull + merge + push) when a round ends, a badge is
 *   earned or a setting changes: at most once every SYNC_GAP_MS, a few
 *   seconds after the last change, and when the page is hidden;
 * - a failed sync is tried again later (30 s, 1, 2, 5, 10 min), never in a
 *   tight loop. Signed out: nothing is sent anywhere.
 * Each sync is one read and at most one write of UserProfile (plus the
 * ClassMember rows when the classes changed).
 */
export const SYNC_GAP_MS = 2 * 60_000;
export const SYNC_DEBOUNCE_MS = 5_000;
export const SYNC_RETRY_MS = [30_000, 60_000, 120_000, 300_000, 600_000];

export type SyncStatus = 'off' | 'idle' | 'syncing' | 'error';

const status = ref<SyncStatus>('off');
const error = ref('');
const syncedAt = ref<string | null>(null);
/** bumps when the sync changed this device's data: pages showing stats re-read them */
const changedTick = ref(0);

let started = false;
let timer: ReturnType<typeof setTimeout> | null = null;
let running: Promise<boolean> | null = null;
let lastRun = 0;
let failures = 0;
let dirty = false;
/** do not try again (a newer app wrote the account, or the data is too big) until something changes */
let blocked = false;

function store(): KeyStore | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function writeMeta(s: KeyStore, settingsAt: string | null, at: string) {
  try {
    s.setItem(SYNC_META_KEY, JSON.stringify({ settings: settingsFingerprint(s), settingsAt, syncedAt: at }));
  } catch {
    // full: the next sync treats settings as unchanged-unknown
  }
}

const classIds = (p: Progress | null) => {
  const raw = p?.data['wordrain:student'];
  try {
    return JSON.stringify(parseProfile(raw ? JSON.parse(raw) : null).classes.map((c) => c.classId).sort());
  } catch {
    return '[]';
  }
};

/** the sync wrote entries on this device: show them */
function refreshApp(changed: string[]) {
  const s = store();
  if (changed.some((k) => SETTING_KEYS.includes(k))) {
    reloadSettings();
    const { theme, tried } = useTheme();
    theme.value = loadTheme(s);
    tried.value = loadTried(s);
  }
  if (changed.includes('wordrain:themes-tried')) useTheme().tried.value = loadTried(s);
  if (changed.includes('wordrain:student')) useProfile().reload();
  changedTick.value = changedTick.value + 1;
}

function schedule(delay?: number) {
  if (typeof window === 'undefined') return;
  dirty = true;
  const wait = delay ?? Math.max(SYNC_DEBOUNCE_MS, lastRun + SYNC_GAP_MS - Date.now());
  if (timer && delay === undefined) return; // one is already coming
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void syncNow();
  }, wait);
}

async function run(): Promise<boolean> {
  const s = store();
  await ensureSession();
  if (!s || !useTeacher().session.value?.sub) {
    status.value = 'off';
    return false;
  }
  status.value = 'syncing';
  lastRun = Date.now();
  dirty = false;
  try {
    // loaded on first use: the Amplify data client stays out of pages (and tests) that never sync
    const api = (await import('./useAccountProfile')).useAccountProfile();
    const row = await api.loadRow();
    const parsed = parseProgress(row?.raw ?? null);
    if (!parsed.ok && parsed.error === 'newer') {
      blocked = true;
      status.value = 'error';
      error.value = 'Tài khoản vừa được lưu từ bản app mới hơn: tải lại trang để cập nhật rồi đồng bộ.';
      return false;
    }
    // a broken document cannot be merged: this device's copy replaces it
    const remote = parsed.ok ? parsed.progress : null;
    const now = new Date();
    const local = collectProgress(s, localSettingsAt(s, now), now);
    const merged = mergeProgress(local, remote, now);
    const changed = applyProgress(s, merged);
    if (changed.length) refreshApp(changed);
    const doc = fitProgress(merged);
    if (!doc) {
      blocked = true;
      status.value = 'error';
      error.value = 'Dữ liệu trên máy quá lớn để đồng bộ (trên 100 KB). Dùng "Tải bản sao lưu" để chuyển máy.';
      return false;
    }
    if (!row || !sameProgress(doc, remote)) {
      await api.saveRow(accountDocument(doc), !!row);
      if (classIds(doc) !== classIds(remote)) {
        // "has an account" rows for the teachers: a nice-to-have, never fails the sync
        await api.saveMembers(parseProfile(JSON.parse(doc.data['wordrain:student'] ?? 'null'))).catch(() => {});
      }
    }
    writeMeta(s, merged.settingsAt, now.toISOString());
    syncedAt.value = now.toISOString();
    status.value = 'idle';
    error.value = '';
    failures = 0;
    blocked = false;
    if (dirty) schedule();
    return true;
  } catch (e) {
    failures = failures + 1;
    status.value = 'error';
    error.value = (e as Error).message || 'Không đồng bộ được.';
    schedule(SYNC_RETRY_MS[Math.min(failures, SYNC_RETRY_MS.length) - 1]);
    return false;
  }
}

/** Sync now (pull, merge, push). Calls made while one runs are folded into one more run after it. */
export function syncNow(): Promise<boolean> {
  if (running) {
    dirty = true;
    return running;
  }
  running = run().finally(() => {
    running = null;
  });
  return running;
}

/** Something worth keeping changed on this device: push it soon (at most once every SYNC_GAP_MS). */
export function markProgressChanged() {
  if (blocked || !useTeacher().session.value?.sub) return;
  schedule();
}

/** Start the watchers once (plugins/progressSync.client.ts). */
export function startProgressSync() {
  if (started || typeof window === 'undefined') return;
  started = true;
  const s = store();
  if (s) syncedAt.value = readSyncMeta(s).syncedAt;
  const { session } = useTeacher();
  // signing in (or opening the app signed in): pull and merge at once
  watch(
    () => session.value?.sub ?? null,
    (sub, before) => {
      if (!sub) {
        status.value = 'off';
        if (timer) clearTimeout(timer);
        timer = null;
        return;
      }
      if (sub !== before) {
        blocked = false;
        failures = 0;
        void syncNow();
      }
    },
  );
  void ensureSession();
  // settings, theme, name and avatar
  const settings = useSettings();
  const { theme } = useTheme();
  const { profile } = useProfile();
  watch(
    [settings.soundOn, settings.fxOn, settings.speakOn, settings.musicOn, settings.volume, theme, () => JSON.stringify(profile.value)],
    () => {
      blocked = false;
      markProgressChanged();
    },
  );
  // leaving the page: send what is waiting, if anything
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden' || !timer || !dirty) return;
    clearTimeout(timer);
    timer = null;
    void syncNow();
  });
}

export function useProgressSync() {
  return { status, error, syncedAt, changedTick, syncNow, markProgressChanged };
}

/** for tests: forget every timer and state */
export function resetProgressSync() {
  if (timer) clearTimeout(timer);
  timer = null;
  running = null;
  started = false;
  lastRun = 0;
  failures = 0;
  dirty = false;
  blocked = false;
  status.value = 'off';
  error.value = '';
  syncedAt.value = null;
}
