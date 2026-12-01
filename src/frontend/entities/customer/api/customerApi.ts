import { asRow, asRows, optNum, optStr, optTime, reqId, reqNum, reqStr, reqStrList, request } from '@/shared/api';
import type { Row } from '@/shared/api';
import type { Customer, CustomerDetail, CustomerFilters, CustomerTicket, Paged, PickupAreas } from '../model/types';

/**
 * API Khách hàng — trang Admin > Khách hàng (Plan/ERD_DatVe: customer + ticket, khóa view_customers). HỢP ĐỒNG ĐỀ XUẤT cho backend, chỉ ĐỌC.
 * Tên trường JSON theo cột ERD (snake_case). Khách gán theo SĐT chính (customer.phone UNIQUE); số liệu đếm từ vé hold / sold (không tính cancelled / transferred).
 * Phạm vi trạm theo người xem như các màn vé khác.
 *
 *   GET /admin/customers?q&sort=code|trips&min_trips&limit&offset
 *        → { items[{ customer_id, customer_code, full_name, phone, trip_count, first_stop, last_stop, first_seen_at, last_seen_at }], total }
 *        q tìm theo mã KH / tên / SĐT. sort = code (mã KH tăng dần, tab Danh sách) hoặc trips (số chuyến giảm dần, tab Khách thường xuyên).
 *        min_trips (tùy chọn) = chỉ lấy khách có trip_count >= giá trị này; tab Khách thường xuyên gửi 5 (khách thân thiết), khách vãng lai KHÔNG được liệt kê.
 *        total đếm theo bộ lọc này để phân trang đúng.
 *        first_stop → last_stop = cặp trạm đi - trạm đến xuất hiện NHIỀU NHẤT trong vé của khách. first_seen_at / last_seen_at = lần đầu / gần nhất có vé.
 *        Mỗi khách còn có sold_tickets_count, booked_tickets_count, cancelled_tickets_count (số vé), sold_seats_count, sold_amount (vé đã bán),
 *        cancelled_seats_count — frontend chưa cần các trường này thì vẫn đọc được (thiếu = 0).
 *   GET /admin/customers/:id
 *        → như một item ở trên + tickets[] (MỌI trạng thái): { ticket_id, ticket_no, status hold|sold|cancelled, trip_name, depart_date, depart_time,
 *        first_stop, last_stop, seat_codes[], total_amount }. Tên các trường của tickets[] là ĐỀ XUẤT — trường nào thiếu thì hiện trống.
 *   GET /admin/customers/pickup-areas?from&to
 *        → { matched[{ station_name, stop_name, pickups }], unmatched[{ text, pickups }] }
 *        Thống kê "Khu vực hay rước khách" (ERD_DatVe C29), chỉ tính vé hold / sold có guest_type khác Khách trạm, lọc theo ngày chạy của phơi (from / to, YYYY-MM-DD).
 *        matched: vé có ticket.pickup_stop_id → nhóm theo điểm dừng (stop_name) và trạm của điểm dừng (station_name), mỗi nhóm đếm vé, nhiều lượt nhất trước.
 *        unmatched: vé pickup_stop_id NULL (gõ tay hoặc vé cũ) → nhóm theo CHỮ pickup_address (bỏ khoảng trắng thừa, không phân biệt hoa thường), nhiều lượt nhất trước.
 */

const qs = (params: Record<string, string | number>) => {
  const s = new URLSearchParams(
    Object.entries(params)
      .filter(([, v]) => v !== '')
      .map(([k, v]) => [k, String(v)]),
  ).toString();
  return s ? `?${s}` : '';
};

const toCustomer = (r: Row): Customer => ({
  id: reqId(r, 'customer_id'),
  code: reqStr(r, 'customer_code'),
  fullName: optStr(r, 'full_name'),
  phone: reqStr(r, 'phone'),
  tripCount: optNum(r, 'trip_count') ?? 0,
  firstStop: optStr(r, 'first_stop'),
  lastStop: optStr(r, 'last_stop'),
  firstSeenAt: optTime(r, 'first_seen_at'),
  lastSeenAt: optTime(r, 'last_seen_at'),
  soldTicketsCount: optNum(r, 'sold_tickets_count') ?? 0,
  bookedTicketsCount: optNum(r, 'booked_tickets_count') ?? 0,
  cancelledTicketsCount: optNum(r, 'cancelled_tickets_count') ?? 0,
  soldSeatsCount: optNum(r, 'sold_seats_count') ?? 0,
  soldAmount: optNum(r, 'sold_amount') ?? 0,
  cancelledSeatsCount: optNum(r, 'cancelled_seats_count') ?? 0,
});
const toTicket = (r: Row): CustomerTicket => ({
  ticketId: String(r.ticket_id ?? ''),
  ticketNo: optStr(r, 'ticket_no'),
  status: optStr(r, 'status'),
  tripName: optStr(r, 'trip_name'),
  departDate: optStr(r, 'depart_date').slice(0, 10),
  departTime: optStr(r, 'depart_time').slice(0, 5),
  firstStop: optStr(r, 'first_stop'),
  lastStop: optStr(r, 'last_stop'),
  seatCodes: r.seat_codes == null ? [] : reqStrList(r, 'seat_codes'),
  totalAmount: optNum(r, 'total_amount') ?? 0,
});

export async function listCustomers(f: CustomerFilters, p: { page: number; pageSize: number }, signal?: AbortSignal): Promise<Paged<Customer>> {
  const r = asRow(
    await request(`/admin/customers${qs({ q: f.q.trim(), sort: f.sort, min_trips: f.minTrips || '', limit: p.pageSize, offset: (p.page - 1) * p.pageSize })}`, {
      signal,
    }),
  );
  return { items: asRows(r.items ?? []).map(toCustomer), total: reqNum(r, 'total') };
}

export async function getCustomer(id: string, signal?: AbortSignal): Promise<CustomerDetail> {
  const r = asRow(await request(`/admin/customers/${encodeURIComponent(id)}`, { signal }));
  return { ...toCustomer(r), tickets: asRows(r.tickets ?? []).map(toTicket) };
}

export async function getPickupAreas(from: string, to: string, signal?: AbortSignal): Promise<PickupAreas> {
  const r = asRow(await request(`/admin/customers/pickup-areas${qs({ from, to })}`, { signal }));
  return {
    matched: asRows(r.matched ?? []).map((x) => ({ stationName: optStr(x, 'station_name'), stopName: reqStr(x, 'stop_name'), pickups: reqNum(x, 'pickups') })),
    unmatched: asRows(r.unmatched ?? []).map((x) => ({ text: reqStr(x, 'text'), pickups: reqNum(x, 'pickups') })),
  };
}
