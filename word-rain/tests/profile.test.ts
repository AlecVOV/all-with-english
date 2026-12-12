import { describe, expect, it } from 'vitest';
import { activeClass, addClass, emptyProfile, parseProfile, removeClass, setActiveClass } from '../app/utils/profile';

const c = (classId: string, className = classId.toUpperCase()) => ({ code: `CODE${classId}`, classId, className, teacher: `t-${classId}` });
const NOW = new Date('2026-12-12T08:00:00Z');

describe('student profile with several classes', () => {
  it('joining a new class keeps the old one (the round 6 bug) and makes the new one active', () => {
    let p = addClass(emptyProfile(), c('9a1'), NOW);
    p = addClass(p, c('cl-tieng-anh'), NOW);
    expect(p.classes.map((x) => x.classId)).toEqual(['9a1', 'cl-tieng-anh']);
    expect(activeClass(p)?.classId).toBe('cl-tieng-anh');
    expect(p.classes[0]!.joinedAt).toBe(NOW.toISOString());
  });

  it('typing a code already joined only switches to it', () => {
    let p = addClass(emptyProfile(), c('a'), NOW);
    p = addClass(p, c('b'), NOW);
    p = addClass(p, c('a'), NOW);
    expect(p.classes).toHaveLength(2);
    expect(p.activeClassId).toBe('a');
  });

  it('switches the active class only to a class in the list', () => {
    const p = addClass(addClass(emptyProfile(), c('a'), NOW), c('b'), NOW);
    expect(setActiveClass(p, 'a').activeClassId).toBe('a');
    expect(setActiveClass(p, 'zzz').activeClassId).toBe('b');
    expect(setActiveClass(p, null).activeClassId).toBeNull();
  });

  it('leaving the active class activates the first one left, or none', () => {
    let p = addClass(addClass(emptyProfile(), c('a'), NOW), c('b'), NOW);
    p = removeClass(p, 'b');
    expect(p.activeClassId).toBe('a');
    p = removeClass(p, 'a');
    expect(p).toMatchObject({ classes: [], activeClassId: null });
  });

  it('leaving another class keeps the active one', () => {
    const p = removeClass(addClass(addClass(emptyProfile(), c('a'), NOW), c('b'), NOW), 'a');
    expect(p.activeClassId).toBe('b');
  });
});

describe('reading stored profiles', () => {
  it('version 1 with a found class → one class, active', () => {
    const p = parseProfile({ name: 'Lan', code: 'K7B2QX', classId: 'c-1', className: '7A', teacher: 'sub' });
    expect(p.classes).toEqual([{ code: 'K7B2QX', classId: 'c-1', className: '7A', teacher: 'sub', joinedAt: '' }]);
    expect(p.activeClassId).toBe('c-1');
  });

  it('version 1 with a code that was never found → no class', () => {
    expect(parseProfile({ name: 'Lan', code: 'ZZZZZZ', classId: null }).classes).toEqual([]);
  });

  it('version 2 drops broken and duplicate classes and repairs a stale active id', () => {
    const p = parseProfile({
      v: 2,
      name: 'Minh',
      avatar: { kind: 'robot', color: 'not-a-colour' },
      classes: [c('a'), { classId: 5 }, c('a'), c('b')],
      activeClassId: 'gone',
    });
    expect(p.classes.map((x) => x.classId)).toEqual(['a', 'b']);
    expect(p.activeClassId).toBe('a');
    expect(p.avatar).toEqual({ kind: 'robot', color: 'cyan' });
  });

  it('anything else → an empty profile', () => {
    expect(parseProfile(null)).toEqual(emptyProfile());
    expect(parseProfile('text')).toEqual(emptyProfile());
  });
});
