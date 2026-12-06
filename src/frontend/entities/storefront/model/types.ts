/**
 * Trang KHÁCH HÀNG (đặt vé online, không cần đăng nhập) — model frontend ánh xạ Plan/ERD_KhachHang: region, station, route, trip,
 * trip_seat, vehicle_type + amenity, station_price, ticket, site_setting. Khách chỉ ĐỌC danh mục đã bật (active) và tạo vé; mọi giá lấy từ
 * backend (station_price / trip_seat.price), frontend không tự tính giá nghiệp vụ ngoài tổng = đơn giá × số ghế để hiển thị.
 */

/** site_setting + văn phòng (station.address) — hiện ở thanh trên và chân trang. */
export interface SiteInfo {
  hotline: string;
  email: string;
  companyName: string;
  slogan: string;
  /** Số ghế tối đa một lần đặt (admin chỉnh ở Cài đặt trang khách; backend mặc định 10). */
  maxSeats: number;
  /** Số phút giữ chỗ vé online chưa thanh toán: CỐ ĐỊNH 15, admin không sửa (ERD_ThanhToanOnline T5). */
  holdMinutes: number;
  /** Bật / tắt đặt vé online (`online_payment_enabled`). */
  onlinePaymentEnabled: boolean;
  /** Đóng bán online trước giờ khởi hành bấy nhiêu phút (`online_booking_cutoff_minutes`, mặc định 60). */
  bookingCutoffMinutes: number;
  offices: Array<{ name: string; address: string }>;
}

/** Cài đặt trang khách (admin sửa ở Nhân sự › Cài đặt trang khách) — các trường nhập tay của SiteInfo + giới hạn đặt vé online. */
export interface SiteSettings {
  hotline: string;
  email: string;
  companyName: string;
  slogan: string;
  maxSeats: number;
  onlinePaymentEnabled: boolean;
  bookingCutoffMinutes: number;
  /** Chống lạm dụng khi không xác thực (R13): số đơn chờ thanh toán cùng lúc tối đa mỗi IP. */
  maxOpenOrdersPerIp: number;
  /** Số đơn tạo tối đa mỗi IP mỗi giờ. */
  maxOrdersPerIpPerHour: number;
  /** Bật captcha ẩn khi phiên / IP bị nghi ngờ. */
  captchaEnabled: boolean;
  /** Chỉ đọc (backend từ chối ghi giá trị khác): hạn giữ chỗ cố định, hạn giữ tối thiểu để còn tạo đơn. */
  holdMinutes: number;
  minHoldMinutes: number;
}

/** region đang bật — ô Điểm đi / Điểm đến. */
export interface RegionOption {
  id: number;
  name: string;
}

/**
 * Điểm đón / trả của một cặp tỉnh. `main` = lên (xuống) tại trạm (route_from_station / route_to_station);
 * `shuttle` = có trung chuyển (route_pickup_station) — chỉ có ở điểm đón.
 */
export interface StationChoice {
  id: number;
  name: string;
  address: string;
  kind: 'main' | 'shuttle';
}

/**
 * Điểm trung chuyển của MỘT chuyến (khách chọn ở bước Hành khách, từ danh sách có sẵn — không nhập tay).
 * `price` = giá ghế đơn của chuyến khi dùng điểm này thay cho trạm chính (station_price của cặp trạm tương ứng); có thể khác `TripOffer.price`.
 */
export interface ShuttleOption {
  id: number;
  name: string;
  address: string;
  price: number;
}

/** Điểm trung chuyển của một chuyến: đón (trước khi lên xe chính) và trả (sau khi xuống xe chính). */
export interface TripShuttles {
  pickups: ShuttleOption[];
  dropoffs: ShuttleOption[];
}

export interface RouteStations {
  pickups: StationChoice[];
  dropoffs: StationChoice[];
}

/** Thẻ "Tuyến phổ biến": route đang bật theo route.sort_order + giá thấp nhất từ station_price. */
export interface PopularRoute {
  id: number;
  label: string;
  fromRegionId: number;
  toRegionId: number;
  fromName: string;
  toName: string;
  /** null = chưa có giá. */
  minPrice: number | null;
  /** Tên loại xe có featured_for_trip = true. */
  vehicleTypes: string[];
}

/** Điều kiện tìm chuyến: tỉnh đi / tỉnh đến (hướng) + ngày. */
export interface TripSearch {
  fromRegionId: number;
  toRegionId: number;
  /** YYYY-MM-DD */
  date: string;
}

