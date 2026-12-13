/**
 * Moving to word-rain.chilonthon.com (round 9). localStorage belongs to one
 * host, so a student's profile, classes, streak, badges, theme, review boxes
 * and history on main.d2eu1mn2ux8xtn.amplifyapp.com are not on the new
 * domain. The old site packs the backup (utils/backup.ts, same format and
 * checks) into the URL's #fragment, which browsers never send to a server,
 * and opens the new site; the new site asks before writing anything.
 *
 *   #wr-move=<MOVE_VERSION>.<base64url(gzip(JSON backup))>
 *
 * No CompressionStream, or too much data for a link: the student downloads
 * the backup file and restores it on /profile instead.
 */
import { applyBackup, BACKUP_MAX_BYTES, isBackupKey, parseBackup, type BackupFile, type KeyStore } from './backup';

export const NEW_HOST = 'word-rain.chilonthon.com';
export const NEW_ORIGIN = `https://${NEW_HOST}`;
/** Amplify's default address, still served next to the new one */
export const OLD_HOSTS = ['main.d2eu1mn2ux8xtn.amplifyapp.com'];

export const MOVE_KEY = 'wr-move';
export const MOVE_VERSION = 1;
/** longest #fragment we open (every current browser takes far more; a phone's share sheet may not) */
export const MAX_FRAGMENT = 60_000;

/** The old address, told apart by hostname (never by a build flag: both hosts serve the same build). */
export const isOldHost = (hostname: string) => OLD_HOSTS.includes(hostname.toLowerCase());

export const canCompress = () => typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined';

