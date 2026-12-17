import { describe, expect, it } from 'vitest';
import { assignItemIds, diffItems, isApproved, itemsBytes, LESSON_MAX_BYTES, lessonSizeProblem, lessonStatus, parseItems, parseSnapshot, summarizeChange } from '../app/utils/lessonDiff';

const w = (id: string, term: string, meaning = `nghĩa ${term}`, pos: string | null = null) => ({ id, term, meaning, pos });
let n = 0;
const newId = () => `new-${++n}`;

describe('lesson status', () => {
  it('a lesson from before round 8 (no status) counts as approved', () => {
    expect(lessonStatus({})).toBe('approved');
    expect(lessonStatus({ status: null })).toBe('approved');
    expect(isApproved({ status: 'pending' })).toBe(false);
    expect(lessonStatus({ status: 'rejected' })).toBe('rejected');
    expect(lessonStatus({ status: 'weird' })).toBe('approved');
  });
});

describe('parts of speech (round 11)', () => {
  it('assignItemIds always sends the pos key (the server refuses a list without it)', () => {
    const out = assignItemIds([{ term: 'beauty', meaning: 'vẻ đẹp', pos: 'noun' }, { term: 'run', meaning: 'chạy' }], [], newId);
    expect(out.map((x) => x.pos)).toEqual(['noun', null]);
    expect(out.every((x) => 'pos' in x)).toBe(true);
  });

  it('a changed part of speech is a change, and the summary says so', () => {
    const before = [w('1', 'apple', '(n) quả táo'), w('2', 'run', 'chạy')];
    const after = [w('1', 'apple', 'quả táo', 'noun'), w('2', 'run', 'chạy', 'verb')];
    expect(diffItems(before, after).changed).toHaveLength(2);
    expect(summarizeChange('A', before, 'A', after)).toBe('sửa 1 nghĩa, sửa 2 loại từ');
    // an item saved before round 11 (no key) equals one with pos null
    expect(diffItems([{ id: '1', term: 'a', meaning: 'b' }], [w('1', 'a', 'b')]).changed).toHaveLength(0);
  });

  it('parseItems keeps the part of speech, missing → null', () => {
    expect(parseItems([{ id: '1', term: 'a', meaning: 'b', pos: 'noun' }, { id: '2', term: 'c', meaning: 'd' }])).toEqual([w('1', 'a', 'b', 'noun'), w('2', 'c', 'd')]);
  });
});

describe('assignItemIds', () => {
  it('keeps the id of a word whose term did not change (case/spacing ignored), new ids otherwise', () => {
    n = 0;
    const prev = [w('a', 'apple'), w('b', 'look after')];
    const out = assignItemIds([{ term: 'Apple ', meaning: 'táo' }, { term: 'look  after', meaning: 'chăm sóc' }, { term: 'pear', meaning: 'lê' }], prev, newId);
    expect(out).toEqual([
      { id: 'a', term: 'Apple', meaning: 'táo', pos: null },
      { id: 'b', term: 'look  after', meaning: 'chăm sóc', pos: null },
      { id: 'new-1', term: 'pear', meaning: 'lê', pos: null },
    ]);
  });

  it('never gives one id to two words', () => {
    const out = assignItemIds([{ term: 'apple', meaning: '1' }, { term: 'apple', meaning: '2' }], [w('a', 'apple')], newId);
    expect(new Set(out.map((x) => x.id)).size).toBe(2);
  });
});

describe('diff and summary', () => {
  const before = [w('1', 'apple'), w('2', 'family'), w('3', 'school')];

  it('finds added, removed and changed words by id', () => {
    const after = [w('1', 'apple', 'quả táo'), w('3', 'schools', 'nghĩa school'), w('4', 'teacher')];
    const d = diffItems(before, after);
    expect(d.added.map((x) => x.id)).toEqual(['4']);
    expect(d.removed.map((x) => x.id)).toEqual(['2']);
    expect(d.changed.map((c) => c.after.id)).toEqual(['1', '3']);
    expect(summarizeChange('Unit 1', before, 'Unit 1', after)).toBe('+1 từ, −1 từ, sửa 1 từ, sửa 1 nghĩa');
  });

  it('says when nothing changed, a rename, a first save and a creation', () => {
    expect(summarizeChange('A', before, 'A', before)).toBe('không đổi gì');
    expect(summarizeChange('A', before, 'B', before)).toBe('đổi tên bài');
    expect(summarizeChange('A', null, 'A', before)).toBe('lưu theo cách mới, 3 từ');
    expect(summarizeChange(null, null, 'A', before)).toBe('Tạo bài 3 từ');
  });
});

describe('parsing AWSJSON', () => {
  it('reads items and snapshots from strings or objects, drops junk', () => {
    expect(parseItems(JSON.stringify([w('1', 'a'), { bad: 1 }]))).toEqual([w('1', 'a')]);
    expect(parseItems('{oops')).toBeNull();
    expect(parseItems(null)).toBeNull();
    expect(parseSnapshot({ title: 'T', items: [w('1', 'a')], status: 'pending' })).toEqual({ title: 'T', items: [w('1', 'a')], status: 'pending', folderId: null });
    expect(parseSnapshot('null')).toBeNull();
  });
});

describe('lesson size (audit D1)', () => {
  const item = (i: number, term: string, meaning: string) => ({ id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, term, meaning, pos: null });

  it('counts non-ASCII characters as up to 3 bytes (never under the real UTF-8 size)', () => {
    const items = [item(1, 'ăn', 'to eat – ăn uống'), item(2, 'cat', 'con mèo 🐱')];
    const utf8 = new TextEncoder().encode(JSON.stringify(items)).length;
    expect(itemsBytes(items)).toBeGreaterThanOrEqual(utf8);
    expect(itemsBytes([item(1, 'cat', 'cat')])).toBe(JSON.stringify([item(1, 'cat', 'cat')]).length);
  });

  it('a normal big lesson passes; the largest one the old limits allowed does not', () => {
    const normal = Array.from({ length: 300 }, (_, i) => item(i, `word number ${i}`, `nghĩa tiếng Việt của từ số ${i}, có dấu đầy đủ`));
    expect(lessonSizeProblem(normal)).toBeNull();
    const huge = Array.from({ length: 1000 }, (_, i) => item(i, 'w'.repeat(119) + (i % 10), 'nghĩa '.padEnd(300, 'ệ')));
    expect(itemsBytes(huge)).toBeGreaterThan(LESSON_MAX_BYTES);
    expect(lessonSizeProblem(huge)).toMatch(/tối đa 150 KB/);
  });

  it('the limit leaves room for a revision holding the list twice under 400 KB', () => {
    expect(2 * LESSON_MAX_BYTES + 20_000).toBeLessThan(400 * 1024);
  });
});
