import { bulkCall, asRow, asRows, nullIfEmpty, optNum, optStr, optTime, reqBool, reqEnum, reqNum, reqNumList, reqStr, request } from '@/shared/api';
import type { Row } from '@/shared/api';
import { stripTimeSuffix } from '@/shared/lib';
import { sortTripsByDay } from '../model/lib';
import type {
  CancelReason,
  CrewInput,
  TemplateInput,
  Trip,
  TripAudit,
  TripFilters,
  TripInput,
  TripPage,
  TripPlanInput,
  TripStatus,
  TripTemplate,
} from '../model/types';

/**
 * API module Phơi xe (Plan/ERD_Phoi). Đây là HỢP ĐỒNG ĐỀ XUẤT cho backend — tên trường JSON theo cột ERD (snake_case).
 * Phạm vi dữ liệu (user_scopes / data.scope_all) backend lọc sẵn: danh sách chỉ gồm phơi người dùng được thấy.
 *   GET    /admin/trips?date&direction_id&route_id&status&q&limit&offset
 *                                            → có limit: { items, total } — lọc + sắp + cắt trang phía server, cùng thứ tự trang Phơi xe
 *                                              (sortTripsByDay; status = TripDisplayKey; q = tên, mã PX…, giờ HH:MM, biển số, tên loại xe).
 *                                              Không có limit: mảng mọi phơi (kể cả đã hủy), kèm pickup_station_ids THEO THỨ TỰ ĐI (trip_pickup_station.seq — cột MỚI;
 *                                              chưa có seq thì theo sort_order), tên người tạo / sửa,
 *                                              seat_total + seat_empty (tính từ sơ đồ + vé; null khi chưa có số liệu).
 *   POST   /admin/trips                      → tạo phơi đơn (template_id null). code, status = 'open', layout_id (sơ đồ mặc định của loại xe),
 *                                              from_region_id / to_region_id (từ hướng) do backend gán.
 *   PATCH  /admin/trips/:id                  → sửa đủ trường của form; chỉ khi status = 'open' (khác → 409 TRIP_LOCKED).
 *                                              Đổi direction_id được nếu hướng mới chứa hướng cũ (422 DIRECTION_LOCKED); đã có vé thì cùng tỉnh đến,
 *                                              trạm đi cũ giữ làm trạm nhận thêm (409 TRIP_HAS_TICKETS). Đổi xe / tài xế / phụ xe ghi trip_events.
 *   PATCH  /admin/trips/:id/crew             { vehicle_id, driver_id, helper_id } → đổi xe / tài xế / phụ xe khi status = 'open' | 'reopened'
 *                                              (trip.change_crew), ghi trip_events kèm reopen_id nếu đang re-open.
 *   POST   /admin/trips/:id/cancel           { cancel_reason_id, cancel_note } → hủy; chỉ khi status = 'open' và phơi KHÔNG còn vé
 *                                              (còn → 409 TRIP_HAS_TICKETS, message nêu số vé). Ghi cancelled_at / by + trip_events.
 *   GET    /admin/trip-templates             → phơi mẫu (kể cả đang tắt), kèm pickup_station_ids (theo seq như trên).
 *   POST/PATCH gửi pickup_station_ids theo thứ tự người dùng tick / đổi ▲▼: backend lưu vị trí trong mảng (1, 2, 3…) vào cột seq.
 *   POST   /admin/trip-templates · PATCH /admin/trip-templates/:id · DELETE /admin/trip-templates/:id (409 IN_USE nếu cần giữ lịch sử
 *                                              trips.template_id — khi đó PATCH { is_active: false }).
 *   POST   /admin/trip-templates/generate    { template_ids, from_date, to_date } → tạo phơi từ phơi mẫu cho từng ngày (giữ giờ chạy, trạm,
 *                                              loại xe, trạm nhận thêm; xe / tài xế để trống). Trả { created, skipped } — skipped = phơi cùng
 *                                              phơi mẫu + ngày đã tồn tại (không tạo trùng).
 *   GET    /admin/cancel-reasons?applies_to=trip → lý do hủy phơi.
 * Lỗi: 422 VALIDATION_ERROR (trạm không thuộc tỉnh của hướng, tài xế sai loại…), 409 như trên.
 */