// ---------- base64url ----------
export function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Null when it is not base64url. */
export function fromBase64Url(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) return null;
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4);
  try {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

// ---------- gzip ----------
async function readAll(stream: ReadableStream<Uint8Array>, limit: number): Promise<Uint8Array | null> {
  const reader = stream.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    // a tiny link that unpacks to megabytes is not a backup: stop reading
    if (size > limit) {
      await reader.cancel().catch(() => {});
      return null;
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const streamOf = (bytes: Uint8Array) => new Blob([bytes as BlobPart]).stream();

async function gzip(bytes: Uint8Array): Promise<Uint8Array> {
  return (await readAll(streamOf(bytes).pipeThrough(new CompressionStream('gzip')), Number.MAX_SAFE_INTEGER))!;
}

// ---------- pack / unpack ----------
export type Packed = { ok: true; fragment: string } | { ok: false; reason: 'unsupported' | 'too-big' };

/** The #fragment carrying this backup, or why it cannot be one (then: backup file). */
export async function packForMove(backup: BackupFile): Promise<Packed> {
  if (!canCompress()) return { ok: false, reason: 'unsupported' };
  const json = new TextEncoder().encode(JSON.stringify(backup));
  if (json.length > BACKUP_MAX_BYTES) return { ok: false, reason: 'too-big' };
  const fragment = `#${MOVE_KEY}=${MOVE_VERSION}.${toBase64Url(await gzip(json))}`;
  return fragment.length > MAX_FRAGMENT ? { ok: false, reason: 'too-big' } : { ok: true, fragment };
}

/** Where the "Chuyển sang" button goes. */
export const moveUrl = (fragment: string, path = '/') => `${NEW_ORIGIN}${path}${fragment}`;

/** Does this location.hash carry a move package? */
export const hasMovePackage = (hash: string) => hash.startsWith(`#${MOVE_KEY}=`);

export type Unpacked = { ok: true; backup: BackupFile } | { ok: false; error: string };

/**
 * Read a move package from location.hash: version, encoding, size, then the
 * same checks as a backup file (parseBackup). Writes nothing.
 */
export async function unpackMove(hash: string): Promise<Unpacked> {
  if (!hasMovePackage(hash)) return { ok: false, error: 'Không có dữ liệu chuyển nhà trong địa chỉ.' };
  if (hash.length > MAX_FRAGMENT) return { ok: false, error: 'Gói dữ liệu quá lớn. Dùng file sao lưu thay thế.' };
  const body = hash.slice(MOVE_KEY.length + 2);
  const dot = body.indexOf('.');
  const version = Number(body.slice(0, dot));
  if (dot < 1 || !Number.isInteger(version) || version < 1) return { ok: false, error: 'Gói dữ liệu bị hỏng (thiếu phiên bản).' };
  if (version > MOVE_VERSION) return { ok: false, error: 'Gói dữ liệu từ phiên bản app mới hơn: tải lại trang (cập nhật app) rồi mở lại đường link.' };
  if (version !== MOVE_VERSION) return { ok: false, error: 'Gói dữ liệu từ phiên bản app không còn hỗ trợ. Dùng file sao lưu thay thế.' };
  const bytes = fromBase64Url(body.slice(dot + 1));
  if (!bytes || !bytes.length) return { ok: false, error: 'Gói dữ liệu bị hỏng (đường link bị cắt hoặc sửa).' };
  if (!canCompress()) return { ok: false, error: 'Trình duyệt này không mở được gói dữ liệu. Dùng file sao lưu thay thế.' };
  let json: Uint8Array | null;
  try {
    json = await readAll(streamOf(bytes).pipeThrough(new DecompressionStream('gzip')), BACKUP_MAX_BYTES);
  } catch {
    return { ok: false, error: 'Gói dữ liệu bị hỏng (đường link bị cắt hoặc sửa).' };
  }
  if (!json) return { ok: false, error: 'Gói dữ liệu quá lớn. Dùng file sao lưu thay thế.' };
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(json);
  } catch {
    return { ok: false, error: 'Gói dữ liệu bị hỏng (không phải chữ).' };
  }
  const parsed = parseBackup(text);
  return parsed.ok ? parsed : { ok: false, error: parsed.error };
}

/** "Bạn Lan, lớp 9A1, 120 lượt chơi…": what the package holds, for the confirm question. */
export function moveSummary(backup: BackupFile): { name: string; classes: string[]; entries: number; exportedAt: string } {
  let name = '';
  let classes: string[] = [];
  try {
    const p = JSON.parse(backup.data['wordrain:student'] ?? 'null') as { name?: unknown; classes?: Array<{ className?: unknown }>; className?: unknown };
    if (p && typeof p.name === 'string') name = p.name;
    if (p && Array.isArray(p.classes)) classes = p.classes.map((c) => (typeof c?.className === 'string' ? c.className : '')).filter(Boolean);
    else if (p && typeof p.className === 'string' && p.className) classes = [p.className];
  } catch {
    // no readable profile: just the count
  }
  return { name, classes, entries: Object.keys(backup.data).length, exportedAt: backup.exportedAt };
}

/** settings, not learning data: written by the app as soon as it starts */
const SETTING_KEYS = [
  'wordrain:role',
  'wordrain:theme',
  'wordrain:themes-tried',
  'wordrain:sound',
  'wordrain:music',
  'wordrain:volume',
  'wordrain:speak',
  'wordrain:fx',
  'wordrain:speed',
  'wordrain:style',
  'wordrain:rule',
  'wordrain:season-dismissed',
];

/**
 * The new site's import, in two steps: `preview` reads the package (nothing
 * written), `confirm()` writes it, and only after `preview` said ok. Until
 * the student confirms, this device's data is untouched.
 */
export function startMoveImport(store: KeyStore, hash: string) {
  let ready: BackupFile | null = null;
  const preview = unpackMove(hash).then((r) => {
    if (r.ok) ready = r.backup;
    return r;
  });
  return {
    preview,
    /** learning data already on this device (it would be replaced); settings the app writes on its own first start are not counted */
    existing: () => {
      let n = 0;
      for (let i = 0; i < store.length; i++) {
        const k = store.key(i) ?? '';
        if (isBackupKey(k) && !SETTING_KEYS.includes(k)) n = n + 1;
      }
      return n;
    },
    confirm(): boolean {
      if (!ready) return false;
      applyBackup(store, ready);
      ready = null;
      return true;
    },
  };
}
