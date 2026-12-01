import { asRow, asRows, nullIfEmpty, optNum, optRows, optStr, optTime, reqBool, reqEnum, reqNum, reqStr, reqStrList, request } from '@/shared/api';
import type { Row } from '@/shared/api';
import { LEG_STATUSES } from '../model/types';
import type {
  AssignedTickets,
  AssignInput,
  LegState,
  LegTarget,
  LegUpdateInput,
  NoteEdit,
  PickupInput,
  PrintBatch,
  ShuttleNotice,
  TransshipOptions,
  TransshipRow,
} from '../model/types';

/**
 * API module Trung chuyển (Plan/ERD_Trungchuyen, giai đoạn 2, cập nhật TC-20 / TC-21 ngày 29/10/2026). HỢP ĐỒNG ĐỀ XUẤT cho backend —
 * tên trường JSON theo cột ERD (snake_case). Mọi thao tác ghi đi qua các hàm DB theo chức năng (cùng nguyên tắc B26): backend lấy người
 * thao tác từ phiên (created_by / updated_by NOT NULL), TỰ KIỂM khóa quyền theo ma trận ERD (không chỉ ẩn nút), ghi một giao dịch +
 * activity_logs. Frontend không gửi người thao tác / trạm / mã vé.
 *
 * PHẠM VI TRẠM (TC-21 f): mọi API ĐỌC và GHI chỉ thấy / chạm được dòng thuộc TRẠM XEM ĐƯỢC của người gọi (pickup_request.station_id hoặc
 * ticket.selling_station_id nằm trong employee_stations / employee_scope_regions; admin gốc mọi trạm). Frontend không lọc theo trạm.
 *
 * ĐỌC (khóa view_transship; sell_ticket, transship_pickup, transship_assign, print_transship_list, print_transship_ticket đều BAO GỒM khóa này)
 *   GET  /transship/rows?date=YYYY-MM-DD     → v_transship_list (TC-18). Mỗi khách MỘT dòng: vé Trung chuyển có chặng đón hoặc trả (kể cả
 *                                                vé sinh từ Rước liền, hiện theo VÉ) + khách Rước liền còn chờ (ticket_id NULL). Không có chức
 *                                                năng hủy khách chờ (TC-10): khách nhập nhầm tự biến mất khi qua pickup_date, vẫn tìm được
 *                                                bằng SĐT (bỏ qua ngày). `date` bỏ trống = tất cả ngày (frontend bỏ ngày khi người dùng đang gõ
 *                                                tìm kiếm, TC-13). Backend lọc: giữ dòng nếu pickup_day = date HOẶC dropoff_day = date; frontend
 *                                                lọc tiếp theo tab. Tìm kiếm theo SĐT chính VÀ SĐT phụ (frontend lọc trên phone + phone_extra).
 *                                                Thứ tự: khách Rước liền còn chờ lên đầu, mới nhập trên cùng (frontend sắp lại, TC-20).
 *                                                Mỗi item: key ('T:<ticket_id>' | 'P:<pickup_request_id>'), ticket_id, ticket_no, ticket_status
 *                                                (hold|sold|cancelled — cancelled chỉ khi còn chặng có tài xế chưa xong, TC-16b), pickup_request_id
 *                                                (null nếu không phải Rước liền), customer_name, phone, phone_extra[] (SĐT phụ), guest_count (số
 *                                                khách; ghế đôi ×2), seat_codes[], trip_id, trip_name, depart_date, depart_time, from_place,
 *                                                to_place, from_station_id, to_station_id, pickup_address, dropoff_address, note, unit_price,
 *                                                is_double_seat, created_at (giờ nhập khách / vé), sold_at (giờ bán vé, null nếu chưa bán — cột "In lúc" của tab Trung chuyển trả, TC-24),
 *                                                pickup_day / dropoff_day (ngày thực tế của chặng,
 *                                                TC-13: Rước liền chờ = pickup_date; chặng ĐÓN done = ngày completed_at (Asia/Ho_Chi_Minh), chưa
 *                                                done = ngày phơi, phơi 00:00-04:59 lùi 1 ngày; chặng TRẢ LUÔN = ngày phơi kể cả đã done; '' nếu
 *                                                không có chặng), pickup / dropoff = { status (waiting|enroute|done, TỰ CẬP NHẬT), driver_id,
 *                                                driver_name, driver_phone, vehicle_id, plate, vehicle_type_name, started_at, completed_at,
 *                                                ticket_printed_at (giờ bấm "In vé trung chuyển" chặng đón lần MỚI NHẤT — cột "In lúc" của các tab còn lại, TC-24; do POST /transship/legs/print-tickets ghi, gán tài xế KHÔNG ghi), driver_note, office_note, driver_note_edit: { at, by } | null, office_note_edit: { at, by } | null
 *                                                (v_note_last_edit: giờ + tên người sửa note gần nhất, TC-21) } (chưa có dòng shuttle_assignment
 *                                                → status waiting, còn lại rỗng).
 *   GET  /transship/print-banner             → v_print_banner (TC-20 dạng 3): đợt In rước chưa ẩn MỚI NHẤT theo printed_at trong các trạm
 *                                                xem được, không lọc ngày: { print_batch_id, printed_at, label_time } hoặc null. Hiện ở ĐẦU TRANG
 *                                                như một dòng chữ giờ, KHÔNG phải thông báo.
 *   GET  /transship/notices                  → v_shuttle_notice (khóa transship_assign): thông báo ghi chú Phòng vé chưa bị người đang đăng nhập
 *                                                đóng, created_by khác họ, thuộc trạm xem được: [{ notice_id, row_key (đã lần theo chuỗi khách chờ
 *                                                → vé → khách chờ, TC-20), leg, phone, note_snapshot, created_at }], mới nhất trước.
 *   GET  /transship/options                  → { drivers[{id, code, name, phone, license}] (employees crew_role = shuttle_driver, đang làm),
 *                                                vehicles[{id, plate, vehicle_type_id, vehicle_type_name, default_driver_id}] (xe scope shuttle,
 *                                                đang dùng; default_driver_id = vehicles.default_driver_id ở Thiết lập vận tải, null nếu chưa có),
 *                                                stations[{id, name}] (trạm đang dùng),
 *                                                driver_vehicles[{driver_id, vehicle_id}] (shuttle_driver_vehicle: xe đã "Gán" cho tài xế, mọi
 *                                                người dùng chung, không hết hạn) }.
 *   Chọn phơi / sơ đồ ghế của màn Chỉ định xe dùng lại GET /booking/trips?date= và GET /booking/trips/:id/seat-map (entities/ticket).
 *
 * GHI (mỗi nơi nhận body gọi hàm DB tương ứng)
 *   POST /transship/pickups                  fn_save_pickup_request  (transship_pickup; KHÔNG sinh thông báo, TC-20)
 *                                              { customer_name, phone, phone_extra[], ticket_count, pickup_date, from_station_id,
 *                                                pickup_address, pickup_stop_id, to_station_id, dropoff_address, dropoff_stop_id, note }
 *                                                → { pickup_request_id }. pickup_stop_id / dropoff_stop_id (MỚI, cùng quy tắc form Đặt vé — C29):
 *                                                mã điểm dừng khi chữ khớp đúng một điểm dừng của trạm đi / trạm đến, null nếu gõ tay; backend kiểm
 *                                                như ở fn_book_ticket rồi chép sang vé lúc chỉ định xe (fn_assign_pickup).
 *                                              Từ chối khi thiếu trạm đi / đến hoặc địa chỉ đón (TC-8, TC-12).
 *   PATCH /transship/pickups/:id             [MỚI 15/11/2026, BACKEND_TODO C14] sửa khách Rước liền CÒN CHỜ (transship_pickup) — nút "Chi tiết"
 *                                              { customer_name, phone_extra[], ticket_count, from_station_id, pickup_address, pickup_stop_id,
 *                                                to_station_id, dropoff_address, dropoff_stop_id, note } → null. KHÔNG nhận phone (SĐT chính khóa)
 *                                                và pickup_date (giữ nguyên); phone_extra là DANH SÁCH ĐẦY ĐỦ, phải chứa mọi số cũ (chỉ thêm, TC-21).
 *                                                Cùng kiểm tra như POST /transship/pickups (TC-8, TC-12). Khách đã có vé (16/11/2026): sửa được
 *                                                khi vé trung chuyển CHƯA in (cập nhật cả vé, lịch sử `edit`); đổi trạm đi / đến → 422, ticket_count
 *                                                bị bỏ qua; đã in → 409 PICKUP_PRINTED; vé hủy / đã đổi → 409 PICKUP_CHANGED. Ghi activity_logs.
 *   POST /transship/pickups/:id/assign       fn_assign_pickup (sell_ticket; thêm change_price khi giá 0đ; phơi Re-open: chỉ định lần đầu = bán vé
 *                                              mới, sell_ticket là đủ; ĐỔI chỉ định vé đã bán cần edit_after_departure — ERD_KetPhoi P1, BACKEND_TODO B4)
 *                                              NỐI TUYẾN (C13): ghế được nhận vé khi chặng của khách (trạm pickup_request) không chồng vé khác
 *                                              trên ghế; đổi chỉ định bỏ qua vé cũ (expect_ticket_id) khi kiểm chồng chặng.
 *                                              { trip_id, seat_codes[], unit_price, is_double_seat, zero_price_reason, payment_method,
 *                                                expect_ticket_id } → { ticket_id, ticket_no, tickets: [{ ticket_id, ticket_no, seat_codes }] }
 *                                              (C20: MỖI GHẾ MỘT VÉ cùng group_ticket_id; ticket_id / ticket_no là vé đầu)
 *                                              Số khách = số ghế (ghế đôi ×2) phải bằng ticket_count (TC-15); khóa pickup_request rồi khóa phơi
 *                                              theo thứ tự trip_id tăng dần (TC-14); expect_ticket_id lệch vé hiện tại → 409 PICKUP_CHANGED.
 *                                              Đổi chỉ định (đã có vé): vé cũ transferred, vé mới transferred_from_ticket_id = vé cũ (B11).
 *   POST /transship/legs/update              fn_update_shuttle (transship_assign) — gán / đổi / bỏ tài xế và xe, hàng loạt, MỘT giao dịch
 *                                              { items: [{ ticket_id | pickup_request_id, leg }], driver_id | null, vehicle_id | null,
 *                                                clear_driver } — KHÔNG có tham số status (TC-21 d): trạng thái do trigger tự cập nhật (chặng đón
 *                                                enroute khi có tài xế, done khi vé sold; chặng trả done ngay khi có tài xế). driver_id null +
 *                                                clear_driver false = giữ nguyên; clear_driver true = bỏ tài xế (và xe); chặng đã done mà bỏ tài
 *                                                xế → 422. Ghi activity_logs shuttle_set_driver. KHÔNG ghi ticket_printed_at (gán tài xế không in vé, 11/2026).
 *   POST /transship/legs/print-tickets       (print_transship_ticket) { items: [{ ticket_id | pickup_request_id, leg: 'pickup' }] }
 *                                              — nút "In vé trung chuyển": frontend in xong mới gọi; ghi shuttle_assignment.ticket_printed_at
 *                                              = now() cho từng chặng ĐÓN (tạo dòng shuttle_assignment nếu chưa có; in lại thì ghi đè giờ mới).
 *                                              Chặng trả không gửi (cột "In lúc" tab Trả vẫn là giờ bán vé). Vé đã hủy → bỏ qua. Ghi activity_logs.
 *   PATCH /transship/legs/driver-note        fn_update_shuttle (transship_assign)   { ticket_id | pickup_request_id, leg, driver_note }
 *                                              — ghi activity_logs shuttle_edit_note. Lý do không đón / không liên lạc được ghi vào đây.
 *   PATCH /transship/legs/office-note        fn_set_office_note (view_transship)    { ticket_id | pickup_request_id, leg, office_note }
 *                                              — tạo dòng shuttle_assignment nếu chưa có; ghi activity_logs shuttle_edit_note; ghi shuttle_notice
 *                                              CHỈ khi nội dung đổi, không rỗng VÀ người ghi KHÔNG có transship_assign (TC-20 dạng 1, 2).
 *   PUT    /transship/driver-vehicles/:driver_id   (transship_assign) { vehicle_id } — nút "Gán": ghi đè xe gợi ý của tài xế (upsert một dòng
 *                                              shuttle_driver_vehicle). KHÔNG đổi vehicles.default_driver_id, KHÔNG đổi chặng nào đã gán. Xe phải
 *                                              là xe scope shuttle đang dùng, tài xế phải là crew_role shuttle_driver.
 *   DELETE /transship/driver-vehicles/:driver_id   (transship_assign) — "Bỏ ghi nhớ": tài xế quay về xe mặc định ở Quản lý xe.
 *   POST /transship/notices/:id/dismiss      fn_dismiss_shuttle_notice (transship_assign) — ghi shuttle_notice_dismissal của người gọi, không xóa.
 *   POST /transship/print-batches            fn_save_print_batch (print_transship_list) { label_time } → { print_batch_id }
 *                                              TC-24: In rước KHÔNG chọn khách và KHÔNG in danh sách, chỉ ghi giờ HH:MM để hiện ở đầu trang
 *                                              (v_print_banner); backend gắn print_date = hôm nay, station_id và created_by của người gọi.
 *                                              Không ghi vào cột "In lúc" của khách nào.
 *   POST /transship/print-batches/:id/dismiss fn_dismiss_print_batch (print_transship_list) — chỉ ghi dismissed_at / dismissed_by, ẩn với MỌI người.
 *   Trang Trung chuyển KHÔNG chuyển vé Trung chuyển thường (bỏ 11/2026): đổi phơi / ghế làm ở màn Đặt vé (POST /booking/trips/:id/transfer).
 *
 * Lỗi: 422 VALIDATION_ERROR, 409 PICKUP_CHANGED (TC-14), 409 SEAT_TAKEN (B19), 409 TRIP_LOCKED (B12), 403 FORBIDDEN (thiếu khóa quyền hoặc
 * dòng ngoài trạm xem được).
 */

