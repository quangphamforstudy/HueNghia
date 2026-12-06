import { asRow, asRows, nullIfEmpty, optNum, optRows, optStr, optTime, reqBool, reqEnum, reqNum, reqStr, reqStrList, request } from '@/shared/api';
import type { Row } from '@/shared/api';
import { DEFAULT_BOOKING_CUTOFF_MINUTES, DEFAULT_HOLD_MINUTES, DEFAULT_MAX_SEATS_PER_BOOKING, isOrderCode, MIN_HOLD_MINUTES } from '../model/lib';
import type { SiteSettingsForm } from '../model/siteSettings';
import { PAYMENT_STATUSES, ZALO_STATUSES } from '../model/types';
import type { BookedTicket, BookingInput, MyOrder, PaymentOrder, PaymentStart, PopularRoute, RegionOption, RouteStations, SeatCell, ShuttleOption, SiteInfo, SiteSettings, StationChoice, TripOffer, TripSearch, TripShuttles, ZaloStatus } from '../model/types';

/**
 * API trang KHÁCH HÀNG (Plan/ERD_KhachHang) — HỢP ĐỒNG ĐỀ XUẤT cho backend, tên trường JSON bám cột ERD (snake_case). Mọi đường dẫn nằm dưới
 * `/public/*`: KHÔNG cần đăng nhập, không dùng cookie phiên nhân viên, chỉ trả dữ liệu đang bật (active) và không lộ thông tin nội bộ
 * (xe, tài xế, giá vốn, khách khác).
 *   GET  /public/site                          → { hotline, email, company_name, slogan, max_seats, hold_minutes (cố định 15), online_payment_enabled,
 *                                                booking_cutoff_minutes (mặc định 60), offices: [{ name, address }] }
 *   GET  /public/regions                       → [{ id, name }] (region.active, theo sort_order)
 *   GET  /public/popular-routes                → [{ id, label, from_region_id, to_region_id, from_name, to_name, min_price|null, vehicle_types[] }]
 *   GET  /public/route-stations?from_region_id&to_region_id
 *                                              → { pickups: [{ id, name, address, kind: 'main'|'shuttle' }], dropoffs: [{ ... kind: 'main' }] }
 *   GET  /public/trips?from_region_id&to_region_id&date&pickup_station_id&dropoff_station_id
 *                                              → [{ id, depart_time, duration_min|null, vehicle_type, amenities[], price, seats_empty, seats_total, from_station, to_station }]
 *                                                (chỉ phơi open, không phải phơi mẫu; lọc theo ERD_KhachHang mục 5; sắp theo giờ đi)
 *   GET  /public/trips/:id/shuttle-stations?pickup_station_id&dropoff_station_id → { pickups: [{ id, name, address, price }], dropoffs: [{ ... }] } điểm trung chuyển đón / trả mà chuyến này nhận; price = giá ghế đơn
 *                                                của chuyến khi dùng điểm đó thay cho trạm chính (station_price của cặp trạm tương ứng); hai mảng rỗng = chuyến không có trung chuyển.
 *   GET  /public/trips/:id/seats?pickup_station_id&dropoff_station_id → [{ code, floor: 'down'|'up'|'extra'|'sub', taken, price }] (bỏ ghế ẩn; taken gồm cả vé hold còn hạn)
 *   POST /public/bookings                      → body thêm shuttle_pickup_station_id, shuttle_dropoff_station_id (null = không dùng trung chuyển); backend tính giá theo cặp trạm thật. Trả vé vừa tạo (BookedTicket, snake_case). Lỗi: 409 SEAT_TAKEN (ghế vừa bị người khác lấy), 409 TRIP_CLOSED,
 *                                                422 (dữ liệu sai). SĐT được backend chuẩn hoá 0xxxxxxxxx.
 *   POST /public/payment-orders/:code/pay      → { checkout_url, expires_at } địa chỉ cổng VNPAY (đơn đúng phiên khách tạo, còn chờ thanh toán). Lỗi: 409 ORDER_CLOSED
 *                                                (đơn đã đóng), 409 ORDER_EXPIRED (hết hạn giữ chỗ), 503 UNAVAILABLE (cổng chưa cấu hình / đặt vé online đang tắt).
 *   GET  /public/payment-orders/:code[?phone]  → { order_code, status, total_amount_vnd, hold_expires_at, paid_at, trip{ route_label, depart_date, depart_time, vehicle_type },
 *                                                contact_name, contact_phone (che), pickup_name, shuttle_pickup_name, shuttle_dropoff_name, dropoff_name, tickets[{ ticket_no, seat_codes, amount }] }.
 *                                                Đúng phiên tạo đơn thì xem được; khác phiên cần `phone` khớp (sai → 404 NOT_FOUND, thử sai nhiều lần bị chặn tạm).
 *   POST /public/payment-orders/:code/cancel   → đơn sau khi hủy (chỉ đúng phiên tạo đơn, chỉ đơn đang chờ; còn lại 409 ORDER_CLOSED).
 *   GET  /customer/orders (đăng nhập)           → [{ order_code, status, total_amount_vnd, created_at, hold_expires_at, trip{ route_label, depart_date, depart_time }, ticket_nos[], seat_codes[], zalo_status }]
 *   POST /customer/orders/:code/resend-zalo     → { zalo_status } (chỉ chủ đơn, đơn đã trả; 429 RATE_LIMITED). `zalo_status` còn có ở GET payment-orders/:code. BACKEND_TODO C36.
 *   GET  /public/tickets/lookup?(ticket_no|order_code)&phone → BookedTicket; 404 NOT_FOUND khi không khớp (không phân biệt "sai mã" với "sai SĐT").
 */

