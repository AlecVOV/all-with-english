import { describe, expect, it } from 'vitest';
import { bootRoute, loadRole, saveRole } from '../app/utils/role';

const store = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

describe('remembered role', () => {
  it('saves and reads back; ignores junk', () => {
    const s = store();
    expect(loadRole(s)).toBeNull();
    saveRole(s, 'teacher');
    expect(loadRole(s)).toBe('teacher');
    s.setItem('wordrain:role', '"boss"');
    expect(loadRole(s)).toBeNull();
  });

  it('goes straight to /teacher only for a signed-in teacher/admin who chose it', () => {
    expect(bootRoute('teacher', true)).toBe('teacher');
    expect(bootRoute('teacher', false)).toBe('ask');
    expect(bootRoute('student', true)).toBe('ask');
    expect(bootRoute(null, true)).toBe('ask');
  });
});
