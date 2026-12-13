/**
 * The role picked on the boot screen, remembered on this device
 * (`wordrain:role`). A signed-in teacher/admin who picked "Giáo viên" goes
 * straight to /teacher next time; "Xem như học sinh" switches back.
 */
import { readJson, writeJson, type Store } from './localStore';

export type Role = 'student' | 'teacher';
export const ROLE_KEY = 'wordrain:role';

export function loadRole(store: Store | null): Role | null {
  const v = readJson<unknown>(store, ROLE_KEY, null);
  return v === 'student' || v === 'teacher' ? v : null;
}

export function saveRole(store: Store | null, role: Role) {
  writeJson(store, ROLE_KEY, role);
}

/**
 * What the boot screen does on the home page: ask, or (a teacher who chose
 * "Giáo viên" before and is still signed in to a staff account) go to /teacher.
 */
export function bootRoute(saved: Role | null, isStaff: boolean): 'ask' | 'teacher' {
  return saved === 'teacher' && isStaff ? 'teacher' : 'ask';
}