/* ---------- mapping ---------- */

const toSite = (r: Row): SiteInfo => ({
  hotline: optStr(r, 'hotline'),
  email: optStr(r, 'email'),
  companyName: optStr(r, 'company_name'),
  slogan: optStr(r, 'slogan'),
  maxSeats: optNum(r, 'max_seats') ?? DEFAULT_MAX_SEATS_PER_BOOKING,
  holdMinutes: optNum(r, 'hold_minutes') ?? DEFAULT_HOLD_MINUTES,
  onlinePaymentEnabled: r.online_payment_enabled == null ? true : reqBool(r, 'online_payment_enabled'),
  bookingCutoffMinutes: optNum(r, 'booking_cutoff_minutes') ?? DEFAULT_BOOKING_CUTOFF_MINUTES,
  offices: optRows(r, 'offices').map((o) => ({ name: reqStr(o, 'name'), address: optStr(o, 'address') })),
});

const toRegion = (r: Row): RegionOption => ({ id: reqNum(r, 'id'), name: reqStr(r, 'name') });

const toPopular = (r: Row): PopularRoute => ({
  id: reqNum(r, 'id'),
  label: reqStr(r, 'label'),
  fromRegionId: reqNum(r, 'from_region_id'),
  toRegionId: reqNum(r, 'to_region_id'),
  fromName: reqStr(r, 'from_name'),
  toName: reqStr(r, 'to_name'),
  minPrice: optNum(r, 'min_price'),
  vehicleTypes: r.vehicle_types == null ? [] : reqStrList(r, 'vehicle_types'),
});

const toStationChoice = (r: Row): StationChoice => ({
  id: reqNum(r, 'id'),
  name: reqStr(r, 'name'),
  address: optStr(r, 'address'),
  kind: reqEnum(r, 'kind', ['main', 'shuttle'] as const),
});

const toTrip = (r: Row): TripOffer => ({
  id: reqNum(r, 'id'),
  departTime: reqStr(r, 'depart_time').slice(0, 5),
  durationMin: optNum(r, 'duration_min'),
  vehicleType: reqStr(r, 'vehicle_type'),
  amenities: r.amenities == null ? [] : reqStrList(r, 'amenities'),
  price: reqNum(r, 'price'),
  seatsEmpty: reqNum(r, 'seats_empty'),
  seatsTotal: reqNum(r, 'seats_total'),
  fromStation: reqStr(r, 'from_station'),
  toStation: reqStr(r, 'to_station'),
});

const toShuttle = (r: Row): ShuttleOption => ({
  id: reqNum(r, 'id'),
  name: reqStr(r, 'name'),
  address: optStr(r, 'address'),
  price: reqNum(r, 'price'),
});