const STATUSES = ['open', 'departed', 'reopened', 'cancelled'] as const;
const APPLIES = ['ticket', 'trip', 'no_pickup'] as const;

const toAudit = (r: Row): TripAudit => ({
  createdAt: optTime(r, 'created_at'),
  createdByName: optStr(r, 'created_by_name'),
  updatedAt: optTime(r, 'updated_at'),
  updatedByName: optStr(r, 'updated_by_name'),
});

/** Cột date → YYYY-MM-DD, time → HH:MM (Postgres trả "07:30:00"). */
const toDate = (r: Row, key: string) => reqStr(r, key).slice(0, 10);
const toTime = (r: Row, key: string) => reqStr(r, key).slice(0, 5);

const toTrip = (r: Row): Trip => ({
  id: reqNum(r, 'id'),
  code: reqStr(r, 'code'),
  templateId: optNum(r, 'template_id'),
  directionId: reqNum(r, 'direction_id'),
  routeId: reqNum(r, 'route_id'),
  fromStationId: reqNum(r, 'from_station_id'),
  toStationId: reqNum(r, 'to_station_id'),
  departDate: toDate(r, 'depart_date'),
  departTime: toTime(r, 'depart_time'),
  vehicleTypeId: reqNum(r, 'vehicle_type_id'),
  layoutId: optNum(r, 'layout_id'),
  name: stripTimeSuffix(reqStr(r, 'name')),
  note: optStr(r, 'note'),
  durationMin: optNum(r, 'duration_min'),
  status: reqEnum<TripStatus>(r, 'status', STATUSES),
  vehicleId: optNum(r, 'vehicle_id'),
  driverId: optNum(r, 'driver_id'),
  helperId: optNum(r, 'helper_id'),
  pickupStationIds: reqNumList(r, 'pickup_station_ids'),
  departedAt: optTime(r, 'departed_at'),
  cancelledAt: optTime(r, 'cancelled_at'),
  cancelReasonId: optNum(r, 'cancel_reason_id'),
  cancelNote: optStr(r, 'cancel_note'),
  seatTotal: optNum(r, 'seat_total'),
  seatEmpty: optNum(r, 'seat_empty'),
  ...toAudit(r),
});

const toTemplate = (r: Row): TripTemplate => ({
  id: reqNum(r, 'id'),
  code: reqStr(r, 'code'),
  directionId: reqNum(r, 'direction_id'),
  routeId: reqNum(r, 'route_id'),
  fromStationId: reqNum(r, 'from_station_id'),
  toStationId: reqNum(r, 'to_station_id'),
  departTime: toTime(r, 'depart_time'),
  vehicleTypeId: reqNum(r, 'vehicle_type_id'),
  name: stripTimeSuffix(reqStr(r, 'name')),
  note: optStr(r, 'note'),
  durationMin: optNum(r, 'duration_min'),
  isActive: reqBool(r, 'is_active'),
  pickupStationIds: reqNumList(r, 'pickup_station_ids'),
  ...toAudit(r),
});

const toReason = (r: Row): CancelReason => ({
  id: reqNum(r, 'id'),
  code: reqStr(r, 'code'),
  label: reqStr(r, 'label'),
  appliesTo: reqEnum(r, 'applies_to', APPLIES),
  sortOrder: reqNum(r, 'sort_order'),
  isActive: reqBool(r, 'is_active'),
});

const planBody = (i: TripPlanInput) => ({
  direction_id: i.directionId,
  route_id: i.routeId,
  from_station_id: i.fromStationId,
  to_station_id: i.toStationId,
  depart_time: i.departTime,
  vehicle_type_id: i.vehicleTypeId,
  name: i.name.trim(),
  note: nullIfEmpty(i.note),
  duration_min: i.durationMin,
  pickup_station_ids: i.pickupStationIds,
});
const crewBody = (i: CrewInput) => ({ vehicle_id: i.vehicleId, driver_id: i.driverId, helper_id: i.helperId });
const tripBody = (i: TripInput) => ({ ...planBody(i), depart_date: i.departDate, ...crewBody(i) });
const templateBody = (i: TemplateInput) => ({ ...planBody(i), is_active: i.isActive });

