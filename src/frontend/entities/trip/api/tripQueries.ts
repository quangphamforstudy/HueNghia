import { defineQuery, OPERATION_WRITES } from '@/shared/api';
import type { TripFilters } from '../model/types';
import { listTemplates, listTripCancelReasons, listTripPage } from './tripApi';

export const tripQueries = {
  /**
   * Một trang phơi của màn Phơi xe theo bộ lọc (phân trang phía server) — đổi theo nghiệp vụ (khởi hành, Re-open, bán vé) nên mọi lần ghi
   * đều đánh dấu cũ; staleTime 0: mở lại là tải lại (vẫn hiện ngay bản cũ) vì thứ tự "quá giờ" đổi theo giờ hiện tại.
   */
  trips: (f: TripFilters, p: { page: number; pageSize: number }) => {
    const page = { page: p.page, pageSize: p.pageSize };
    return defineQuery({ queryKey: ['trip', 'trips', f, page], queryFn: ({ signal }) => listTripPage(f, page, signal), staleTime: 0 });
  },
  /** Phơi mẫu, lý do hủy phơi — danh mục Admin (keepOnWrite). */
  templates: () => defineQuery({ queryKey: ['trip', 'templates'], queryFn: ({ signal }) => listTemplates(signal), keepOnWrite: OPERATION_WRITES }),
  cancelReasons: () =>
    defineQuery({ queryKey: ['trip', 'cancelReasons'], queryFn: ({ signal }) => listTripCancelReasons(signal), keepOnWrite: OPERATION_WRITES }),
};
