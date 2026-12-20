/**
 * Progress on an account (round 10): the same `wordrain:*` entries as the
 * backup file (utils/backup.ts: streak, stats, badges, spaced repetition,
 * records, recent rounds, settings, theme, profile and classes), saved in
 * UserProfile.profile so a student who signs in on another device keeps
 * them. Caches and this device's sync notes are left out; nothing that is
 * not the app's own (no Amplify tokens, no other site's data).
 *
 * The account holds one JSON document:
 *   v3: { v: 3, name, avatar, classes, activeClassId, savedAt, settingsAt,
 *         data: { <key>: <stored string> } }
 *       The profile fields repeat `wordrain:student` so that an app still on
 *       round 9 (it reads the profile by its `classes` list) sees the right
 *       profile instead of an empty one; `data` is what round 10 reads.
 *   v2 (round 8): the profile alone ({ v: 2, name, avatar, classes, … }),
 *       read as a v3 document holding only `wordrain:student`.
 *
 * Two devices never overwrite each other: mergeProgress combines them, key by
 * key (badges: union, earliest date; streak: runs of days that touch are joined, else the latest;
 * counters: the larger, never added up; spaced repetition: per word, the
 * latest review; recent rounds: union, newest 50; settings, theme, name and
 * avatar: the side changed last). Pure functions, tested in
 * tests/progressSync.test.ts; useProgressSync does the network part.
 */
import { isBackupKey, type KeyStore } from './backup';
import { BOX_DAYS } from './srs';
import { addDays } from './localStore';
import { parseProfile, type StudentProfile } from './profile';
import { HISTORY_MAX } from './history';

export const PROGRESS_VERSION = 3;
/** must match PROFILE_MAX_BYTES in amplify/data/guards/modelGuard.js */
export const PROGRESS_MAX_BYTES = 100_000;
/** this device's sync notes (never uploaded, never in a backup) */
export const SYNC_META_KEY = 'wordrain:sync';

export interface Progress {
  v: typeof PROGRESS_VERSION;
  /** when this document was put together (ISO) */
  savedAt: string;
  /** when the settings/theme/name last changed on the device that wrote it; null = unknown (oldest) */
  settingsAt: string | null;
  /** localStorage key → its stored string */
  data: Record<string, string>;
}

/** settings: the side changed last wins (whole values, not merged) */
export const SETTING_KEYS = [
  'wordrain:role',
  'wordrain:theme',
  'wordrain:sound',
  'wordrain:music',
  'wordrain:volume',
  'wordrain:speak',
  'wordrain:fx',
  'wordrain:speed',
  'wordrain:style',
  'wordrain:rule',
  'wordrain:season-dismissed',
  'wordrain:chain-seconds',
];
const PROFILE_KEY = 'wordrain:student';

/** A key that goes to the account: the backup's keys, minus this device's sync notes. */
export const isProgressKey = (k: string) => isBackupKey(k) && k !== SYNC_META_KEY;

/** Upper bound of the UTF-8 size of a JSON text: length + 2 per non-ASCII character (the guard counts the exact UTF-8 size, never more). */
export function progressBytes(json: string): number {
  // per UTF-16 unit: 3 for each (a Vietnamese letter is 2 bytes, an emoji 4 for 6 counted), so never less than the guard
  const wide = json.split('').filter((c) => c > '\u007f').length;
  return json.length + 2 * wide;
}

/** The progress entries of this device. */
export function collectProgress(store: KeyStore, settingsAt: string | null, now: Date = new Date()): Progress {
  const data: Record<string, string> = {};
  for (let i = 0; i < store.length; i++) {
    const k = store.key(i);
    if (!k || !isProgressKey(k)) continue;
    const v = store.getItem(k);
    if (v !== null) data[k] = v;
  }
  return { v: PROGRESS_VERSION, savedAt: now.toISOString(), settingsAt, data };
}