/* ---------- trips ---------- */

const qs = (params: Record<string, string | number>) => {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== '') u.set(k, String(v));
  const s = u.toString();
  return s ? `?${s}` : '';
};

/**
 * Một trang phơi theo bộ lọc (lọc / sắp / cắt trang do backend làm). Backend chưa phân trang (trả mảng) thì tự sắp + cắt trang tại đây
 * để trang vẫn dùng được — khi đó KHÔNG lọc (chỉ dùng cho kho giả tĩnh của test e2e / backend cũ).
 */
export async function listTripPage(f: TripFilters, p: { page: number; pageSize: number }, signal?: AbortSignal): Promise<TripPage> {
  const offset = (p.page - 1) * p.pageSize;
  const params = { date: f.date, direction_id: f.directionId, route_id: f.routeId, status: f.status, q: f.q.trim(), limit: p.pageSize, offset };
  const r = await request(`/admin/trips${qs(params)}`, { signal });
  if (Array.isArray(r)) {
    const all = sortTripsByDay(asRows(r).map(toTrip), Date.now());
    return { items: all.slice(offset, offset + p.pageSize), total: all.length };
  }
  const row = asRow(r);
  return { items: asRows(row.items ?? []).map(toTrip), total: reqNum(row, 'total') };
}
export const createTrip = async (i: TripInput): Promise<void> => void (await request('/admin/trips', { method: 'POST', body: tripBody(i) }));
export const updateTrip = async (id: number, i: TripInput): Promise<void> => void (await request(`/admin/trips/${id}`, { method: 'PATCH', body: tripBody(i) }));
export const changeCrew = async (id: number, i: CrewInput): Promise<void> =>
  void (await request(`/admin/trips/${id}/crew`, { method: 'PATCH', body: crewBody(i) }));
export const cancelTrip = async (id: number, reasonId: number, note: string): Promise<void> =>
  void (await request(`/admin/trips/${id}/cancel`, { method: 'POST', body: { cancel_reason_id: reasonId, cancel_note: nullIfEmpty(note) } }));
/** A3: hủy nhiều phơi trong MỘT request (backend chạy lần lượt) → kết quả từng id. */
export const cancelTrips = (ids: number[], reasonId: number, note: string) =>
  bulkCall('/admin/trips/cancel-many', { ids, cancel_reason_id: reasonId, cancel_note: nullIfEmpty(note) });

/* ---------- trip_templates ---------- */

export const listTemplates = async (signal?: AbortSignal): Promise<TripTemplate[]> =>
  asRows(await request('/admin/trip-templates', { signal })).map(toTemplate);
export const createTemplate = async (i: TemplateInput): Promise<void> =>
  void (await request('/admin/trip-templates', { method: 'POST', body: templateBody(i) }));
export const updateTemplate = async (id: number, i: TemplateInput): Promise<void> =>
  void (await request(`/admin/trip-templates/${id}`, { method: 'PATCH', body: templateBody(i) }));
export const deleteTemplate = async (id: number): Promise<void> => void (await request(`/admin/trip-templates/${id}`, { method: 'DELETE' }));

/** Tạo phơi từ phơi mẫu cho từng ngày trong khoảng → số phơi đã tạo / bỏ qua (đã có). */
export async function generateTrips(templateIds: number[], fromDate: string, toDate: string): Promise<{ created: number; skipped: number }> {
  const r = asRow(
    await request('/admin/trip-templates/generate', { method: 'POST', body: { template_ids: templateIds, from_date: fromDate, to_date: toDate } }),
  );
  return { created: reqNum(r, 'created'), skipped: optNum(r, 'skipped') ?? 0 };
}

/* ---------- cancel_reasons ---------- */

export const listTripCancelReasons = async (signal?: AbortSignal): Promise<CancelReason[]> =>
  asRows(await request('/admin/cancel-reasons?applies_to=trip', { signal })).map(toReason);