const target = (t: LegTarget) => ({ ticket_id: t.ticketId, pickup_request_id: t.pickupRequestId, leg: t.leg });

const toLeg = (r: Row | null): LegState => {
  if (!r) return emptyLeg();
  return {
    status: reqEnum(r, 'status', LEG_STATUSES),
    driverId: optNum(r, 'driver_id'),
    driverName: optStr(r, 'driver_name'),
    driverPhone: optStr(r, 'driver_phone'),
    vehicleId: optNum(r, 'vehicle_id'),
    plate: optStr(r, 'plate'),
    vehicleTypeName: optStr(r, 'vehicle_type_name'),
    startedAt: optTime(r, 'started_at'),
    completedAt: optTime(r, 'completed_at'),
    ticketPrintedAt: optTime(r, 'ticket_printed_at'),
    driverNote: optStr(r, 'driver_note'),
    officeNote: optStr(r, 'office_note'),
    driverNoteEdit: noteEdit(r, 'driver_note_edit'),
    officeNoteEdit: noteEdit(r, 'office_note_edit'),
  };
};
const noteEdit = (r: Row, key: string): NoteEdit | null => {
  if (r[key] == null) return null;
  const e = asRow(r[key]);
  const at = optTime(e, 'at');
  return at == null ? null : { at, by: optStr(e, 'by') };
};
export const emptyLeg = (): LegState => ({
  status: 'waiting',
  driverId: null,
  driverName: '',
  driverPhone: '',
  vehicleId: null,
  plate: '',
  vehicleTypeName: '',
  startedAt: null,
  completedAt: null,
  ticketPrintedAt: null,
  driverNote: '',
  officeNote: '',
  driverNoteEdit: null,
  officeNoteEdit: null,
});