/** The document written to the account: the progress plus a copy of the profile for older apps. */
export function accountDocument(p: Progress): Progress & Partial<Omit<StudentProfile, 'v'>> {
  const profile = parse(p.data[PROFILE_KEY]);
  if (!isObj(profile)) return p;
  const { name, avatar, classes, activeClassId } = parseProfile(profile);
  return { ...p, name, avatar, classes, activeClassId, v: PROGRESS_VERSION } as Progress & Partial<Omit<StudentProfile, 'v'>>;
}

export type ParsedProgress = { ok: true; progress: Progress | null } | { ok: false; error: 'newer' | 'broken' };

/**
 * The account's document, whatever version: null when there is none yet.
 * 'newer': written by a newer app (do not touch it, ask to reload).
 */
export function parseProgress(raw: unknown): ParsedProgress {
  let v = raw;
  if (v === null || v === undefined) return { ok: true, progress: null };
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch {
      return { ok: false, error: 'broken' };
    }
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return { ok: false, error: 'broken' };
  const o = v as Record<string, unknown>;
  const version = typeof o.v === 'number' ? o.v : 1;
  if (version > PROGRESS_VERSION) return { ok: false, error: 'newer' };
  if (version === PROGRESS_VERSION) {
    const data: Record<string, string> = {};
    if (o.data && typeof o.data === 'object' && !Array.isArray(o.data)) {
      for (const [k, val] of Object.entries(o.data as Record<string, unknown>)) if (isProgressKey(k) && typeof val === 'string') data[k] = val;
    }
    return {
      ok: true,
      progress: {
        v: PROGRESS_VERSION,
        savedAt: typeof o.savedAt === 'string' ? o.savedAt : '',
        settingsAt: typeof o.settingsAt === 'string' ? o.settingsAt : null,
        data,
      },
    };
  }
  // round 8: the profile alone (v2, or v1 with one class)
  return { ok: true, progress: { v: PROGRESS_VERSION, savedAt: '', settingsAt: null, data: { [PROFILE_KEY]: JSON.stringify(parseProfile(o)) } } };
}

// ---------- merging ----------

const parse = (s: string | undefined): unknown => {
  if (s === undefined) return undefined;
  try {
    return JSON.parse(s);
  } catch {
    return undefined;
  }
};
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const later = (a: string | null | undefined, b: string | null | undefined) => (a ?? '') > (b ?? '');

/**
 * Union of two lists, sorted: the result does not depend on which device
 * merges (otherwise two devices would keep rewriting each other's order).
 */
const union = (a: unknown, b: unknown): unknown[] => {
  const out = Array.isArray(a) ? [...a] : [];
  for (const x of Array.isArray(b) ? b : []) if (!out.some((y) => JSON.stringify(y) === JSON.stringify(x))) out.push(x);
  return out.sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y)));
};

/** objects with their keys sorted, all the way down: one text for one value */
function canon(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canon);
  if (!isObj(v)) return v;
  return Object.fromEntries(
    Object.keys(v)
      .sort()
      .map((k) => [k, canon(v[k])]),
  );
}

/** a real calendar day written YYYY-MM-DD, or null */
function dayOf(v: unknown): string | null {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && addDays(v, 0) === v ? v : null;
}
/** whole days from `from` to `to` (calendar days, no clock involved) */
function daysBetween(from: string, to: string): number {
  const utc = (d: string) => {
    const [y, m, day] = d.split('-').map(Number);
    return Date.UTC(y!, m! - 1, day!);
  };
  return Math.round((utc(to) - utc(from)) / 86_400_000);
}

/**
 * streak {last, count, best} (2026-12-20): each streak is the run of days
 * [last − count + 1, last]. Two runs that overlap or touch (one ends the day
 * before the other starts, or later) are one run: count = days from the
 * earliest start to the latest last. Otherwise the run with the latest day
 * played wins, as before. best is the largest of both bests and the count.
 * (It used to keep the latest `last` only: 5 days on the old phone up to
 * 19/12 plus 1 day on a new phone on 20/12, played before signing in, gave 1
 * instead of 6.)
 */
