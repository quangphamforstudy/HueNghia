import { asRow, asRows, optNum, optStr, optTime, reqNum, reqStr, request } from '@/shared/api';
import type { Row } from '@/shared/api';
import type { ParkingTicket, RateBand, RateConfig, ReceiveInput, TicketFilters, TicketPage } from '../model/types';

/**
 * API Giữ xe (Plan/ERD_GiuXe). HỢP ĐỒNG ĐỀ XUẤT cho backend — tên trường JSON theo cột ERD (snake_case); tiền là số nguyên đồng.
 * Khóa quyền: access_parking (xem / nhận xe / trả xe / in), manage_parking_rates (sửa bảng giá). Backend lấy người thao tác từ phiên và
 * tự kiểm quyền; frontend chỉ ẩn / chặn giao diện. Lỗi: 422 VALIDATION_ERROR, 403 FORBIDDEN, 404 NOT_FOUND, 409 (mã bên dưới).
 *
 * BẢNG GIÁ (PARKING_RATE_CONFIG singleton + PARKING_CONFIG_BAND)
 *   GET /admin/parking/rates → { updated_at, updated_by_name, bands[{ band_order, from_day, through_day, daily_rate_vnd, discount_vnd }] }
 *        Chưa thiết lập thì bands = [] và updated_at = null.
 *   PUT /admin/parking/rates { bands[{ from_day, through_day, daily_rate_vnd, discount_vnd }], expected_updated_at }
 *        Thay toàn bộ các khoảng theo thứ tự mảng (band_order = vị trí). Backend kiểm: khoảng đầu từ ngày 1, khoảng sau bắt đầu đúng mốc
 *        kết thúc của khoảng trước và kết thúc muộn hơn mốc đó. 409 STALE nếu expected_updated_at khác bản đang lưu.
 *
 * PHIẾU GIỮ XE (PARKING_TICKET + TICKET_RATE_SNAPSHOT + TICKET_BAND_SNAPSHOT)
 *   GET /admin/parking/tickets?q&status=parked|returned&limit&offset
 *        → { items[ticket], total, parked_count, returned_count }, mới nhất trước. q tìm theo mã phiếu / biển số / tên khách / SĐT
 *        (biển số so sánh không phân biệt dấu phân cách). total theo q + status; parked_count / returned_count chỉ theo q.
 *        ticket = { ticket_code, vehicle_type, license_plate, customer_name, phone, note, received_at_epoch_ms, received_by_name,
 *                   checkout_at_epoch_ms, returned_by_name, charged_days, subtotal_vnd, discount_vnd, total_vnd,
 *                   bands[{ band_order, from_day, through_day, daily_rate_vnd, discount_vnd }] }   (bands = bản chụp lúc nhận xe)
 *   POST /admin/parking/tickets { vehicle_type, license_plate, customer_name, phone, note } → ticket
 *        Backend cấp ticket_code (GX- + 8 ký tự hex viết hoa), chụp bảng giá hiện hành vào phiếu, ghi received_by từ phiên.
 *        409 RATES_NOT_SET nếu chưa có bảng giá; 409 PLATE_PARKED nếu biển số đang có phiếu chưa trả; 422 nếu xe máy / ô tô thiếu biển số.
 *   POST /admin/parking/tickets/:code/return { expected_charged_days } → ticket
 *        Backend tính charged_days, subtotal, discount, total từ bản chụp trên phiếu và ghi checkout, returned_by. 409 DAYS_CHANGED nếu
 *        expected_charged_days khác số ngày tính lúc trả (màn hình đã hiển thị số cũ) — frontend hiện lại số mới để người dùng xác nhận.
 *        409 ALREADY_RETURNED nếu phiếu đã trả. 422 nếu bản chụp không có khoảng nào phủ số ngày.
 */

const qs = (params: Record<string, string | number>) => {
  const s = new URLSearchParams(
    Object.entries(params)
      .filter(([, v]) => v !== '')
      .map(([k, v]) => [k, String(v)]),
  ).toString();
  return s ? `?${s}` : '';
};

const toBand = (r: Row): RateBand => ({
  fromDay: reqNum(r, 'from_day'),
  throughDay: reqNum(r, 'through_day'),
  dailyRate: reqNum(r, 'daily_rate_vnd'),
  discount: optNum(r, 'discount_vnd') ?? 0,
});
const toBands = (v: unknown): RateBand[] =>
  asRows(v ?? [])
    .sort((a, b) => reqNum(a, 'band_order') - reqNum(b, 'band_order'))
    .map(toBand);

const toTicket = (r: Row): ParkingTicket => ({
  code: reqStr(r, 'ticket_code'),
  vehicleType: reqStr(r, 'vehicle_type'),
  licensePlate: optStr(r, 'license_plate'),
  customerName: optStr(r, 'customer_name'),
  phone: optStr(r, 'phone'),
  note: optStr(r, 'note'),
  receivedAt: reqNum(r, 'received_at_epoch_ms'),
  receivedByName: optStr(r, 'received_by_name'),
  checkoutAt: optNum(r, 'checkout_at_epoch_ms'),
  returnedByName: optStr(r, 'returned_by_name'),
  chargedDays: optNum(r, 'charged_days'),
  subtotal: optNum(r, 'subtotal_vnd'),
  discount: optNum(r, 'discount_vnd'),
  total: optNum(r, 'total_vnd'),
  bands: toBands(r.bands),
});

export async function getRates(signal?: AbortSignal): Promise<RateConfig> {
  const r = asRow(await request('/admin/parking/rates', { signal }));
  return { bands: toBands(r.bands), updatedAt: optTime(r, 'updated_at'), updatedByName: optStr(r, 'updated_by_name'), version: optStr(r, 'updated_at') };
}

export const saveRates = async (bands: RateBand[], version: string) =>
  void (await request('/admin/parking/rates', {
    method: 'PUT',
    body: {
      bands: bands.map((b) => ({ from_day: b.fromDay, through_day: b.throughDay, daily_rate_vnd: b.dailyRate, discount_vnd: b.discount })),
      expected_updated_at: version || null,
    },
  }));

export async function listTickets(f: TicketFilters, p: { page: number; pageSize: number }, signal?: AbortSignal): Promise<TicketPage> {
  const r = asRow(await request(`/admin/parking/tickets${qs({ q: f.q.trim(), status: f.status, limit: p.pageSize, offset: (p.page - 1) * p.pageSize })}`, { signal }));
  return {
    items: asRows(r.items ?? []).map(toTicket),
    total: reqNum(r, 'total'),
    parkedCount: optNum(r, 'parked_count') ?? 0,
    returnedCount: optNum(r, 'returned_count') ?? 0,
  };
}

export async function receiveVehicle(i: ReceiveInput): Promise<ParkingTicket> {
  return toTicket(
    asRow(
      await request('/admin/parking/tickets', {
        method: 'POST',
        body: {
          vehicle_type: i.vehicleType,
          license_plate: i.licensePlate.trim().toUpperCase(),
          customer_name: i.customerName.trim(),
          phone: i.phone.trim(),
          note: i.note.trim(),
        },
      }),
    ),
  );
}

export async function returnVehicle(code: string, expectedChargedDays: number): Promise<ParkingTicket> {
  return toTicket(
    asRow(await request(`/admin/parking/tickets/${encodeURIComponent(code)}/return`, { method: 'POST', body: { expected_charged_days: expectedChargedDays } })),
  );
}