const TICKET_STATUSES = ['hold', 'sold', 'cancelled'] as const;
const legRow = (r: Row, key: string): LegState => toLeg(r[key] == null ? null : asRow(r[key]));

const toRow = (r: Row): TransshipRow => ({
  key: reqStr(r, 'key'),
  ticketId: optNum(r, 'ticket_id'),
  ticketNo: optStr(r, 'ticket_no'),
  ticketStatus: r.ticket_status == null ? null : reqEnum(r, 'ticket_status', TICKET_STATUSES),
  groupTicketId: optNum(r, 'group_ticket_id'),
  pickupRequestId: optNum(r, 'pickup_request_id'),
  customerName: optStr(r, 'customer_name'),
  phone: optStr(r, 'phone'),
  phoneExtra: r.phone_extra == null ? [] : reqStrList(r, 'phone_extra'),
  guestCount: optNum(r, 'guest_count') ?? 1,
  seatCodes: r.seat_codes == null ? [] : reqStrList(r, 'seat_codes'),
  tripId: optNum(r, 'trip_id'),
  tripName: optStr(r, 'trip_name'),
  departDate: optStr(r, 'depart_date').slice(0, 10),
  departTime: optStr(r, 'depart_time').slice(0, 5),
  fromPlace: optStr(r, 'from_place'),
  toPlace: optStr(r, 'to_place'),
  fromStationId: optNum(r, 'from_station_id'),
  toStationId: optNum(r, 'to_station_id'),
  guestType: reqStr(r, 'guest_type'),
  pickupAddress: optStr(r, 'pickup_address'),
  dropoffAddress: optStr(r, 'dropoff_address'),
  note: optStr(r, 'note'),
  unitPrice: optNum(r, 'unit_price') ?? 0,
  isDoubleSeat: r.is_double_seat == null ? false : reqBool(r, 'is_double_seat'),
  createdAt: optTime(r, 'created_at'),
  soldAt: optTime(r, 'sold_at'),
  pickupDay: optStr(r, 'pickup_day').slice(0, 10),
  dropoffDay: optStr(r, 'dropoff_day').slice(0, 10),
  pickup: legRow(r, 'pickup'),
  dropoff: legRow(r, 'dropoff'),
});

