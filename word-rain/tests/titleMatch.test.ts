import { describe, expect, it } from 'vitest';
import { titleMatches } from '../app/utils/titleMatch';

describe('titleMatches', () => {
  it('accepts the exact title', () => {
    expect(titleMatches('Unit 1 – Family', 'Unit 1 – Family')).toBe(true);
  });

  it('ignores surrounding and repeated spaces', () => {
    expect(titleMatches('  Unit 1   Family ', 'Unit 1 Family')).toBe(true);
  });

  it('ignores letter case, including Vietnamese letters', () => {
    expect(titleMatches('BÀI ĐỌC SỐ 2', 'Bài đọc số 2')).toBe(true);
  });

  it('treats precomposed and decomposed Vietnamese as the same', () => {
    const decomposed = 'Tie\u0302\u0301ng Anh'; // e + circumflex + acute
    expect(titleMatches(decomposed, 'Tiếng Anh')).toBe(true);
  });

  it('rejects a partial or different title', () => {
    expect(titleMatches('Unit 1', 'Unit 10')).toBe(false);
    expect(titleMatches('Unit', 'Unit 1')).toBe(false);
    expect(titleMatches('', 'Unit 1')).toBe(false);
  });

  it('never matches an empty title', () => {
    expect(titleMatches('', '')).toBe(false);
    expect(titleMatches('   ', '  ')).toBe(false);
  });
});
