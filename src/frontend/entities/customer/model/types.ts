/** Khách hàng — trang Admin > Khách hàng (ERD_DatVe: bảng customer + ticket, khóa view_customers). Xem + quản lý tài khoản đăng nhập của khách (C35, khóa manage_customer_accounts). Thời điểm là epoch ms. */

/** none = khách chưa đăng ký tài khoản (chỉ có vé quầy / vé cũ); active = đang dùng được; locked = bị nhân viên khóa. */
export const ACCOUNT_STATUSES = ['none', 'active', 'locked'] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

/** Tài khoản đăng nhập của khách đặt vé online (BACKEND_TODO C35). */
export interface CustomerAccountInfo {
  status: AccountStatus;
  phoneVerifiedAt: number | null;
  registeredAt: number | null;
  lastLoginAt: number | null;
  /** Lý do khóa (chỉ khi `locked`). */
  lockedReason: string;
  lockedAt: number | null;
}

/** Một khách (customer: gán theo SĐT chính) kèm số liệu suy từ vé hold / sold. */
export interface Customer {
  id: string;
  /** customer.customer_code — KH0001... */
  code: string;
  fullName: string;
  phone: string;
  /** Số chuyến đã đi (đếm vé hold / sold của khách). */
  tripCount: number;
  /** Tuyến hay đi nhất: trạm đi → trạm đến. */
  firstStop: string;
  lastStop: string;
  firstSeenAt: number | null;
  lastSeenAt: number | null;
  /** Số vé đã bán / đang đặt (hold) / đã hủy của khách (backend đếm theo vé, không theo ghế). */
  soldTicketsCount: number;
  bookedTicketsCount: number;
  cancelledTicketsCount: number;
  /** Tổng tiền của vé ĐÃ BÁN. Chỉ hiện số vé (không hiện số ghế): mỗi ghế là một vé (booking C16) nên số ghế trùng số vé. */
  soldAmount: number;
  account: CustomerAccountInfo;
}

/** Trạng thái vé trong chi tiết khách: đã đặt (hold), đã bán (sold), đã hủy (cancelled). Trạng thái khác (vd đã chuyển) không hiển thị. */
export type CustomerTicketStatus = 'hold' | 'sold' | 'cancelled';

/** Một vé của khách trong chi tiết khách (mọi trạng thái). */
export interface CustomerTicket {
  ticketId: string;
  ticketNo: string;
  status: string;
  tripName: string;
  departDate: string;
  departTime: string;
  firstStop: string;
  lastStop: string;
  seatCodes: string[];
  totalAmount: number;
}

/** Khách + toàn bộ vé của khách (GET /admin/customers/:id). */
export interface CustomerDetail extends Customer {
  tickets: CustomerTicket[];
}

export type CustomerSort = 'code' | 'trips';

/** Lọc theo tài khoản: all = mọi khách; has = đã có tài khoản (đang hoạt động hoặc bị khóa); locked = chỉ tài khoản bị khóa. */
export type AccountFilter = 'all' | 'has' | 'locked';

export interface CustomerFilters {
  q: string;
  sort: CustomerSort;
  /** Chỉ lấy khách có từ ngần này chuyến trở lên (tab Khách thường xuyên); 0 = không giới hạn. */
  minTrips: number;
  account: AccountFilter;
}

/** Khu vực rước khách chọn được từ danh mục (ticket.pickup_stop_id → điểm dừng → trạm). */
export interface PickupArea {
  stationName: string;
  stopName: string;
  /** Số lượt rước (vé hold / sold, loại khách khác Khách trạm). */
  pickups: number;
}

/** Điểm rước nhân viên GÕ TAY không chọn từ danh mục (pickup_stop_id NULL) — gom theo chữ đã nhập. */
export interface PickupUnmatched {
  text: string;
  pickups: number;
}

export interface PickupAreas {
  matched: PickupArea[];
  unmatched: PickupUnmatched[];
}

export interface Paged<T> {
  items: T[];
  total: number;
}