/** Một chuyến hiển thị cho khách (trip + giá + số chỗ trống suy ra). */
export interface TripOffer {
  id: number;
  /** HH:MM */
  departTime: string;
  /** trip.duration_min — giờ đến = giờ đi + thời lượng. null = chưa khai báo (không hiện giờ đến). */
  durationMin: number | null;
  vehicleType: string;
  amenities: string[];
  /** Giá ghế đơn (đồng). */
  price: number;
  seatsEmpty: number;
  seatsTotal: number;
  fromStation: string;
  toStation: string;
}

export type SeatFloor = 'down' | 'up' | 'extra' | 'sub';

/** trip_seat của một chuyến; `taken` = đã có vé / đang giữ (ghế ẩn không gửi sang khách). */
export interface SeatCell {
  code: string;
  floor: SeatFloor;
  taken: boolean;
  /** trip_seat.price — bản chụp lúc sinh ghế. */
  price: number;
}

/** Thông tin hành khách ở bước đặt vé. */
export interface PassengerInput {
  name: string;
  phone: string;
  email: string;
  note: string;
}

export interface BookingInput extends PassengerInput {
  tripId: number;
  seatCodes: string[];
  pickupStationId: number;
  dropoffStationId: number;
  /** Điểm đón / trả bằng xe trung chuyển (tuỳ chọn); null = khách tự đến điểm lên xe / tự đi từ điểm xuống xe. */
  shuttlePickupStationId: number | null;
  shuttleDropoffStationId: number | null;
}

export type TicketStatus = 'hold' | 'sold' | 'cancelled' | 'transferred';

/** Trạng thái đơn thanh toán online (payment_order.status). */
export const PAYMENT_STATUSES = ['awaiting_payment', 'paid', 'expired', 'cancelled', 'needs_refund', 'refunded'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/** Đơn thanh toán online của khách (GET /public/payment-orders/:code). SĐT đã bị backend che 4 số giữa. Thời điểm là epoch ms. */
/** Trạng thái tin vé gửi qua Zalo (ZNS): none = chưa phát sinh (đơn chưa trả), pending = đang gửi, sent = đã gửi, failed = gửi lỗi (BACKEND_TODO C36). */
export const ZALO_STATUSES = ['none', 'pending', 'sent', 'failed'] as const;
export type ZaloStatus = (typeof ZALO_STATUSES)[number];

/** Một dòng "Vé của tôi": đơn online của khách đang đăng nhập (GET /customer/orders). */
export interface MyOrder {
  orderCode: string;
  status: PaymentStatus;
  totalAmount: number;
  createdAt: number | null;
  holdExpiresAt: number | null;
  routeLabel: string;
  /** YYYY-MM-DD */
  departDate: string;
  /** HH:MM */
  departTime: string;
  ticketNos: string[];
  seatCodes: string[];
  zaloStatus: ZaloStatus;
}

export interface PaymentOrder {
  orderCode: string;
  status: PaymentStatus;
  totalAmount: number;
  /** Hạn giữ chỗ khi còn vé đang giữ; null khi đơn đã đóng. */
  holdExpiresAt: number | null;
  paidAt: number | null;
  routeLabel: string;
  /** YYYY-MM-DD */
  departDate: string;
  /** HH:MM */
  departTime: string;
  vehicleType: string;
  contactName: string;
  contactPhone: string;
  pickupName: string;
  shuttlePickupName: string;
  shuttleDropoffName: string;
  dropoffName: string;
  tickets: Array<{ ticketNo: string; seatCodes: string[]; amount: number }>;
  zaloStatus: ZaloStatus;
}

/** Kết quả bắt đầu thanh toán: địa chỉ cổng VNPAY để chuyển khách sang. */
export interface PaymentStart {
  checkoutUrl: string;
  expiresAt: number | null;
}

/** Vé sau khi đặt / tra cứu (ticket + chuyến + trạm). */
export interface BookedTicket {
  ticketNo: string;
  status: TicketStatus;
  routeLabel: string;
  /** YYYY-MM-DD */
  departDate: string;
  /** HH:MM */
  departTime: string;
  vehicleType: string;
  seatCodes: string[];
  pickupName: string;
  /** Điểm đón / trả bằng xe trung chuyển; rỗng = không dùng. */
  shuttlePickupName: string;
  shuttleDropoffName: string;
  dropoffName: string;
  passengerName: string;
  phone: string;
  total: number;
  /** Hạn giữ chỗ (ms) khi status = hold; null = không giới hạn / không áp dụng. */
  holdUntil: number | null;
  /** Mã đơn thanh toán online chứa vé này; '' khi backend không trả (vé cũ / quầy). */
  orderCode: string;
  /** Trạng thái đơn (awaiting_payment | paid | expired | cancelled | needs_refund | refunded); '' khi không có đơn. */
  orderStatus: string;
}
