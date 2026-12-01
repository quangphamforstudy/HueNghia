import { describe, expect, it } from 'vitest';
import { ticketQueries } from './ticketQueries';

describe('khoá truy vấn có đủ tham số (thiếu → hai màn dùng nhầm dữ liệu của nhau)', () => {
  it('phơi theo ngày: khác ngày / khác điểm trung chuyển → khác khoá; không lọc = lọc rỗng', () => {
    const k = (date: string, f?: { pickupStopId?: number | null; dropoffStopId?: number | null }) => JSON.stringify(ticketQueries.trips(date, f).queryKey);
    expect(k('2026-11-05')).not.toBe(k('2026-11-06'));
    expect(k('2026-11-05', { pickupStopId: 1 })).not.toBe(k('2026-11-05', { dropoffStopId: 1 }));
    expect(k('2026-11-05')).toBe(k('2026-11-05', { pickupStopId: null, dropoffStopId: null }));
  });

  it('sơ đồ ghế theo phơi; chưa chọn phơi → null, không gọi API', async () => {
    expect(ticketQueries.seatMap(1).queryKey).not.toEqual(ticketQueries.seatMap(2).queryKey);
    await expect(ticketQueries.seatMap(null).queryFn({ signal: new AbortController().signal })).resolves.toBeNull();
  });

  it('gợi ý khách theo SĐT: khóa theo số gõ; dưới 3 số → [], không gọi API', async () => {
    expect(ticketQueries.customerSuggest('0912').queryKey).not.toEqual(ticketQueries.customerSuggest('09123').queryKey);
    await expect(ticketQueries.customerSuggest('09').queryFn({ signal: new AbortController().signal })).resolves.toEqual([]);
  });

  it('dữ liệu bán vé luôn tải lại khi mở (staleTime 0)', () => {
    expect(ticketQueries.trips('2026-11-05').staleTime).toBe(0);
    expect(ticketQueries.seatMap(1).staleTime).toBe(0);
  });
});
