import { defineQuery } from '@/shared/api';
import type { DailyEvent, TripHistoryFilters } from '../model/types';
import { listCancelled, listDaily, listDepartures, listReopens } from './tripHistoryApi';

type Pg = { page: number; pageSize: number };

/** Truy vấn của Phòng vé (lịch sử phơi) — khoá có đủ bộ lọc + trang (bỏ hàm setPage của useServerPaged); staleTime 0. */
export const tripHistoryQueries = {
  departures: (f: TripHistoryFilters, p: Pg) => {
    const page = { page: p.page, pageSize: p.pageSize };
    return defineQuery({ queryKey: ['tripHistory', 'departures', f, page], queryFn: ({ signal }) => listDepartures(f, page, signal), staleTime: 0 });
  },
  reopens: (f: TripHistoryFilters, p: Pg) => {
    const page = { page: p.page, pageSize: p.pageSize };
    return defineQuery({ queryKey: ['tripHistory', 'reopens', f, page], queryFn: ({ signal }) => listReopens(f, page, signal), staleTime: 0 });
  },
  cancelled: (f: TripHistoryFilters, p: Pg) => {
    const page = { page: p.page, pageSize: p.pageSize };
    return defineQuery({ queryKey: ['tripHistory', 'cancelled', f, page], queryFn: ({ signal }) => listCancelled(f, page, signal), staleTime: 0 });
  },
  /** Diễn biến trong ngày; chưa chọn ngày ('') → rỗng, không gọi API. */
  daily: (date: string, q: string) =>
    defineQuery({
      queryKey: ['tripHistory', 'daily', date, q],
      queryFn: ({ signal }) => (date ? listDaily(date, q, signal) : Promise.resolve<DailyEvent[]>([])),
      staleTime: 0,
    }),
};
