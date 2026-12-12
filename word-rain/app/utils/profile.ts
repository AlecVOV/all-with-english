/**
 * The student profile kept on this device (`wordrain:student`), version 2:
 * a name, a pixel avatar, and every class joined, one of them "active" (the
 * class a round's result is saved for). Version 1 (round 2–6) held a single
 * class and is converted on read, so nobody types anything again.
 *
 * The version number is there for the day the profile moves to an account
 * (round 7 step 2): an uploaded profile says what shape it is.
 */
import { AVATAR_COLORS, AVATAR_KINDS, type AvatarColor, type AvatarKind } from './avatars';

export const PROFILE_VERSION = 2;
export const PROFILE_KEY = 'wordrain:student';

export interface ClassMembership {
  /** the code as typed (normalized) */
  code: string;
  classId: string;
  className: string;
  /** the class owner's Cognito sub, copied into each saved result */
  teacher: string | null;
  /** ISO time the class was added on this device ('' for one converted from version 1) */
  joinedAt: string;
}

export interface Avatar {
  kind: AvatarKind;
  color: AvatarColor;
}

export interface StudentProfile {
  v: typeof PROFILE_VERSION;
  name: string;
  avatar: Avatar;
  classes: ClassMembership[];
  /** the class results are saved for; null = none */
  activeClassId: string | null;
}

export const DEFAULT_AVATAR: Avatar = { kind: AVATAR_KINDS[0]!, color: AVATAR_COLORS[0]! };

export function emptyProfile(): StudentProfile {
  return { v: PROFILE_VERSION, name: '', avatar: { ...DEFAULT_AVATAR }, classes: [], activeClassId: null };
}

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);

function parseMembership(v: unknown): ClassMembership | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const classId = str(o.classId);
  if (!classId) return null;
  return { code: str(o.code) ?? '', classId, className: str(o.className) ?? '', teacher: str(o.teacher), joinedAt: str(o.joinedAt) ?? '' };
}

function parseAvatar(v: unknown): Avatar {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const kind = (AVATAR_KINDS as readonly unknown[]).includes(o.kind) ? (o.kind as AvatarKind) : DEFAULT_AVATAR.kind;
  const color = (AVATAR_COLORS as readonly unknown[]).includes(o.color) ? (o.color as AvatarColor) : DEFAULT_AVATAR.color;
  return { kind, color };
}

/**
 * Any stored profile → version 2. Version 1 was
 * `{ name, code, classId, className, teacher }`: its class (if the code had
 * been found) becomes the only, active class. Anything unreadable → empty.
 */
export function parseProfile(raw: unknown): StudentProfile {
  if (!raw || typeof raw !== 'object') return emptyProfile();
  const o = raw as Record<string, unknown>;
  const name = str(o.name) ?? '';
  if (Array.isArray(o.classes)) {
    const classes: ClassMembership[] = [];
    for (const c of o.classes) {
      const m = parseMembership(c);
      if (m && !classes.some((x) => x.classId === m.classId)) classes.push(m);
    }
    const active = str(o.activeClassId);
    return {
      v: PROFILE_VERSION,
      name,
      avatar: parseAvatar(o.avatar),
      classes,
      activeClassId: active && classes.some((c) => c.classId === active) ? active : (classes[0]?.classId ?? null),
    };
  }
  // version 1: one class at most
  const old = parseMembership({ ...o, joinedAt: '' });
  return {
    v: PROFILE_VERSION,
    name,
    avatar: { ...DEFAULT_AVATAR },
    classes: old ? [{ ...old, className: old.className || old.code }] : [],
    activeClassId: old?.classId ?? null,
  };
}

/** The class results go to now, or null. */
export function activeClass(p: StudentProfile): ClassMembership | null {
  return p.classes.find((c) => c.classId === p.activeClassId) ?? null;
}

/** Join a class (it becomes the active one). Joining one already in the list only makes it active. */
export function addClass(p: StudentProfile, m: Omit<ClassMembership, 'joinedAt'> & { joinedAt?: string }, now = new Date()): StudentProfile {
  const known = p.classes.find((c) => c.classId === m.classId);
  if (known) return { ...p, activeClassId: known.classId };
  const joined: ClassMembership = { ...m, joinedAt: m.joinedAt ?? now.toISOString() };
  return { ...p, classes: [...p.classes, joined], activeClassId: joined.classId };
}

/** Leave a class; if it was the active one, the first remaining class becomes active. */
export function removeClass(p: StudentProfile, classId: string): StudentProfile {
  const classes = p.classes.filter((c) => c.classId !== classId);
  const activeClassId = p.activeClassId === classId ? (classes[0]?.classId ?? null) : p.activeClassId;
  return { ...p, classes, activeClassId };
}

export function setActiveClass(p: StudentProfile, classId: string | null): StudentProfile {
  if (classId !== null && !p.classes.some((c) => c.classId === classId)) return p;
  return { ...p, activeClassId: classId };
}
