import { describe, expect, it } from 'vitest';
import { closingQueries } from './closingQueries';

const signal = new AbortController().signal;

describe('closingQueries', () => {
  it('không có quyền / phơi chưa khởi hành → không gọi API; cờ nằm trong khoá', async () => {
    await expect(closingQueries.pendingStaff(false).queryFn({ signal })).resolves.toEqual([]);
    await expect(closingQueries.tripReminders(false).queryFn({ signal })).resolves.toBeNull();
    await expect(closingQueries.shiftReminders(false).queryFn({ signal })).resolves.toBeNull();
    await expect(closingQueries.manifest(1, 'scheduled', false).queryFn({ signal })).resolves.toBeNull();
    expect(closingQueries.pendingStaff(false).queryKey).not.toEqual(closingQueries.pendingStaff(true).queryKey);
  });

  it('bảng kê theo phơi + trạng thái (Khởi hành / Re-open → tải lại); kết ca theo người', () => {
    expect(closingQueries.manifest(1, 'departed', true).queryKey).not.toEqual(closingQueries.manifest(1, 'reopened', true).queryKey);
    expect(closingQueries.manifest(1, 'departed', true).queryKey).not.toEqual(closingQueries.manifest(2, 'departed', true).queryKey);
    expect(closingQueries.shiftReport(null).queryKey).not.toEqual(closingQueries.shiftReport('u1').queryKey);
    expect(closingQueries.departPreview(1).staleTime).toBe(0);
  });
});