const toSeat = (r: Row): SeatCell => ({
  code: reqStr(r, 'code'),
  floor: reqEnum(r, 'floor', ['down', 'up', 'extra', 'sub'] as const),
  taken: reqBool(r, 'taken'),
  price: reqNum(r, 'price'),
});

export const toBookedTicket = (r: Row): BookedTicket => ({
  ticketNo: reqStr(r, 'ticket_no'),
  status: reqEnum(r, 'status', ['hold', 'sold', 'cancelled', 'transferred'] as const),
  routeLabel: reqStr(r, 'route_label'),
  departDate: reqStr(r, 'depart_date').slice(0, 10),
  departTime: reqStr(r, 'depart_time').slice(0, 5),
  vehicleType: reqStr(r, 'vehicle_type'),
  seatCodes: reqStrList(r, 'seat_codes'),
  pickupName: optStr(r, 'pickup_name'),
  shuttlePickupName: optStr(r, 'shuttle_pickup_name'),
  shuttleDropoffName: optStr(r, 'shuttle_dropoff_name'),
  dropoffName: optStr(r, 'dropoff_name'),
  passengerName: optStr(r, 'passenger_name'),
  phone: optStr(r, 'phone'),
  total: reqNum(r, 'total'),
  holdUntil: optTime(r, 'hold_until'),
  orderCode: optStr(r, 'order_code'),
  orderStatus: optStr(r, 'order_status'),
});

/* ---------- gọi API ---------- */

export const getSite = async (signal?: AbortSignal): Promise<SiteInfo> => toSite(asRow(await request('/public/site', { signal })));

/* ---------- Admin: cài đặt trang khách (quyền manage_hr) ---------- */

const toSiteSettings = (r: Row): SiteSettings => ({
  hotline: optStr(r, 'hotline'),
  email: optStr(r, 'email'),
  companyName: optStr(r, 'company_name'),
  slogan: optStr(r, 'slogan'),
  maxSeats: optNum(r, 'max_seats') ?? DEFAULT_MAX_SEATS_PER_BOOKING,
  onlinePaymentEnabled: r.online_payment_enabled == null ? true : reqBool(r, 'online_payment_enabled'),
  bookingCutoffMinutes: optNum(r, 'online_booking_cutoff_minutes') ?? DEFAULT_BOOKING_CUTOFF_MINUTES,
  maxOpenOrdersPerIp: optNum(r, 'online_max_open_orders_per_ip') ?? 3,
  maxOrdersPerIpPerHour: optNum(r, 'online_max_orders_per_ip_per_hour') ?? 10,
  captchaEnabled: r.online_captcha_enabled == null ? true : reqBool(r, 'online_captcha_enabled'),
  holdMinutes: optNum(r, 'online_hold_minutes') ?? DEFAULT_HOLD_MINUTES,
  minHoldMinutes: optNum(r, 'online_min_hold_minutes') ?? MIN_HOLD_MINUTES,
});

/**
 * GET /admin/site-settings → { hotline, email, company_name, slogan, max_seats, online_payment_enabled, online_booking_cutoff_minutes,
 * online_max_open_orders_per_ip, online_max_orders_per_ip_per_hour, online_captcha_enabled, online_hold_minutes (15, chỉ đọc), online_min_hold_minutes (5, chỉ đọc) }
 */
export const getSiteSettings = async (signal?: AbortSignal): Promise<SiteSettings> => toSiteSettings(asRow(await request('/admin/site-settings', { signal })));

/** PUT /admin/site-settings { hotline, email, company_name, slogan, max_seats, online_payment_enabled, online_booking_cutoff_minutes, online_max_open_orders_per_ip, online_max_orders_per_ip_per_hour, online_captcha_enabled } → cài đặt sau khi lưu. Sai → 422. Hạn giữ chỗ không gửi (cố định). */
export async function saveSiteSettings(f: SiteSettingsForm): Promise<SiteSettings> {
  const r = await request('/admin/site-settings', {
    method: 'PUT',
    body: {
      hotline: f.hotline.trim(),
      email: f.email.trim(),
      company_name: f.companyName.trim(),
      slogan: f.slogan.trim(),
      max_seats: Number(f.maxSeats),
      online_payment_enabled: f.onlinePaymentEnabled,
      online_booking_cutoff_minutes: Number(f.bookingCutoffMinutes),
      online_max_open_orders_per_ip: Number(f.maxOpenOrdersPerIp),
      online_max_orders_per_ip_per_hour: Number(f.maxOrdersPerIpPerHour),
      online_captcha_enabled: f.captchaEnabled,
    },
  });
  return toSiteSettings(asRow(r));
}

