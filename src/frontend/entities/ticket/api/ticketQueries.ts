import { defineQuery, OPERATION_WRITES } from '@/shared/api';
import type { TripAdvFilter } from '../model/types';
import {
  getHistoryFilters,
  getSeatMap,
  getSettings,
  getTicketTimeline,
  listAgents,
  listHistory,
  listStations,
  listStopOptions,
  listTrips,
  suggestCustomers,
} from './ticketApi';

/**
 * Truy vấn của màn Đặt vé. Phơi / sơ đồ ghế dùng chung giữa Đặt vé, Trung chuyển (gán phơi) và Đặt lại vé: mở lại một phơi / ngày đã xem
 * hiện ngay dữ liệu cũ trong lúc tải bản mới. staleTime 0: nhiều nhân viên cùng bán nên LUÔN tải lại khi mở (không tin bản đệm 30 giây).
 */
export const ticketQueries = {
  /** Phơi trong ngày; `filter` = hai ô điểm trung chuyển của Bộ lọc nâng cao (lọc ở máy chủ). */
  trips: (date: string, filter: Partial<Pick<TripAdvFilter, 'pickupStopId' | 'dropoffStopId'>> = {}) => {
    const pickupStopId = filter.pickupStopId ?? null;
    const dropoffStopId = filter.dropoffStopId ?? null;
    return defineQuery({
      queryKey: ['ticket', 'trips', date, pickupStopId, dropoffStopId],
      queryFn: ({ signal }) => listTrips(date, signal, { pickupStopId, dropoffStopId }),
      staleTime: 0,
    });
  },
  /** Sơ đồ ghế của phơi; chưa chọn phơi (null) → null. */
  seatMap: (tripId: number | null) =>
    defineQuery({
      queryKey: ['ticket', 'seatMap', tripId],
      queryFn: ({ signal }) => (tripId == null ? Promise.resolve(null) : getSeatMap(tripId, signal)),
      staleTime: 0,
    }),
  /**
   * "Tìm kiếm vé khách hàng" (Enter ở ô tìm kiếm thanh trên): vé còn hiệu lực khớp SĐT (kể cả SĐT phụ) / mã vé / tên bỏ dấu, thao tác gần nhất
   * trước — dùng API Lịch sử (đủ trạm đi / đến, loại khách, người đặt / bán cho thẻ vé). Từ khoá rỗng → [] (không gọi API).
   */
  customerSearch: (q: string) =>
    defineQuery({
      queryKey: ['ticket', 'customerSearch', q],
      queryFn: async ({ signal }) =>
        q.trim()
          ? (
              await listHistory(
                { q: q.trim(), date: '', directionId: null, routeId: null, hour: '', staffId: '', stationId: null, kind: '', page: 1, pageSize: 100 },
                signal,
              )
            ).items
          : [],
      staleTime: 0,
    }),
  /** Gợi ý khách theo SĐT: chỉ gọi khi đủ 3 số (ít hơn → [], không gọi API). */
  customerSuggest: (digits: string) =>
    defineQuery({
      queryKey: ['ticket', 'customerSuggest', digits],
      queryFn: ({ signal }) => (digits.length >= 3 ? suggestCustomers(digits, signal) : Promise.resolve([])),
    }),
  /** Tải ngay khi mở panel vé (không đợi bấm mở khối) để nút "Lịch sử vé (n)" có sẵn số lượng. */
  timeline: (ticketId: number) =>
    defineQuery({
      queryKey: ['ticket', 'timeline', ticketId],
      queryFn: ({ signal }) => getTicketTimeline(ticketId, signal),
      staleTime: 0,
    }),

  /* Danh mục cho màn Đặt vé (đại lý, trạm, điểm dừng, cấu hình, hướng / tuyến) — do Admin khai báo, không đổi khi bán vé (keepOnWrite). */
  agents: () => defineQuery({ queryKey: ['ticket', 'agents'], queryFn: ({ signal }) => listAgents(signal), keepOnWrite: OPERATION_WRITES }),
  stations: () => defineQuery({ queryKey: ['ticket', 'stations'], queryFn: ({ signal }) => listStations(signal), keepOnWrite: OPERATION_WRITES }),
  stopOptions: () => defineQuery({ queryKey: ['ticket', 'stopOptions'], queryFn: ({ signal }) => listStopOptions(signal), keepOnWrite: OPERATION_WRITES }),
  settings: () => defineQuery({ queryKey: ['ticket', 'settings'], queryFn: ({ signal }) => getSettings(signal), keepOnWrite: OPERATION_WRITES }),
  historyFilters: () =>
    defineQuery({ queryKey: ['ticket', 'historyFilters'], queryFn: ({ signal }) => getHistoryFilters(signal), keepOnWrite: OPERATION_WRITES }),
};