/* ---------- đọc ---------- */

export const listRows = async (date: string, signal?: AbortSignal): Promise<TransshipRow[]> =>
  asRows(await request(`/transship/rows?date=${encodeURIComponent(date)}`, { signal })).map(toRow);

export const getPrintBanner = async (signal?: AbortSignal): Promise<PrintBatch | null> => {
  const r = await request('/transship/print-banner', { signal });
  if (r == null) return null;
  const x = asRow(r);
  return { id: reqNum(x, 'print_batch_id'), printedAt: optTime(x, 'printed_at') ?? 0, labelTime: reqStr(x, 'label_time') };
};

export const listNotices = async (signal?: AbortSignal): Promise<ShuttleNotice[]> =>
  asRows(await request('/transship/notices', { signal })).map((r) => ({
    id: reqNum(r, 'notice_id'),
    rowKey: reqStr(r, 'row_key'),
    leg: reqEnum(r, 'leg', ['pickup', 'dropoff'] as const),
    phone: optStr(r, 'phone'),
    noteSnapshot: reqStr(r, 'note_snapshot'),
    createdAt: optTime(r, 'created_at') ?? 0,
  }));

export async function getOptions(signal?: AbortSignal): Promise<TransshipOptions> {
  const r = asRow(await request('/transship/options', { signal }));
  return {
    drivers: optRows(r, 'drivers').map((x) => ({
      id: reqNum(x, 'id'),
      code: optStr(x, 'code'),
      name: reqStr(x, 'name'),
      phone: optStr(x, 'phone'),
      license: optStr(x, 'license'),
    })),
    vehicles: optRows(r, 'vehicles').map((x) => ({
      id: reqNum(x, 'id'),
      plate: reqStr(x, 'plate'),
      vehicleTypeId: optNum(x, 'vehicle_type_id'),
      vehicleTypeName: optStr(x, 'vehicle_type_name'),
      defaultDriverId: optNum(x, 'default_driver_id'),
    })),
    stations: optRows(r, 'stations').map((x) => ({ id: reqNum(x, 'id'), name: reqStr(x, 'name') })),
    driverVehicles: optRows(r, 'driver_vehicles').map((x) => ({ driverId: reqNum(x, 'driver_id'), vehicleId: reqNum(x, 'vehicle_id') })),
  };
}