function mergeStreak(a: unknown, b: unknown): unknown {
  if (!isObj(a)) return b;
  if (!isObj(b)) return a;
  const count = (v: unknown) => {
    const n = num(v);
    return n !== null && Number.isInteger(n) && n >= 1 ? n : 0;
  };
  const al = dayOf(a.last);
  const bl = dayOf(b.last);
  const ac = count(a.count);
  const bc = count(b.count);
  const best = (n: number) => Math.max(num(a.best) ?? 0, num(b.best) ?? 0, n);
  // a side with no day or no count is no run: the other one (both broken: as before, the later text)
  if (!al || !ac || !bl || !bc) {
    if (al && ac) return { ...a, best: best(ac) };
    if (bl && bc) return { ...b, best: best(bc) };
    const sl = typeof a.last === 'string' ? a.last : '';
    const tl = typeof b.last === 'string' ? b.last : '';
    const win = sl > tl || (sl === tl && ac >= bc) ? a : b;
    return { ...win, best: best(count(win.count)) };
  }
  const later = al > bl || (al === bl && ac >= bc) ? { s: a, last: al, n: ac } : { s: b, last: bl, n: bc };
  const earlier = later.s === a ? { last: bl, n: bc } : { last: al, n: ac };
  const laterStart = addDays(later.last, -(later.n - 1));
  const earlierStart = addDays(earlier.last, -(earlier.n - 1));
  // the earlier run reaches the day before the later one starts, or further
  if (addDays(earlier.last, 1) >= laterStart) {
    const start = earlierStart < laterStart ? earlierStart : laterStart;
    const n = daysBetween(start, later.last) + 1;
    return { ...later.s, last: later.last, count: n, best: best(n) };
  }
  return { ...later.s, best: best(later.n) };
}

/** stats: every counter the larger (never added: the same rounds would count twice), lists united */
function mergeStats(a: unknown, b: unknown): unknown {
  if (!isObj(a)) return b;
  if (!isObj(b)) return a;
  const out: Record<string, unknown> = { ...b, ...a };
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[k];
    const y = b[k];
    if (num(x) !== null && num(y) !== null) out[k] = Math.max(x as number, y as number);
    else if (Array.isArray(x) || Array.isArray(y)) out[k] = union(x, y);
  }
  return out;
}

/** { key: value } maps where each value is kept by a rule (dates, records) */
function mergeMap(a: unknown, b: unknown, keep: (x: unknown, y: unknown) => unknown): unknown {
  if (!isObj(a)) return b;
  if (!isObj(b)) return a;
  const out: Record<string, unknown> = { ...b, ...a };
  for (const k of Object.keys(b)) if (k in a) out[k] = keep(a[k], b[k]);
  return out;
}
const earliest = (x: unknown, y: unknown) => (typeof x === 'string' && typeof y === 'string' ? (x < y ? x : y) : (x ?? y));
const latest = (x: unknown, y: unknown) => (typeof x === 'string' && typeof y === 'string' ? (x > y ? x : y) : (x ?? y));
const larger = (x: unknown, y: unknown) => (num(x) !== null && num(y) !== null ? Math.max(x as number, y as number) : (x ?? y));

/** the day a card was last reviewed: its due day minus its box's wait */
function reviewedOn(c: Record<string, unknown>): string {
  const box = Math.min(BOX_DAYS.length, Math.max(1, num(c.box) ?? 1));
  return typeof c.due === 'string' ? addDays(c.due, -BOX_DAYS[box - 1]!) : '';
}
/** spaced repetition, per word: the latest review (then the higher box) */
function mergeSrs(a: unknown, b: unknown): unknown {
  return mergeMap(a, b, (x, y) => {
    if (!isObj(x)) return y;
    if (!isObj(y)) return x;
    const rx = reviewedOn(x);
    const ry = reviewedOn(y);
    if (rx !== ry) return rx > ry ? x : y;
    return (num(x.box) ?? 0) >= (num(y.box) ?? 0) ? x : y;
  });
}

