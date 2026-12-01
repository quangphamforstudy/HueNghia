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
  offices: Array<{ name: string; address: string }>;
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
}

export type TicketStatus = 'hold' | 'sold' | 'cancelled' | 'transferred';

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
  dropoffName: string;
  passengerName: string;
  phone: string;
  total: number;
  /** Hạn giữ chỗ (ms) khi status = hold; null = không giới hạn / không áp dụng. */
  holdUntil: number | null;
}