/* ---------- ghi ---------- */

export const createPickup = async (i: PickupInput): Promise<number> =>
  reqNum(
    asRow(
      await request('/transship/pickups', {
        method: 'POST',
        body: {
          customer_name: i.customerName.trim(),
          phone: i.phone.trim(),
          phone_extra: i.phoneExtra
            .split(',')
            .map((p) => p.trim())
            .filter(Boolean),
          ticket_count: i.ticketCount,
          pickup_date: i.pickupDate,
          from_station_id: i.fromStationId,
          pickup_address: i.pickupAddress.trim(),
          pickup_stop_id: i.pickupStopId,
          to_station_id: i.toStationId,
          dropoff_address: nullIfEmpty(i.dropoffAddress),
          dropoff_stop_id: i.dropoffStopId,
          note: nullIfEmpty(i.note),
        },
      }),
    ),
    'pickup_request_id',
  );

/** Sửa khách Rước liền còn chờ (nút "Chi tiết"). SĐT chính và ngày rước không gửi (không sửa); SĐT phụ gửi đủ danh sách (cũ + mới). */
export const updatePickup = async (pickupRequestId: number, i: PickupInput) =>
  void (await request(`/transship/pickups/${pickupRequestId}`, {
    method: 'PATCH',
    body: {
      customer_name: i.customerName.trim(),
      phone_extra: i.phoneExtra
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean),
      ticket_count: i.ticketCount,
      from_station_id: i.fromStationId,
      pickup_address: i.pickupAddress.trim(),
      pickup_stop_id: i.pickupStopId,
      to_station_id: i.toStationId,
      dropoff_address: nullIfEmpty(i.dropoffAddress),
      dropoff_stop_id: i.dropoffStopId,
      note: nullIfEmpty(i.note),
    },
  }));