/** recent rounds: union by time + lesson, newest first, HISTORY_MAX kept */
function mergeHistory(a: unknown, b: unknown): unknown {
  const all = [...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])].filter(isObj);
  const seen = new Set<string>();
  const out: Record<string, unknown>[] = [];
  for (const e of all) {
    const id = `${String(e.at)}|${String(e.wordSetId)}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(e);
  }
  return out
    .sort((x, y) => String(y.at).localeCompare(String(x.at)) || String(x.wordSetId).localeCompare(String(y.wordSetId)))
    .slice(0, HISTORY_MAX);
}

/** a match record is the fewest moves (a positive number) */
function fewest(a: string | undefined, b: string | undefined): string | undefined {
  const x = Number(a);
  const y = Number(b);
  if (!(x > 0)) return b;
  if (!(y > 0)) return a;
  return String(Math.min(x, y));
}

/** profile: classes united by class (earliest join kept); name, avatar, active class from the side changed last */
function mergeProfile(a: unknown, b: unknown, aNewer: boolean): StudentProfile {
  const pa = parseProfile(a ?? null);
  const pb = parseProfile(b ?? null);
  const [newer, older] = aNewer ? [pa, pb] : [pb, pa];
  const classes = [...newer.classes];
  for (const c of older.classes) {
    const i = classes.findIndex((x) => x.classId === c.classId);
    if (i < 0) classes.push(c);
    else classes[i] = { ...classes[i]!, joinedAt: earliest(classes[i]!.joinedAt, c.joinedAt) as string };
  }
  return parseProfile({
    ...newer,
    name: newer.name.trim() ? newer.name : older.name,
    classes,
    activeClassId: newer.activeClassId ?? older.activeClassId,
  });
}

type Kind = 'streak' | 'stats' | 'badges' | 'badgeDates' | 'history' | 'cleared' | 'list' | 'srs' | 'best' | 'match' | 'profile' | 'setting';

function kindOf(key: string): Kind {
  if (key === 'wordrain:streak') return 'streak';
  if (key === 'wordrain:stats') return 'stats';
  if (key === 'wordrain:badges') return 'badges';
  if (key === 'wordrain:badge-dates') return 'badgeDates';
  if (key === 'wordrain:history') return 'history';
  if (key === 'wordrain:cleared') return 'cleared';
  if (key === 'wordrain:themes-tried') return 'list';
  if (key === PROFILE_KEY) return 'profile';
  if (key.startsWith('wordrain:srs:')) return 'srs';
  if (key.startsWith('wordrain:best:')) return 'best';
  if (key.startsWith('wordrain:match:')) return 'match';
  return 'setting';
}

/**
 * Combine this device's progress (`a`) with the account's (`b`). Neither
 * side loses anything it earned. Settings-like entries (and unknown keys)
 * come whole from the side whose settings changed last; on a tie (no
 * dates on either side) the account's win, so devices settle on one value
 * instead of overwriting each other in turn.
 */
export function mergeProgress(a: Progress, b: Progress | null, now: Date = new Date()): Progress {
  if (!b) return { ...a, savedAt: now.toISOString() };
  const aNewer = later(a.settingsAt, b.settingsAt);
  const data: Record<string, string> = {};
  for (const key of new Set([...Object.keys(a.data), ...Object.keys(b.data)])) {
    const sa = a.data[key];
    const sb = b.data[key];
    if (sa === undefined || sb === undefined || sa === sb) {
      data[key] = (sa ?? sb)!;
      continue;
    }
    const x = parse(sa);
    const y = parse(sb);
    let merged: unknown;
    switch (kindOf(key)) {
      case 'streak':
        merged = mergeStreak(x, y);
        break;
      case 'stats':
        merged = mergeStats(x, y);
        break;
      case 'badges':
      case 'list':
        merged = union(x, y);
        break;
      case 'badgeDates':
        merged = mergeMap(x, y, earliest);
        break;
      case 'history':
        merged = mergeHistory(x, y);
        break;
      case 'cleared':
        merged = mergeMap(x, y, latest);
        break;
      case 'srs':
        merged = mergeSrs(x, y);
        break;
      case 'best':
        merged = mergeMap(x, y, larger);
        break;
      case 'match':
        data[key] = fewest(sa, sb)!;
        continue;
      case 'profile':
        merged = mergeProfile(x, y, aNewer);
        break;
      default:
        data[key] = aNewer ? sa : sb;
        continue;
    }
    // an unreadable side: keep the other one as it is
    data[key] = merged === undefined ? (x === undefined ? sb : sa) : JSON.stringify(canon(merged));
  }
  return { v: PROGRESS_VERSION, savedAt: now.toISOString(), settingsAt: aNewer ? a.settingsAt : b.settingsAt, data };
}

/** Same entries (savedAt aside)? Then nothing needs writing. */
export function sameProgress(a: Progress | null, b: Progress | null): boolean {
  if (!a || !b) return a === b;
  const ka = Object.keys(a.data).sort();
  const kb = Object.keys(b.data).sort();
  return a.settingsAt === b.settingsAt && ka.length === kb.length && ka.every((k, i) => k === kb[i] && a.data[k] === b.data[k]);
}

/**
 * Fit the size limit: drop the oldest recent rounds first (halving), then
 * all of them. Null if it still does not fit (the caller says so and does
 * not upload).
 */
export function fitProgress(p: Progress, max: number = PROGRESS_MAX_BYTES): Progress | null {
  const size = (x: Progress) => progressBytes(JSON.stringify(accountDocument(x)));
  if (size(p) <= max) return p;
  const history = parse(p.data['wordrain:history']);
  let entries = Array.isArray(history) ? history : [];
  let out = p;
  while (entries.length) {
    entries = entries.slice(0, Math.floor(entries.length / 2));
    const data = { ...p.data };
    if (entries.length) data['wordrain:history'] = JSON.stringify(entries);
    else delete data['wordrain:history'];
    out = { ...p, data };
    if (size(out) <= max) return out;
  }
  return size(out) <= max ? out : null;
}

/**
 * Write the merged entries this device does not have yet (or has
 * differently). Returns the keys written.
 */
export function applyProgress(store: KeyStore, p: Progress): string[] {
  const changed: string[] = [];
  for (const [k, v] of Object.entries(p.data)) {
    if (!isProgressKey(k) || store.getItem(k) === v) continue;
    try {
      store.setItem(k, v);
      changed.push(k);
    } catch {
      // storage full: keep going, the account still has it
    }
  }
  return changed;
}

// ---------- this device's notes: when did its settings last change? ----------

export interface SyncMeta {
  /** the settings (and name/avatar) as of the last sync */
  settings: string | null;
  /** when they were last seen changed; null until a change after the first sync */
  settingsAt: string | null;
  /** last successful sync (ISO) */
  syncedAt: string | null;
}

/** settings, theme and the profile's name/avatar, as one text to compare */
export function settingsFingerprint(store: Pick<Storage, 'getItem'>): string {
  const profile = parse(store.getItem(PROFILE_KEY) ?? undefined);
  const p = isObj(profile) ? { name: profile.name, avatar: profile.avatar, activeClassId: profile.activeClassId } : null;
  return JSON.stringify([...SETTING_KEYS.map((k) => store.getItem(k)), p]);
}

export function readSyncMeta(store: Pick<Storage, 'getItem'>): SyncMeta {
  const v = parse(store.getItem(SYNC_META_KEY) ?? undefined);
  const o = isObj(v) ? v : {};
  return {
    settings: typeof o.settings === 'string' ? o.settings : null,
    settingsAt: typeof o.settingsAt === 'string' ? o.settingsAt : null,
    syncedAt: typeof o.syncedAt === 'string' ? o.syncedAt : null,
  };
}

/**
 * When this device's settings last changed, as far as it knows: a change
 * since the last sync counts as now. Never synced: null (the account's win).
 */
export function localSettingsAt(store: Pick<Storage, 'getItem'>, now: Date = new Date()): string | null {
  const meta = readSyncMeta(store);
  if (meta.settings === null) return null;
  return meta.settings !== settingsFingerprint(store) ? now.toISOString() : meta.settingsAt;
}