export const listRegions = async (signal?: AbortSignal): Promise<RegionOption[]> => asRows(await request('/public/regions', { signal })).map(toRegion);

export const listPopularRoutes = async (signal?: AbortSignal): Promise<PopularRoute[]> =>
  asRows(await request('/public/popular-routes', { signal })).map(toPopular);

export async function getRouteStations(fromRegionId: number, toRegionId: number, signal?: AbortSignal): Promise<RouteStations> {
  const r = asRow(await request(`/public/route-stations?from_region_id=${fromRegionId}&to_region_id=${toRegionId}`, { signal }));
  return { pickups: asRows(r.pickups).map(toStationChoice), dropoffs: asRows(r.dropoffs).map(toStationChoice) };
}

export async function searchTrips(s: TripSearch, pickupStationId: number, dropoffStationId: number, signal?: AbortSignal): Promise<TripOffer[]> {
  const qs = new URLSearchParams({
    from_region_id: String(s.fromRegionId),
    to_region_id: String(s.toRegionId),
    date: s.date,
    pickup_station_id: String(pickupStationId),
    dropoff_station_id: String(dropoffStationId),
  });
  return asRows(await request(`/public/trips?${qs}`, { signal })).map(toTrip);
}

/** Điểm đón / trả khách đã chọn: backend tính ghế còn trống và giá theo CHẶNG đó (thiếu thì tính cả tuyến). */
const segmentQuery = (pickupStationId: number, dropoffStationId: number) => new URLSearchParams({ pickup_station_id: String(pickupStationId), dropoff_station_id: String(dropoffStationId) });

export const getTripSeats = async (tripId: number, pickupStationId: number, dropoffStationId: number, signal?: AbortSignal): Promise<SeatCell[]> =>
  asRows(await request(`/public/trips/${tripId}/seats?${segmentQuery(pickupStationId, dropoffStationId)}`, { signal })).map(toSeat);

export async function getTripShuttles(tripId: number, pickupStationId: number, dropoffStationId: number, signal?: AbortSignal): Promise<TripShuttles> {
  const r = asRow(await request(`/public/trips/${tripId}/shuttle-stations?${segmentQuery(pickupStationId, dropoffStationId)}`, { signal }));
  return { pickups: asRows(r.pickups).map(toShuttle), dropoffs: asRows(r.dropoffs).map(toShuttle) };
}

export async function createBooking(i: BookingInput): Promise<BookedTicket> {
  const r = await request('/public/bookings', {
    method: 'POST',
    body: {
      trip_id: i.tripId,
      seat_codes: i.seatCodes,
      pickup_station_id: i.pickupStationId,
      dropoff_station_id: i.dropoffStationId,
      shuttle_pickup_station_id: i.shuttlePickupStationId,
      shuttle_dropoff_station_id: i.shuttleDropoffStationId,
      passenger_name: i.name.trim(),
      phone: i.phone.trim(),
      email: nullIfEmpty(i.email),
      note: nullIfEmpty(i.note),
    },
  });
  return toBookedTicket(asRow(r));
}

const toZalo = (r: Row): ZaloStatus => (r.zalo_status == null ? 'none' : reqEnum(r, 'zalo_status', ZALO_STATUSES));

