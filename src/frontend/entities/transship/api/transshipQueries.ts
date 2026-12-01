import { defineQuery } from '@/shared/api';
import type { ShuttleNotice, TransshipRow } from '../model/types';
import { getOptions, getPrintBanner, listNotices, listRows } from './transshipApi';

/** Truy vấn của màn Trung chuyển. Dòng / thông báo: staleTime 0 — điều phối nhiều người cùng làm nên LUÔN tải lại khi mở (vẫn hiện ngay bản cũ). */
export const transshipQueries = {
  /** Dòng trung chuyển theo ngày; '' = tất cả ngày. */
  rows: (date: string) => defineQuery({ queryKey: ['transship', 'rows', date], queryFn: ({ signal }) => listRows(date, signal), staleTime: 0 }),
  /**
   * Mọi dòng (tất cả ngày) cho ô tìm kiếm thanh trên khu Đặt vé — tìm khách Rước liền còn chờ. Chỉ gọi khi `enabled` (có quyền xem Trung chuyển
   * và đang gõ tìm); không thì [] và không gọi API. Giữ 1 phút để gõ tiếp không tải lại.
   */
  searchRows: (enabled: boolean) =>
    defineQuery({
      queryKey: ['transship', 'searchRows', enabled],
      queryFn: ({ signal }) => (enabled ? listRows('', signal) : Promise.resolve([] as TransshipRow[])),
      staleTime: 60_000,
    }),
  /** Thông báo Phòng vé (TC-20) — chỉ người có transship_assign (`enabled` = false → [], không gọi API). */
  notices: (enabled: boolean) =>
    defineQuery({
      queryKey: ['transship', 'notices', enabled],
      queryFn: ({ signal }) => (enabled ? listNotices(signal) : Promise.resolve([] as ShuttleNotice[])),
      staleTime: 0,
    }),
  /** Lựa chọn của form (tài xế, xe, trạm, xe đã gán cho tài xế) — xe đã gán đổi khi Gán, nên mọi lần ghi đều đánh dấu cũ. */
  options: () => defineQuery({ queryKey: ['transship', 'options'], queryFn: ({ signal }) => getOptions(signal) }),
  printBanner: () => defineQuery({ queryKey: ['transship', 'printBanner'], queryFn: ({ signal }) => getPrintBanner(signal) }),
};
