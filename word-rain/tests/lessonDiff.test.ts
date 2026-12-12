import { describe, expect, it } from 'vitest';
import { assignItemIds, diffItems, isApproved, lessonStatus, parseItems, parseSnapshot, summarizeChange } from '../app/utils/lessonDiff';

const w = (id: string, term: string, meaning = `nghĩa ${term}`) => ({ id, term, meaning });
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

describe('assignItemIds', () => {
  it('keeps the id of a word whose term did not change (case/spacing ignored), new ids otherwise', () => {
    n = 0;
    const prev = [w('a', 'apple'), w('b', 'look after')];
    const out = assignItemIds([{ term: 'Apple ', meaning: 'táo' }, { term: 'look  after', meaning: 'chăm sóc' }, { term: 'pear', meaning: 'lê' }], prev, newId);
    expect(out).toEqual([
      { id: 'a', term: 'Apple', meaning: 'táo' },
      { id: 'b', term: 'look  after', meaning: 'chăm sóc' },
      { id: 'new-1', term: 'pear', meaning: 'lê' },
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
