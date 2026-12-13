import { describe, expect, it } from 'vitest';
import { isApproved, isDeleted, isInReview, lessonStatus, STATUS_LABEL } from '../app/utils/lessonDiff';

describe('deleted lessons (audit D2)', () => {
  it('"deleted" is its own status: not approved, not in review', () => {
    const d = { status: 'deleted' };
    expect(lessonStatus(d)).toBe('deleted');
    expect(isApproved(d)).toBe(false);
    expect(isInReview(d)).toBe(false);
    expect(isDeleted(d)).toBe(true);
    expect(STATUS_LABEL.deleted).toBe('Đã xoá');
    expect(isInReview({ status: 'pending' }) && isInReview({ status: 'rejected' })).toBe(true);
    expect(isApproved({ status: null })).toBe(true);
  });
});
