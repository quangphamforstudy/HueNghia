import type { AccountFilter, AccountStatus } from './types';

/** Từ số chuyến này trở lên là "Khách thân thiết" (chủ chốt 07/12/2026: 6 chuyến; trước đó 5 chuyến từ 31/10/2026, bản cũ là 3). Tab Khách thường xuyên chỉ liệt kê nhóm này, khách vãng lai không liệt kê. */
export const LOYAL_MIN_TRIPS = 6;

/** Nhãn trạng thái tài khoản khách (huy hiệu ở danh sách / chi tiết). */
export const ACCOUNT_STATUS_LABEL: Record<AccountStatus, string> = { none: 'Chưa đăng ký', active: 'Đang hoạt động', locked: 'Đã khóa' };

/** Các mức lọc tài khoản ở tab Tài khoản khách. */
export const ACCOUNT_FILTER_OPTIONS: ReadonlyArray<{ value: AccountFilter; label: string }> = [
  { value: 'has', label: 'Đã có tài khoản' },
  { value: 'locked', label: 'Chỉ tài khoản bị khóa' },
];

/** Lý do khóa / đổi SĐT: bắt buộc, tối đa 200 ký tự (ghi vào nhật ký hoạt động). Trả câu báo lỗi, '' = hợp lệ. */
export const MAX_REASON_LENGTH = 200;
export function reasonError(reason: string): string {
  const v = reason.trim();
  if (!v) return 'Nhập lý do.';
  if (v.length > MAX_REASON_LENGTH) return `Lý do tối đa ${MAX_REASON_LENGTH} ký tự.`;
  return '';
}
