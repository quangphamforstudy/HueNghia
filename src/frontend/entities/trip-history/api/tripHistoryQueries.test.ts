import { describe, expect, it } from 'vitest';
import { tripHistoryQueries } from './tripHistoryQueries';

const f = { q: '', from: '2026-11-01', to: '2026-11-05' };

describe('tripHistoryQueries', () => {
  it('khoá có bộ lọc + trang (bỏ hàm setPage của useServerPaged ra khỏi khoá)', () => {
    const ps = { page: 2, pageSize: 50, setPage: () => undefined };
    expect(tripHistoryQueries.departures(f, ps).queryKey).toEqual(['tripHistory', 'departures', f, { page: 2, pageSize: 50 }]);
    expect(tripHistoryQueries.departures(f, { page: 1, pageSize: 50 }).queryKey).not.toEqual(tripHistoryQueries.departures(f, ps).queryKey);
    expect(tripHistoryQueries.departures(f, ps).queryKey).not.toEqual(tripHistoryQueries.reopens(f, ps).queryKey);
  });

  it('diễn biến trong ngày: chưa chọn ngày → rỗng, không gọi API', async () => {
    await expect(tripHistoryQueries.daily('', '').queryFn({ signal: new AbortController().signal })).resolves.toEqual([]);
  });
});