export async function assignPickup(pickupRequestId: number, i: AssignInput): Promise<AssignedTickets> {
  const r = asRow(
    await request(`/transship/pickups/${pickupRequestId}/assign`, {
      method: 'POST',
      body: {
        trip_id: i.tripId,
        seat_codes: i.seatCodes,
        unit_price: i.unitPrice,
        is_double_seat: i.isDoubleSeat,
        zero_price_reason: i.unitPrice === 0 ? nullIfEmpty(i.zeroPriceReason) : null,
        payment_method: i.paymentMethod,
        expect_ticket_id: i.expectTicketId,
      },
    }),
  );
  // C20: mỗi ghế một vé cùng nhóm → `tickets[]`. Backend cũ không có thì rỗng (một vé).
  const tickets = Array.isArray(r.tickets)
    ? asRows(r.tickets).map((x) => ({ ticketId: reqNum(x, 'ticket_id'), ticketNo: reqStr(x, 'ticket_no'), seatCodes: reqStrList(x, 'seat_codes') }))
    : [];
  return { ticketId: reqNum(r, 'ticket_id'), ticketNo: reqStr(r, 'ticket_no'), tickets };
}

export const updateLegs = async (targets: LegTarget[], i: LegUpdateInput) =>
  void (await request('/transship/legs/update', {
    method: 'POST',
    body: {
      items: targets.map(target),
      driver_id: i.clearDriver ? null : i.driverId,
      vehicle_id: i.clearDriver ? null : i.vehicleId,
      clear_driver: i.clearDriver,
    },
  }));

/** Ghi giờ in vé trung chuyển (cột "In lúc") cho các chặng đón vừa in. */
export const markTicketsPrinted = async (targets: LegTarget[]) =>
  void (await request('/transship/legs/print-tickets', { method: 'POST', body: { items: targets.map(target) } }));

export const setDriverNote = async (t: LegTarget, note: string) =>
  void (await request('/transship/legs/driver-note', { method: 'PATCH', body: { ...target(t), driver_note: note.trim() } }));

export const setOfficeNote = async (t: LegTarget, note: string) =>
  void (await request('/transship/legs/office-note', { method: 'PATCH', body: { ...target(t), office_note: note.trim() } }));

export const savePrintBatch = async (labelTime: string): Promise<number> =>
  reqNum(asRow(await request('/transship/print-batches', { method: 'POST', body: { label_time: labelTime } })), 'print_batch_id');

export const setDriverVehicle = async (driverId: number, vehicleId: number) =>
  void (await request(`/transship/driver-vehicles/${driverId}`, { method: 'PUT', body: { vehicle_id: vehicleId } }));

export const clearDriverVehicle = async (driverId: number) => void (await request(`/transship/driver-vehicles/${driverId}`, { method: 'DELETE' }));

export const dismissNotice = async (id: number) => void (await request(`/transship/notices/${id}/dismiss`, { method: 'POST' }));

export const dismissPrintBatch = async (id: number) => void (await request(`/transship/print-batches/${id}/dismiss`, { method: 'POST' }));
