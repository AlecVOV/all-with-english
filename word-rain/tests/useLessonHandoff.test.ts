import { describe, expect, it } from 'vitest';
import { parseOnlyIds, useLessonHandoff } from '../app/composables/useLessonHandoff';

describe('parseOnlyIds', () => {
  it('splits a comma list and drops blanks and duplicates', () => {
    expect(parseOnlyIds('a,b, ,a,c')).toEqual(['a', 'b', 'c']);
  });

  it('accepts a repeated query parameter', () => {
    expect(parseOnlyIds(['a,b', 'c'])).toEqual(['a', 'b', 'c']);
  });

  it('means "every card" when missing or empty', () => {
    expect(parseOnlyIds(undefined)).toBeNull();
    expect(parseOnlyIds('')).toBeNull();
    expect(parseOnlyIds(' , ')).toBeNull();
  });
});

describe('useLessonHandoff', () => {
  it('hands over the last played lesson only for the same id', () => {
    const h = useLessonHandoff();
    const lesson = { id: 'set-1', title: 'Unit 1', words: [{ id: 'w1', term: 'apple', meaning: 'táo' }] };
    h.remember(lesson);
    expect(useLessonHandoff().recall('set-1')).toBe(lesson);
    expect(useLessonHandoff().recall('set-2')).toBeNull();
  });
});
