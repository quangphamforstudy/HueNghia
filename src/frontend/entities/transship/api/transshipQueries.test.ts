import { describe, expect, it } from 'vitest';
import { transshipQueries } from './transshipQueries';

describe('transshipQueries', () => {
  it('khoá theo ngày ("" = tất cả ngày); luôn tải lại khi mở (staleTime 0)', () => {
    expect(transshipQueries.rows('').queryKey).not.toEqual(transshipQueries.rows('2026-11-05').queryKey);
    expect(transshipQueries.rows('').staleTime).toBe(0);
  });
});
