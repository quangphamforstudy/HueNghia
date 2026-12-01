/** Khách hàng — trang Admin > Khách hàng (ERD_DatVe: bảng customer + ticket, khóa view_customers). Chỉ đọc. Thời điểm là epoch ms. */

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
  /** Số ghế và tổng tiền của vé ĐÃ BÁN; số ghế đã hủy. */
  soldSeatsCount: number;
  soldAmount: number;
  cancelledSeatsCount: number;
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

export interface CustomerFilters {
  q: string;
  sort: CustomerSort;
  /** Chỉ lấy khách có từ ngần này chuyến trở lên (tab Khách thường xuyên); 0 = không giới hạn. */
  minTrips: number;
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
