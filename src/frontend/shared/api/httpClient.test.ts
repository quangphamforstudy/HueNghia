import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryObserver } from '@tanstack/react-query';
import { request } from './httpClient';
import { queryClient } from './queryClient';

const flush = () => new Promise((r) => setTimeout(r, 0));
const reply = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

afterEach(() => {
  queryClient.clear();
  vi.unstubAllGlobals();
});

describe('request: ghi bị 409 vì ghế vừa có người khác', () => {
  const watch = () => {
    const load = vi.fn(async () => 'sơ đồ');
    const observer = new QueryObserver(queryClient, { queryKey: ['ticket', 'seatMap', 1], queryFn: load, staleTime: 60_000 });
    return { load, off: observer.subscribe(() => undefined) };
  };

  it('SEAT_TAKEN / SEAT_HELD: lỗi vẫn ném cho nơi gọi, nhưng sơ đồ ghế đang mở được tải lại NGAY', async () => {
    for (const code of ['SEAT_TAKEN', 'SEAT_HELD']) {
      queryClient.clear();
      const { load, off } = watch();
      await flush();
      expect(load).toHaveBeenCalledTimes(1);
      vi.stubGlobal('fetch', reply(409, { error: { code, message: 'Ghế đã có người.' } }));
      await expect(request('/booking/tickets', { method: 'POST', body: {} })).rejects.toMatchObject({ status: 409, code });
      await flush();
      expect(load).toHaveBeenCalledTimes(2);
      off();
    }
  });

  it('409 mã khác (vd TRIP_LOCKED): chỉ đánh dấu cũ như mọi lần ghi, chưa tải lại ngay', async () => {
    const { load, off } = watch();
    await flush();
    vi.stubGlobal('fetch', reply(409, { error: { code: 'TRIP_LOCKED', message: 'Phơi đã khóa.' } }));
    await expect(request('/booking/tickets', { method: 'POST', body: {} })).rejects.toMatchObject({ code: 'TRIP_LOCKED' });
    await flush();
    expect(load).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryState(['ticket', 'seatMap', 1])?.isInvalidated).toBe(true);
    off();
  });
});