const toPaymentOrder = (r: Row): PaymentOrder => {
  const trip = asRow(r.trip ?? {});
  return {
    orderCode: reqStr(r, 'order_code'),
    status: reqEnum(r, 'status', PAYMENT_STATUSES),
    totalAmount: reqNum(r, 'total_amount_vnd'),
    holdExpiresAt: optTime(r, 'hold_expires_at'),
    paidAt: optTime(r, 'paid_at'),
    routeLabel: optStr(trip, 'route_label'),
    departDate: optStr(trip, 'depart_date').slice(0, 10),
    departTime: optStr(trip, 'depart_time').slice(0, 5),
    vehicleType: optStr(trip, 'vehicle_type'),
    contactName: optStr(r, 'contact_name'),
    contactPhone: optStr(r, 'contact_phone'),
    pickupName: optStr(r, 'pickup_name'),
    shuttlePickupName: optStr(r, 'shuttle_pickup_name'),
    shuttleDropoffName: optStr(r, 'shuttle_dropoff_name'),
    dropoffName: optStr(r, 'dropoff_name'),
    tickets: optRows(r, 'tickets').map((t) => ({ ticketNo: optStr(t, 'ticket_no'), seatCodes: t.seat_codes == null ? [] : reqStrList(t, 'seat_codes'), amount: optNum(t, 'amount') ?? 0 })),
    zaloStatus: toZalo(r),
  };
};

const orderPath = (code: string) => `/public/payment-orders/${encodeURIComponent(code)}`;

/** Bắt đầu / thử lại thanh toán: trả địa chỉ cổng VNPAY (hết hạn giữ chỗ thì backend báo 409 ORDER_EXPIRED). */
export async function startPayment(orderCode: string): Promise<PaymentStart> {
  const r = asRow(await request(`${orderPath(orderCode)}/pay`, { method: 'POST' }));
  return { checkoutUrl: reqStr(r, 'checkout_url'), expiresAt: optTime(r, 'expires_at') };
}

/** Đọc đơn: khách đang giữ phiên tạo đơn thì không cần `phone`; mở ở máy khác thì gửi SĐT đã đặt. */
export async function getPaymentOrder(orderCode: string, phone?: string, signal?: AbortSignal): Promise<PaymentOrder> {
  const qs = phone ? `?${new URLSearchParams({ phone })}` : '';
  return toPaymentOrder(asRow(await request(`${orderPath(orderCode)}${qs}`, { signal })));
}

/** Đơn online của khách đang đăng nhập (mới nhất trước). Chưa đăng nhập → 401 (phiên khách, không ảnh hưởng phiên nhân viên). */
export async function listMyOrders(signal?: AbortSignal): Promise<MyOrder[]> {
  return asRows(await request('/customer/orders?limit=50', { signal })).map(
    (r): MyOrder => ({
      orderCode: reqStr(r, 'order_code'),
      status: reqEnum(r, 'status', PAYMENT_STATUSES),
      totalAmount: reqNum(r, 'total_amount_vnd'),
      createdAt: optTime(r, 'created_at'),
      holdExpiresAt: optTime(r, 'hold_expires_at'),
      routeLabel: optStr(asRow(r.trip ?? {}), 'route_label'),
      departDate: optStr(asRow(r.trip ?? {}), 'depart_date').slice(0, 10),
      departTime: optStr(asRow(r.trip ?? {}), 'depart_time').slice(0, 5),
      ticketNos: r.ticket_nos == null ? [] : reqStrList(r, 'ticket_nos'),
      seatCodes: r.seat_codes == null ? [] : reqStrList(r, 'seat_codes'),
      zaloStatus: toZalo(r),
    }),
  );
}

/** Gửi lại tin vé qua Zalo cho đơn đã thanh toán (chỉ chủ đơn; giới hạn 3 lần / giờ / đơn → 429 RATE_LIMITED). */
export async function resendZalo(orderCode: string): Promise<ZaloStatus> {
  return toZalo(asRow(await request(`/customer/orders/${encodeURIComponent(orderCode)}/resend-zalo`, { method: 'POST' })));
}

export async function cancelPaymentOrder(orderCode: string): Promise<PaymentOrder> {
  return toPaymentOrder(asRow(await request(`${orderPath(orderCode)}/cancel`, { method: 'POST' })));
}

/** Tra cứu bằng mã vé HOẶC mã đơn (backend nhận một trong hai, kèm SĐT). `code` đã chuẩn hoá; nhận ra mã đơn bằng `isOrderCode`. */
export async function lookupTicket(code: string, phone: string, signal?: AbortSignal): Promise<BookedTicket> {
  const qs = new URLSearchParams({ [isOrderCode(code) ? 'order_code' : 'ticket_no']: code, phone });
  return toBookedTicket(asRow(await request(`/public/tickets/lookup?${qs}`, { signal })));
}
