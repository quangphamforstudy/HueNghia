import { asRow, asRows, optNum, optStr, optTime, reqEnum, reqId, reqNum, reqStr, reqStrList, request } from '@/shared/api';
import type { Row } from '@/shared/api';
import { ACCOUNT_STATUSES } from '../model/types';
import type { Customer, CustomerAccountInfo, CustomerDetail, CustomerFilters, CustomerTicket, Paged, PickupAreas } from '../model/types';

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
 *        Mỗi khách còn có sold_tickets_count, booked_tickets_count, cancelled_tickets_count (số vé), sold_amount (vé đã bán),
 *        (backend còn trả sold_seats_count, cancelled_seats_count — frontend không dùng vì mỗi ghế là một vé nên trùng số vé; các trường thiếu = 0).
 *   GET /admin/customers/:id
 *        → như một item ở trên + tickets[] (MỌI trạng thái): { ticket_id, ticket_no, status hold|sold|cancelled, trip_name, depart_date, depart_time,
 *        first_stop, last_stop, seat_codes[], total_amount }. Tên các trường của tickets[] là ĐỀ XUẤT — trường nào thiếu thì hiện trống.
 *        Tài khoản đăng nhập của khách (BACKEND_TODO C35): mỗi khách có thêm account{ status none|active|locked, phone_verified_at, registered_at, last_login_at,
 *        locked_reason, locked_at } (thiếu = none). Bộ lọc `account=has|locked` (bỏ trống = mọi khách; `total` đếm theo bộ lọc).
 *   POST /admin/customers/:id/account/lock { reason }   khóa tài khoản (bắt buộc lý do; thu hồi mọi phiên)  — khóa quyền manage_customer_accounts
 *   POST /admin/customers/:id/account/unlock             mở khóa
 *   POST /admin/customers/:id/account/force-reset        thu hồi phiên + vô hiệu mật khẩu; khách dùng "Quên mật khẩu" (OTP Zalo) để đặt lại
 *   PUT  /admin/customers/:id/phone { phone, reason }    đổi SĐT khi khách mất số (409 PHONE_IN_USE nếu SĐT mới thuộc khách khác)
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

const toAccount = (r: Row): CustomerAccountInfo => {
  const a = r.account == null ? null : asRow(r.account);
  return {
    status: a ? reqEnum(a, 'status', ACCOUNT_STATUSES) : 'none',
    phoneVerifiedAt: a ? optTime(a, 'phone_verified_at') : null,
    registeredAt: a ? optTime(a, 'registered_at') : null,
    lastLoginAt: a ? optTime(a, 'last_login_at') : null,
    lockedReason: a ? optStr(a, 'locked_reason') : '',
    lockedAt: a ? optTime(a, 'locked_at') : null,
  };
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
  soldAmount: optNum(r, 'sold_amount') ?? 0,
  account: toAccount(r),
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
    await request(`/admin/customers${qs({ q: f.q.trim(), sort: f.sort, min_trips: f.minTrips || '', account: f.account === 'all' ? '' : f.account, limit: p.pageSize, offset: (p.page - 1) * p.pageSize })}`, {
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

const accountPath = (id: string, action: string) => `/admin/customers/${encodeURIComponent(id)}/account/${action}`;

/** Khóa tài khoản đăng nhập của khách; `reason` bắt buộc. */
export async function lockCustomerAccount(id: string, reason: string): Promise<void> {
  await request(accountPath(id, 'lock'), { method: 'POST', body: { reason: reason.trim() } });
}
export async function unlockCustomerAccount(id: string): Promise<void> {
  await request(accountPath(id, 'unlock'), { method: 'POST' });
}
/** Buộc khách đặt lại mật khẩu: thu hồi mọi phiên, mật khẩu cũ hết dùng được (backend không trả mật khẩu tạm). */
export async function forceResetCustomerAccount(id: string): Promise<void> {
  await request(accountPath(id, 'force-reset'), { method: 'POST' });
}
/** Đổi SĐT của khách (khách mất số). `phone` đã chuẩn hoá ở nơi gọi. */
export async function changeCustomerPhone(id: string, phone: string, reason: string): Promise<void> {
  await request(`/admin/customers/${encodeURIComponent(id)}/phone`, { method: 'PUT', body: { phone, reason: reason.trim() } });
}
