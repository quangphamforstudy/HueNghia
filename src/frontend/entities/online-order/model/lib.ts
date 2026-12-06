import type { OnlineOrderStatus } from './types';

export type OrderTone = 'blue' | 'green' | 'off' | 'red';

/** Nhãn + màu huy hiệu của trạng thái đơn. `needs_refund` (tiền về mà đơn đã đóng) là trạng thái cần nhân viên chú ý nên tô đỏ. */
export const ORDER_STATUS: Record<OnlineOrderStatus, { label: string; tone: OrderTone }> = {
  awaiting_payment: { label: 'Chờ thanh toán', tone: 'blue' },
  paid: { label: 'Đã thanh toán', tone: 'green' },
  expired: { label: 'Hết hạn giữ chỗ', tone: 'off' },
  cancelled: { label: 'Đã hủy', tone: 'off' },
  needs_refund: { label: 'Cần hoàn tiền', tone: 'red' },
  refunded: { label: 'Đã hoàn tiền', tone: 'off' },
};

export const orderStatusLabel = (s: string): string => (s in ORDER_STATUS ? ORDER_STATUS[s as OnlineOrderStatus].label : s || '—');

const TXN_STATUS: Record<string, string> = {
  created: 'Mới tạo',
  pending: 'Chờ khách trả',
  succeeded: 'Thành công',
  failed: 'Thất bại',
  cancelled: 'Khách hủy / đóng',
  expired: 'Hết hạn',
};
export const txnStatusLabel = (s: string): string => TXN_STATUS[s] ?? (s || '—');

const DISPOSITION: Record<string, string> = {
  applied_to_order: 'Đã ghi nhận cho đơn',
  duplicate_payment: 'Thu trùng (cần hoàn)',
  late_payment: 'Tiền về muộn (cần hoàn)',
};
export const dispositionLabel = (s: string): string => DISPOSITION[s] ?? '';

const REFUND_STATUS: Record<string, string> = {
  requested: 'Chờ gửi cổng',
  submitted: 'Đã gửi cổng',
  succeeded: 'Đã hoàn',
  failed: 'Cổng từ chối',
  needs_reconciliation: 'Cần đối soát với cổng',
};
export const refundStatusLabel = (s: string): string => REFUND_STATUS[s] ?? (s || '—');

const REFUND_ORIGIN: Record<string, string> = { duplicate_payment: 'Thu trùng', late_payment: 'Tiền về muộn' };
export const refundOriginLabel = (s: string): string => REFUND_ORIGIN[s] ?? (s || '—');

/** Đơn cần người xử lý: tiền về mà không ghi nhận được cho đơn, hoặc hoàn tiền chưa xong. */
export const needsAttention = (status: OnlineOrderStatus): boolean => status === 'needs_refund';
