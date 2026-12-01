import { asRow, asRows, nullIfEmpty, optNum, optRows, optStr, optTime, reqBool, reqEnum, reqNum, reqStr, reqStrList, request } from '@/shared/api';
import type { Row } from '@/shared/api';
import type { BookedTicket, BookingInput, PopularRoute, RegionOption, RouteStations, SeatCell, SiteInfo, StationChoice, TripOffer, TripSearch } from '../model/types';

/**
 * API trang KHÁCH HÀNG (Plan/ERD_KhachHang) — HỢP ĐỒNG ĐỀ XUẤT cho backend, tên trường JSON bám cột ERD (snake_case). Mọi đường dẫn nằm dưới
 * `/public/*`: KHÔNG cần đăng nhập, không dùng cookie phiên nhân viên, chỉ trả dữ liệu đang bật (active) và không lộ thông tin nội bộ
 * (xe, tài xế, giá vốn, khách khác).
 *   GET  /public/site                          → { hotline, email, company_name, slogan, offices: [{ name, address }] }
 *   GET  /public/regions                       → [{ id, name }] (region.active, theo sort_order)
 *   GET  /public/popular-routes                → [{ id, label, from_region_id, to_region_id, from_name, to_name, min_price|null, vehicle_types[] }]
 *   GET  /public/route-stations?from_region_id&to_region_id
 *                                              → { pickups: [{ id, name, address, kind: 'main'|'shuttle' }], dropoffs: [{ ... kind: 'main' }] }
 *   GET  /public/trips?from_region_id&to_region_id&date&pickup_station_id&dropoff_station_id
 *                                              → [{ id, depart_time, duration_min|null, vehicle_type, amenities[], price, seats_empty, seats_total, from_station, to_station }]
 *                                                (chỉ phơi open, không phải phơi mẫu; lọc theo ERD_KhachHang mục 5; sắp theo giờ đi)
 *   GET  /public/trips/:id/seats               → [{ code, floor: 'down'|'up'|'extra'|'sub', taken, price }] (bỏ ghế ẩn; taken gồm cả vé hold còn hạn)
 *   POST /public/bookings                      → vé vừa tạo (BookedTicket, snake_case). Lỗi: 409 SEAT_TAKEN (ghế vừa bị người khác lấy), 409 TRIP_CLOSED,
 *                                                422 (dữ liệu sai). SĐT được backend chuẩn hoá 0xxxxxxxxx.
 *   GET  /public/tickets/lookup?ticket_no&phone → BookedTicket; 404 NOT_FOUND khi không khớp (không phân biệt "sai mã" với "sai SĐT").
 */

/* ---------- mapping ---------- */

const toSite = (r: Row): SiteInfo => ({
  hotline: optStr(r, 'hotline'),
  email: optStr(r, 'email'),
  companyName: optStr(r, 'company_name'),
  slogan: optStr(r, 'slogan'),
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
  dropoffName: optStr(r, 'dropoff_name'),
  passengerName: optStr(r, 'passenger_name'),
  phone: optStr(r, 'phone'),
  total: reqNum(r, 'total'),
  holdUntil: optTime(r, 'hold_until'),
});

/* ---------- gọi API ---------- */

export const getSite = async (signal?: AbortSignal): Promise<SiteInfo> => toSite(asRow(await request('/public/site', { signal })));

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

export const getTripSeats = async (tripId: number, signal?: AbortSignal): Promise<SeatCell[]> =>
  asRows(await request(`/public/trips/${tripId}/seats`, { signal })).map(toSeat);

export async function createBooking(i: BookingInput): Promise<BookedTicket> {
  const r = await request('/public/bookings', {
    method: 'POST',
    body: {
      trip_id: i.tripId,
      seat_codes: i.seatCodes,
      pickup_station_id: i.pickupStationId,
      dropoff_station_id: i.dropoffStationId,
      passenger_name: i.name.trim(),
      phone: i.phone.trim(),
      email: nullIfEmpty(i.email),
      note: nullIfEmpty(i.note),
    },
  });
  return toBookedTicket(asRow(r));
}

export async function lookupTicket(ticketNo: string, phone: string, signal?: AbortSignal): Promise<BookedTicket> {
  const qs = new URLSearchParams({ ticket_no: ticketNo, phone });
  return toBookedTicket(asRow(await request(`/public/tickets/lookup?${qs}`, { signal })));
}
