import {
  asRow,
  asRows,
  nullIfEmpty,
  optNum,
  optRows,
  optStr,
  optStrOrNull,
  optTime,
  reqBool,
  reqEnum,
  reqNum,
  reqNumList,
  reqStr,
  reqStrList,
  request,
} from '@/shared/api';
import type { Row } from '@/shared/api';
import { stripTimeSuffix } from '@/shared/lib';
import { GUEST_TYPES, PAY_METHODS, TICKET_EVENTS } from '../model/types';
import type {
  Agent,
  BoardingResult,
  BookingSettings,
  BookingTrip,
  CreatedTickets,
  HistoryCancellation,
  HistoryFilterOptions,
  HistoryQuery,
  HistoryRow,
  MoneyInput,
  Paged,
  PayMethod,
  CustomerSuggestion,
  RouteStop,
  SeatCancellation,
  SeatHold,
  SeatMap,
  SeatTicket,
  StationOption,
  StopOption,
  Ticket,
  TicketFormInput,
  TicketInfoInput,
  TicketReprint,
  TicketSearchHit,
  TicketTimelineEntry,
  TripAdvFilter,
  TripFare,
  TripSeat,
} from '../model/types';

/**
 * API module Đặt vé (Plan/ERD_DatVe, giai đoạn 1). HỢP ĐỒNG ĐỀ XUẤT cho backend — tên trường JSON theo cột ERD (snake_case).
 * Mọi thao tác ghi đi qua các hàm DB theo chức năng (B26): backend lấy người thao tác từ phiên, kiểm khóa quyền (B16), kiểm khóa
 * sau khởi hành (B12), khóa dòng (B19), ghi một giao dịch + activity_logs (B18). Frontend không gửi người bán / trạm / mã vé.
 *
 * ĐỌC
 *   GET  /booking/trips?date=YYYY-MM-DD[&pickup_stop_id=][&dropoff_stop_id=]
 *                                              → [Bộ lọc nâng cao] mỗi phơi kèm from_station_id / to_station_id (trip.*, ERD_Phoi); pickup_stop_id / dropoff_stop_id (nếu có) chỉ giữ phơi có
 *                                                ÍT NHẤT 1 vé hold / sold trùng ticket.pickup_stop_id / dropoff_stop_id, backend tự giới hạn theo phạm vi trạm của người gọi. Trả → phơi thật (không mẫu) của ngày, kể cả đã hủy / đã khởi hành; kèm direction_label,
 *                                                route_label, vehicle_type_name, vehicle_type_id, vehicle_id, driver_id, helper_id (cho Chỉ định xe), plate, driver_name, helper_name, sell_locked (B12, theo
 *                                                phiên), seat_total, seat_booked. Phạm vi dữ liệu theo view_all_stations (B16).
 *                                                + board_station_ids[] / alight_station_ids[] / route_station_ids[] — LUẬT TRẠM (chốt 15/11/2026, BACKEND_TODO
 *                                                C15): MỌI trạm trên lộ trình phơi đều nhận và trả khách, đi ĐÚNG CHIỀU. route_station_ids (MỚI) = lộ
 *                                                trình theo thứ tự đi (trip.from_station_id → trip_pickup_station theo seq → trip.to_station_id);
 *                                                board = lộ trình trừ trạm cuối, alight = lộ trình trừ trạm đầu. Frontend lọc phơi phù hợp với khách
 *                                                (tripServes) ở Chỉ định xe Rước liền, Đặt lại vé, Bộ lọc nâng cao: có route_station_ids thì kiểm cả chiều;
 *                                                chưa có thì tạm coi trạm của phơi = board ∪ alight ∪ hai đầu (chưa kiểm chiều giữa các trạm giữa).
 *                                                seat-map: frontend SUY from_stations / to_stations từ route_stops theo luật này (bỏ qua hai mảng backend
 *                                                trả nếu có route_stops) và kiểm đúng chiều ở validateTicket.
 *   GET  /booking/trips/:id/seat-map           → { trip, cols_per_row, seats[], tickets[], cancellations[], from_stations[], to_stations[], fares[], route_stops[] }
 *                                                route_stops (MỚI, nút "Lộ trình" ở Zone 2) = [{ station_id, name, kind: start | pickup | end }] ĐÃ SẮP thứ tự đi:
 *                                                trip.from_station_id → trip_pickup_station theo cột seq (cột MỚI: thứ tự người dùng tick ở modal phơi)
 *                                                → trip.to_station_id.
 *                                                seats = trip_seat (seat_code, label, floor_type, is_hidden, sort_order, price, ticket_id, boarded_at = ISO hoặc null, B36);
 *                                                tickets = vé status IN (hold, sold) của phơi + số tổng v_ticket (seat_codes, deposit_amount,
 *                                                paid_amount, total_amount, remaining_amount) + deposit_method (method của dòng deposit gần
 *                                                nhất, null nếu chưa cọc — B4) + booked_by_name / sold_by_name
 *                                                + shuttle_printed_legs: ("pickup" | "dropoff")[] (MỚI: chặng đã in vé trung chuyển = shuttle_assignment.ticket_printed_at
 *                                                NOT NULL; [] nếu chưa in. Frontend dùng cho tag "Đã in vé" và màu tag TC)
 *                                                + shuttle_drivers[{ leg, driver_name, driver_phone, done }] (mỗi dòng shuttle_assignment của vé với
 *                                                driver_id NOT NULL; done = chặng đã Đã đón / Đã trả; rỗng nếu chưa có tài xế). ERD_Trungchuyen:
 *                                                TC-21 c — có phần tử thì SĐT chính của vé KHÓA, form chỉ cho thêm SĐT phụ; TC-16 a — hủy vé / hủy bớt
 *                                                ghế / chuyển MỘT PHẦN ghế phải cảnh báo tên + SĐT tài xế (chặng đón chưa done, chặng trả bất kể done);
 *                                                cancellations = seat_cancellation của phơi + bản chụp khách của vé gốc (customer_name, phone,
 *                                                first_stop, last_stop, note, guest_type, pickup_address, dropoff_address — 3 trường MỚI cho cột
 *                                                Hành trình) + refund_amount + cancelled_by_code (MỚI: employees.employee_code
 *                                                của người hủy, như booked_by_code) + restored_ticket_no (MỚI: ticket_no của vé có
 *                                                restored_from_cancellation_id = dòng này, null = chưa đặt lại);
 *                                                fares = station_price theo loại xe của phơi (B5).
 *                                                holds = seat_holds còn hạn của phơi: [{ seat_code, mine, by_name, expires_at }] (ghế nhân viên đang chọn).
 *                                                reprints (MỚI) = ticket_reprint của phơi, mới nhất trước: [{ reprint_id, ticket_id, ticket_no, seat_codes,
 *                                                reason, printed_at, printed_by_name, printed_by_code, customer_name, phone, first_stop, last_stop }]
 *                                                (bản chụp khách lúc in). Thiếu trường này frontend coi như [] (tab "In lại vé" trống).
 *   GET  /booking/agents                       → đại lý đang dùng (id, code, name, commission_rate).
 *   GET  /booking/stop-stations                → [{ stop_station_id, station_id, name }] điểm dừng ĐANG HOẠT ĐỘNG (stop_station.active) — gợi ý ô Địa điểm rước /
 *                                                Trung chuyển đi (lọc theo trạm đi) và Trung chuyển đến (lọc theo trạm đến). Quyền đặt vé là đủ (ERD_DatVe C29).
 *   GET  /booking/settings                     → { require_phone, require_name } (app_settings, B29).
 *   GET  /booking/stations                     → (MỚI) [{ id, name }] mọi trạm ĐANG HOẠT ĐỘNG (station.active), sắp theo tỉnh rồi station.sort_order.
 *                                                Quyền đặt vé là đủ (như /booking/stop-stations). Dùng ở Đặt lại vé: ô Trạm đi / Trạm đến gợi ý trước khi
 *                                                chọn phơi và tra mã trạm khách để lọc phơi phù hợp.
 *   GET  /booking/search?q=                    → tối đa 20 vé hold / sold khớp SĐT (kể cả phone_extra), mã vé, tên (bỏ dấu) — B14, B17.
 *   GET  /booking/tickets/:id/timeline         → (MỚI) [{ history_id, ticket_id, ticket_no, version_no, event_type, status, reason, changed_fields,
 *                                                seat_codes, total_amount, paid_amount, payment_amount, payment_method, customer_name, phone,
 *                                                trip_name, depart_date, depart_time, acted_by_name, acted_station_name, acted_at }] — v_ticket_timeline
 *                                                (B33) sắp acted_at TĂNG dần. Gồm mọi bản chụp của vé :id VÀ các vé trước nó trong chuỗi:
 *                                                ticket.transferred_from_ticket_id (chuyển ghế / chuyển phơi) và ticket.restored_from_cancellation_id →
 *                                                seat_cancellation.ticket_id (đặt lại vé hủy), lần ngược tới vé đầu. payment_amount / payment_method từ
 *                                                ticket_payment theo payment_id (null nếu không có). Cần khóa view_ticket_history (C24) → thiếu: 403.
 *
 * LỊCH SỬ (tab Lịch sử của TicketStaff = lịch sử đặt / bán vé của nhân viên, B33 + B34). Mọi nhân viên đã đăng nhập và có trạm đều
 * xem được (admin gốc không cần trạm); backend giới hạn theo trạm người xem: booked_station_id HOẶC selling_station_id thuộc trạm đó,
 * người có view_all_stations thấy hết (F58, C26); KHÔNG áp is_self. Bộ lọc chung (đều tùy chọn):
 *   q (tên bỏ dấu, SĐT kể cả phone_extra, mã vé) · date=YYYY-MM-DD (ngày của trip_depart_at) · direction_id · route_id (JOIN trip) ·
 *   hour=morning|afternoon|evening (giờ của trip_depart_at: 00–12, 12–18, 18–24) · staff_id (khớp booked_by HOẶC sold_by) ·
 *   station_id (khớp booked_station_id HOẶC selling_station_id; ngoài phạm vi trạm → 403) · page (từ 1) · page_size.
 *   GET  /booking/history?…                    → { items[], total } — v_customer_history: bản chụp CUỐI của vé status IN (hold, sold),
 *                                                MỖI NHÓM MỘT DÒNG (C21: total đếm theo nhóm; ticket_no = vé đầu, ticket_nos[] = mọi vé của dòng; thêm
 *                                                has_luggage, luggage_note, agent_id, pickup_stop_id, dropoff_stop_id), sắp acted_at giảm dần. Frontend hiển thị
 *                                                thẳng, KHÔNG tự gộp. /booking/search trả cùng dạng dòng nhóm. Mỗi item = cột chụp của ticket_history (ticket_id,
 *                                                ticket_no, status, customer_name, phone, phone_extra, guest_type, first_stop, last_stop,
 *                                                from_station_id, to_station_id (MỚI — để Đặt lại vé lọc phơi theo trạm khách),
 *                                                pickup_address, dropoff_address, note, zero_price_reason, seat_codes, seat_count,
 *                                                sub_seat_count, total_amount, acted_at) + booked_by_name, booked_by_code, booked_station_name,
 *                                                sold_by_name, sold_by_code (null khi hold; *_code = employees.employee_code qua users), channel (counter | pickup | online; vé online hiện tag "Online" ở cột Người bán, ERD_ThanhToanOnline R12) + phơi HIỆN TẠI: trip_id, trip_name, route_label, depart_date, depart_time,
 *                                                plate, vehicle_type_name, driver_name, helper_name.
 *   GET  /booking/history/cancellations?…      → { items[], total } — seat_cancellation của MỌI phơi (cùng giới hạn trạm, qua vé gốc),
 *                                                sắp cancelled_at giảm dần; item = cancellation_id, seat_code, unit_price, reason,
 *                                                cancelled_at, cancelled_by_name, cancelled_by_code (MỚI) + bản chụp khách của vé gốc (ticket_no, customer_name, phone,
 *                                                guest_type, first_stop, last_stop, pickup_address, dropoff_address) + trip_id, trip_name,
 *                                                route_label, depart_date, depart_time. Bộ lọc staff_id ở đây khớp cancelled_by.
 *   GET  /booking/history/filters              → { directions[{id,label}], routes[{id,label,direction_id}], staff[{id,code,name}],
 *                                                stations[{id,name}] } — đã giới hạn theo trạm người xem.
 *
 * GHI (body chung "info" = customer_name, phone, phone_extra, guest_type, from_station_id, to_station_id, first_stop, last_stop,
 *      pickup_address, dropoff_address, has_luggage, luggage_note, note, agent_id)
 *   POST /booking/tickets                      fn_book_ticket   { trip_id, seat_codes, ...info, unit_price, is_double_seat,
 *                                                zero_price_reason, deposit: { amount, method } | null, rebook } → { ticket_id, ticket_no, tickets: [{ ticket_id,
 *                                                ticket_no, seat_codes }] } — N ghế → N vé cùng group_ticket_id (vé đầu = ticket_id); deposit = TỔNG, chia đều
 *   POST /booking/tickets/sell                 fn_sell_ticket (bán thẳng) { trip_id, seat_codes, ...info, unit_price, is_double_seat,
 *                                                zero_price_reason, payment_method, rebook } → { ticket_id, ticket_no, tickets[] } (như trên)
 *                                                rebook = true: vé tạo từ nút "Đặt lại" của tab Lịch sử → đi fn_rebook (event_type = rebook,
 *                                                B22). Vé mới ĐỘC LẬP, không gửi / không lưu vé nguồn (C21).
 *   PATCH /booking/tickets/:id                 fn_edit_hold_ticket { ...info, unit_price, is_double_seat, zero_price_reason,
 *                                                deposit_amount (TỔNG cọc mới), deposit_method } — chỉ vé hold; tăng cọc ghi deposit,
 *                                                giảm cọc ghi refund "Điều chỉnh cọc khi sửa vé"; áp phần thông tin chung cho các vé hold
 *                                                khác cùng nhóm (B30).
 *   POST /booking/tickets/:id/sell             fn_sell_ticket { seat_codes, payment_method, edit: (info + giá) | null } — bán ít ghế hơn
 *                                                số ghế của vé thì TÁCH vé (B21); trả { ticket_id, ticket_no } của vé đã bán.
 *   POST /booking/tickets/:id/group-add        fn_add_to_group { seat_codes } → vé hold MỚI cùng nhóm (B8).
 *   POST /booking/trips/:id/cancel-seats       fn_cancel_seats { seat_codes, reason, refund: { amount, method } | null } (B9).
 *   POST /booking/trips/:id/transfer           fn_transfer_seats { seat_codes, to_trip_id, to_seat_codes } — ghép đích theo thứ tự;
 *                                                KHÔNG cần lý do, kể cả vé sold sang phơi khác (C7 sửa 28/10/2026).
 *   POST /booking/cancellations/:id/restore    fn_restore_cancelled { to_trip_id, to_seat_code } → vé hold mã MỚI (B9). [ĐỔI 11/2026, thay quyết định 27]
 *                                                MỖI dòng hủy chỉ đặt lại MỘT lần: đã có vé restored_from_cancellation_id = :id → 409 ALREADY_RESTORED.
 *   NỐI TUYẾN (BACKEND_TODO C13 — frontend đã làm, tự bật khi seat-map trả dạng mới):
 *     seat-map: mỗi ghế `tickets: [{ ticket_id, from_seq, to_seq }]` (thay ticket_id; seq = vị trí trạm trong route_stops, vé chiếm
 *     [from_seq, to_seq)); thiếu `tickets` = dạng cũ (1 vé cả tuyến). Đặt / bán vào ghế đã có vé được khi chặng của vé mới (theo
 *     from_station_id / to_station_id) không chồng chặng vé cũ — trùng → 409 SEAT_TAKEN. cancel-seats / transfer nhận thêm `ticket_id` (tùy chọn)
 *     để thao tác đúng một vé trên ghế có nhiều vé.
 *   POST /booking/trips/:id/holds              { seat_codes } — GIỮ TẠM 5 phút các ghế trống đang chọn / đang mở panel đặt vé (gọi lại = gia hạn;
 *                                                frontend gia hạn mỗi 2 phút). Ghế người khác đang giữ → 409 SEAT_HELD; ghế đã có vé → 409 SEAT_TAKEN.
 *   DELETE /booking/trips/:id/holds            { seat_codes? } — nhả ghế đang giữ của chính mình (bỏ trống = nhả hết trên phơi).
 *   GET  /trips/:id/events                     SSE (realtime.ts): sự kiện `change` mỗi khi sơ đồ ghế phơi này đổi (đặt / bán / hủy / giữ ghế…).
 *   POST /booking/trips/:id/reprints           (MỚI) { seat_codes, reason } — ghi lý do IN LẠI vé đã bán (bảng ticket_reprint, gom theo vé: mỗi vé
 *                                                một dòng với các ghế của vé nằm trong seat_codes). Chỉ ghế có vé sold; reason bắt buộc (422 nếu trống).
 *                                                Frontend gọi SAU KHI cửa sổ in mở được. Xem BACKEND_TODO C10.
 *   PUT  /booking/trips/:id/pax-order          (MỚI) { ticket_ids } — thứ tự sắp tay danh sách hành khách của phơi: ghi ticket.pax_order = vị trí
 *                                                (1, 2, 3…) của từng vé trong mảng. Mảng gồm mọi vé hold / sold của phơi; vé không có trong mảng → null.
 *                                                seat-map trả kèm pax_order của từng vé. Xem BACKEND_TODO C9.
 *   POST /booking/trips/:id/sub-seats          thêm 1 ghế phụ trống (trip_seat floor_type = sub) → { seat_code }. CHƯA CHỐT quyền (C19).
 * Lỗi: 422 VALIDATION_ERROR (thiếu SĐT, cọc vượt tiền vé…), 409 SEAT_TAKEN (ghế vừa có người đặt, B19), 409 TRIP_LOCKED (B12),
 *      409 TICKET_SOLD (sửa vé đã bán, quyết định 20), 403 FORBIDDEN (thiếu khóa quyền).
 */

const STATUSES = ['hold', 'sold'] as const;
const FLOORS = ['down', 'up', 'extra', 'sub'] as const;
const TRIP_STATUSES = ['open', 'departed', 'reopened', 'cancelled'] as const;

const toTrip = (r: Row): BookingTrip => ({
  id: reqNum(r, 'id'),
  code: reqStr(r, 'code'),
  name: stripTimeSuffix(reqStr(r, 'name')),
  departDate: reqStr(r, 'depart_date').slice(0, 10),
  departTime: reqStr(r, 'depart_time').slice(0, 5),
  directionId: reqNum(r, 'direction_id'),
  directionLabel: optStr(r, 'direction_label'),
  routeId: reqNum(r, 'route_id'),
  routeLabel: optStr(r, 'route_label'),
  fromStationId: reqNum(r, 'from_station_id'),
  toStationId: reqNum(r, 'to_station_id'),
  boardStationIds: reqNumList(r, 'board_station_ids'),
  alightStationIds: reqNumList(r, 'alight_station_ids'),
  routeStationIds: r.route_station_ids == null ? null : reqNumList(r, 'route_station_ids'),
  directionSort: optNum(r, 'direction_sort') ?? 0,
  routeSort: optNum(r, 'route_sort') ?? 0,
  vehicleTypeName: optStr(r, 'vehicle_type_name'),
  vehicleTypeId: reqNum(r, 'vehicle_type_id'),
  vehicleId: optNum(r, 'vehicle_id'),
  driverId: optNum(r, 'driver_id'),
  helperId: optNum(r, 'helper_id'),
  plate: optStr(r, 'plate'),
  driverName: optStr(r, 'driver_name'),
  helperName: optStr(r, 'helper_name'),
  status: reqEnum(r, 'status', TRIP_STATUSES),
  sellLocked: reqBool(r, 'sell_locked'),
  seatTotal: optNum(r, 'seat_total') ?? 0,
  seatBooked: optNum(r, 'seat_booked') ?? 0,
});

const toSeatTicket = (r: Row): SeatTicket => ({
  ticketId: reqNum(r, 'ticket_id'),
  fromSeq: optNum(r, 'from_seq'),
  toSeq: optNum(r, 'to_seq'),
  qrText: optStrOrNull(r, 'qr_text'),
  boardedAt: optStrOrNull(r, 'boarded_at'),
  boardedByName: optStrOrNull(r, 'boarded_by_name'),
  boardedManual: r.boarded_manual === true,
});
/**
 * Ghế của phơi — đọc ĐƯỢC CẢ HAI dạng: mới (NỐI TUYẾN: `tickets: [{ ticket_id, from_seq, to_seq }]`) và cũ (`ticket_id` = 1 vé chiếm cả tuyến).
 */
const toSeat = (r: Row): TripSeat => {
  const legacy = optNum(r, 'ticket_id');
  const tickets = Array.isArray(r.tickets)
    ? asRows(r.tickets)
        .map(toSeatTicket)
        .sort((a, b) => (a.fromSeq ?? 0) - (b.fromSeq ?? 0))
    : legacy != null
      ? [{ ticketId: legacy, fromSeq: null, toSeq: null }]
      : [];
  return {
    seatCode: reqStr(r, 'seat_code'),
    label: optStr(r, 'label'),
    floorType: reqEnum(r, 'floor_type', FLOORS),
    isHidden: reqBool(r, 'is_hidden'),
    sortOrder: optNum(r, 'sort_order') ?? 0,
    price: optNum(r, 'price') ?? 0,
    ticketId: tickets[0]?.ticketId ?? legacy,
    tickets,
    boardedAt: optStrOrNull(r, 'boarded_at'),
    boardedByName: optStrOrNull(r, 'boarded_by_name'),
    boardedManual: r.boarded_manual === true,
    qrText: optStrOrNull(r, 'qr_text'),
  };
};

const strList = (r: Row, key: string) => (r[key] == null ? [] : reqStrList(r, key));

const toTicket = (r: Row): Ticket => ({
  id: reqNum(r, 'ticket_id'),
  ticketNo: reqStr(r, 'ticket_no'),
  status: reqEnum(r, 'status', STATUSES),
  groupTicketId: optNum(r, 'group_ticket_id'),
  customerName: optStr(r, 'customer_name'),
  phone: optStr(r, 'phone'),
  phoneExtra: strList(r, 'phone_extra'),
  shuttleDrivers: optRows(r, 'shuttle_drivers').map((x) => ({
    leg: reqEnum(x, 'leg', ['pickup', 'dropoff'] as const),
    name: optStr(x, 'driver_name'),
    phone: optStr(x, 'driver_phone'),
    done: reqBool(x, 'done'),
  })),
  shuttlePrintedLegs: strList(r, 'shuttle_printed_legs').filter((l): l is 'pickup' | 'dropoff' => l === 'pickup' || l === 'dropoff'),
  guestType: reqEnum(r, 'guest_type', GUEST_TYPES),
  firstStop: optStr(r, 'first_stop'),
  lastStop: optStr(r, 'last_stop'),
  fromStationId: optNum(r, 'from_station_id'),
  toStationId: optNum(r, 'to_station_id'),
  pickupAddress: optStr(r, 'pickup_address'),
  pickupStopId: optNum(r, 'pickup_stop_id'),
  dropoffAddress: optStr(r, 'dropoff_address'),
  dropoffStopId: optNum(r, 'dropoff_stop_id'),
  hasLuggage: reqBool(r, 'has_luggage'),
  luggageNote: optStr(r, 'luggage_note'),
  note: optStr(r, 'note'),
  unitPrice: reqNum(r, 'unit_price'),
  isDoubleSeat: reqBool(r, 'is_double_seat'),
  zeroPriceReason: optStr(r, 'zero_price_reason'),
  agentId: optNum(r, 'agent_id'),
  agentName: optStr(r, 'agent_name'),
  seatCodes: reqStrList(r, 'seat_codes'),
  depositAmount: optNum(r, 'deposit_amount') ?? 0,
  depositMethod: r.deposit_method == null ? null : reqEnum(r, 'deposit_method', PAY_METHODS),
  paidAmount: optNum(r, 'paid_amount') ?? 0,
  totalAmount: reqNum(r, 'total_amount'),
  remainingAmount: optNum(r, 'remaining_amount') ?? 0,
  bookedByName: optStr(r, 'booked_by_name'),
  bookedByCode: optStr(r, 'booked_by_code'),
  soldByName: optStr(r, 'sold_by_name'),
  soldByCode: optStr(r, 'sold_by_code'),
  historyCount: optNum(r, 'history_count') ?? 0,
  createdAt: optTime(r, 'created_at'),
  updatedAt: optTime(r, 'updated_at'),
  paxOrder: optNum(r, 'pax_order'),
  channel: optStr(r, 'channel'),
  onlinePending: r.online_pending == null ? false : reqBool(r, 'online_pending'),
  holdExpiresAt: optTime(r, 'hold_expires_at'),
  paymentOrderId: optNum(r, 'payment_order_id'),
});

const toCancellation = (r: Row): SeatCancellation => ({
  id: reqNum(r, 'cancellation_id'),
  ticketId: reqNum(r, 'ticket_id'),
  ticketNo: optStr(r, 'ticket_no'),
  seatCode: reqStr(r, 'seat_code'),
  prevStatus: r.prev_status == null ? null : reqEnum(r, 'prev_status', STATUSES),
  unitPrice: reqNum(r, 'unit_price'),
  reason: reqStr(r, 'reason'),
  cancelledAt: optTime(r, 'cancelled_at'),
  cancelledByName: optStr(r, 'cancelled_by_name'),
  cancelledByCode: optStr(r, 'cancelled_by_code'),
  customerName: optStr(r, 'customer_name'),
  phone: optStr(r, 'phone'),
  guestType: reqEnum(r, 'guest_type', GUEST_TYPES),
  firstStop: optStr(r, 'first_stop'),
  lastStop: optStr(r, 'last_stop'),
  pickupAddress: optStr(r, 'pickup_address'),
  dropoffAddress: optStr(r, 'dropoff_address'),
  note: optStr(r, 'note'),
  refundAmount: optNum(r, 'refund_amount') ?? 0,
  restoredTicketNo: optStr(r, 'restored_ticket_no'),
});

const toReprint = (r: Row): TicketReprint => ({
  id: reqNum(r, 'reprint_id'),
  ticketId: reqNum(r, 'ticket_id'),
  ticketNo: optStr(r, 'ticket_no'),
  seatCodes: reqStrList(r, 'seat_codes'),
  reason: optStr(r, 'reason'),
  printedAt: optTime(r, 'printed_at'),
  printedByName: optStr(r, 'printed_by_name'),
  printedByCode: optStr(r, 'printed_by_code'),
  batchId: optNum(r, 'batch_id'),
  customerName: optStr(r, 'customer_name'),
  phone: optStr(r, 'phone'),
  firstStop: optStr(r, 'first_stop'),
  lastStop: optStr(r, 'last_stop'),
});

const toHold = (r: Row): SeatHold => ({
  seatCode: reqStr(r, 'seat_code'),
  mine: r.mine === true,
  byName: optStr(r, 'by_name'),
  expiresAt: optTime(r, 'expires_at'),
});

const toSuggestion = (r: Row): CustomerSuggestion => ({
  phone: reqStr(r, 'phone'),
  name: optStr(r, 'customer_name'),
  fromStationId: optNum(r, 'from_station_id'),
  toStationId: optNum(r, 'to_station_id'),
  firstStop: optStr(r, 'first_stop'),
  lastStop: optStr(r, 'last_stop'),
});
const toStation = (r: Row): StationOption => ({ id: reqNum(r, 'id'), name: reqStr(r, 'name') });
const toFare = (r: Row): TripFare => ({
  fromStationId: reqNum(r, 'from_station_id'),
  toStationId: reqNum(r, 'to_station_id'),
  price: reqNum(r, 'price'),
  doubleSeatPrice: optNum(r, 'double_seat_price') ?? 0,
});

const ROUTE_KINDS = ['start', 'pickup', 'end'] as const;
const toRouteStop = (r: Row): RouteStop => ({ stationId: reqNum(r, 'station_id'), name: reqStr(r, 'name'), kind: reqEnum(r, 'kind', ROUTE_KINDS) });

/**
 * Trạm đi / trạm đến chọn được của phơi theo LUẬT chung (15/11/2026): mọi trạm trên lộ trình đều nhận và trả khách, trạm đầu chỉ lên, trạm
 * cuối chỉ xuống (đi đúng chiều kiểm ở validateTicket). Có route_stops thì suy từ đó; backend cũ chưa trả route_stops thì dùng from_stations
 * / to_stations như cũ.
 */
function stationsOfRoute(r: Row, routeStops: RouteStop[]): Pick<SeatMap, 'fromStations' | 'toStations'> {
  if (routeStops.length < 2) return { fromStations: optRows(r, 'from_stations').map(toStation), toStations: optRows(r, 'to_stations').map(toStation) };
  const opt = (s: RouteStop): StationOption => ({ id: s.stationId, name: s.name });
  return { fromStations: routeStops.slice(0, -1).map(opt), toStations: routeStops.slice(1).map(opt) };
}

const toSeatMap = (r: Row): SeatMap => {
  const routeStops = optRows(r, 'route_stops').map(toRouteStop);
  return {
    trip: toTrip(asRow(r.trip)),
    colsPerRow: optNum(r, 'cols_per_row') === 3 ? 3 : 2,
    seats: optRows(r, 'seats').map(toSeat),
    tickets: optRows(r, 'tickets').map(toTicket),
    cancellations: optRows(r, 'cancellations').map(toCancellation),
    reprints: optRows(r, 'reprints').map(toReprint),
    holds: optRows(r, 'holds').map(toHold),
    ...stationsOfRoute(r, routeStops),
    fares: optRows(r, 'fares').map(toFare),
    routeStops,
    segmented: optRows(r, 'seats').some((x) => Array.isArray(x.tickets)),
  };
};

const toHit = (r: Row): TicketSearchHit => ({
  ticketId: reqNum(r, 'ticket_id'),
  ticketNo: reqStr(r, 'ticket_no'),
  groupTicketId: optNum(r, 'group_ticket_id'),
  tripId: reqNum(r, 'trip_id'),
  tripName: stripTimeSuffix(optStr(r, 'trip_name')),
  departDate: reqStr(r, 'depart_date').slice(0, 10),
  departTime: reqStr(r, 'depart_time').slice(0, 5),
  customerName: optStr(r, 'customer_name'),
  phone: optStr(r, 'phone'),
  seatCodes: reqStrList(r, 'seat_codes'),
  status: reqEnum(r, 'status', STATUSES),
});

const infoBody = (i: TicketInfoInput) => ({
  customer_name: nullIfEmpty(i.customerName),
  phone: nullIfEmpty(i.phone),
  phone_extra: i.phoneExtra.map((p) => p.trim()).filter(Boolean),
  guest_type: i.guestType,
  from_station_id: i.fromStationId,
  to_station_id: i.toStationId,
  first_stop: i.firstStop.trim(),
  last_stop: i.lastStop.trim(),
  pickup_address: nullIfEmpty(i.pickupAddress),
  pickup_stop_id: i.pickupStopId,
  dropoff_address: nullIfEmpty(i.dropoffAddress),
  dropoff_stop_id: i.dropoffStopId,
  has_luggage: i.hasLuggage,
  luggage_note: i.hasLuggage ? nullIfEmpty(i.luggageNote) : null,
  note: nullIfEmpty(i.note),
  agent_id: i.agentId,
});
const formBody = (f: TicketFormInput) => ({
  ...infoBody(f),
  unit_price: f.unitPrice,
  is_double_seat: f.isDoubleSeat,
  zero_price_reason: f.unitPrice === 0 ? nullIfEmpty(f.zeroPriceReason) : null,
});
const moneyBody = (m: MoneyInput | null) => (m && m.amount > 0 ? { amount: m.amount, method: m.method } : null);
const created = (v: unknown): CreatedTickets => {
  const r = asRow(v);
  const head = { ticketId: reqNum(r, 'ticket_id'), ticketNo: reqStr(r, 'ticket_no') };
  // Đặt / bán N ghế: backend trả thêm `tickets[]` (mỗi ghế một vé). Backend cũ / thao tác một vé không có → rỗng.
  const tickets = Array.isArray(r.tickets)
    ? asRows(r.tickets).map((x) => ({ ticketId: reqNum(x, 'ticket_id'), ticketNo: reqStr(x, 'ticket_no'), seatCodes: strList(x, 'seat_codes') }))
    : [];
  return { ...head, tickets };
};

/* ---------- đọc ---------- */

/** `filter`: chỉ 2 ô điểm trung chuyển gửi lên máy chủ (cần dữ liệu vé); trạm đi / đến lọc ở frontend theo from/to station id của phơi. */
export const listTrips = async (date: string, signal?: AbortSignal, filter?: Pick<TripAdvFilter, 'pickupStopId' | 'dropoffStopId'>): Promise<BookingTrip[]> => {
  const qs = new URLSearchParams({ date });
  if (filter?.pickupStopId != null) qs.set('pickup_stop_id', String(filter.pickupStopId));
  if (filter?.dropoffStopId != null) qs.set('dropoff_stop_id', String(filter.dropoffStopId));
  return asRows(await request(`/booking/trips?${qs}`, { signal })).map(toTrip);
};
export const getSeatMap = async (tripId: number, signal?: AbortSignal): Promise<SeatMap> =>
  toSeatMap(asRow(await request(`/booking/trips/${tripId}/seat-map`, { signal })));
export const listAgents = async (signal?: AbortSignal): Promise<Agent[]> =>
  asRows(await request('/booking/agents', { signal })).map((r) => ({
    id: reqNum(r, 'id'),
    code: optStr(r, 'code'),
    name: reqStr(r, 'name'),
    commissionRate: optNum(r, 'commission_rate') ?? 0,
  }));
/** Điểm dừng đang hoạt động cho gợi ý ở form Đặt vé (quyền đặt vé là đủ, không cần quyền quản lý trạm). */
export const listStopOptions = async (signal?: AbortSignal): Promise<StopOption[]> =>
  asRows(await request('/booking/stop-stations', { signal })).map((r) => ({
    id: reqNum(r, 'stop_station_id'),
    stationId: reqNum(r, 'station_id'),
    name: reqStr(r, 'name'),
  }));
/** Gợi ý tự điền theo SĐT (≥ 3 số): khách quá khứ, mỗi số một dòng = lần đặt gần nhất, tối đa 8 (quyền đặt vé là đủ). */
export const suggestCustomers = async (q: string, signal?: AbortSignal): Promise<CustomerSuggestion[]> =>
  asRows(await request(`/booking/customer-suggest?q=${encodeURIComponent(q)}`, { signal })).map(toSuggestion);
/** Mọi trạm đang hoạt động (quyền đặt vé là đủ) — ô trạm của Đặt lại vé trước khi chọn phơi. */
export const listStations = async (signal?: AbortSignal): Promise<StationOption[]> => asRows(await request('/booking/stations', { signal })).map(toStation);
export async function getSettings(signal?: AbortSignal): Promise<BookingSettings> {
  const r = asRow(await request('/booking/settings', { signal }));
  return { requirePhone: reqBool(r, 'require_phone'), requireName: reqBool(r, 'require_name') };
}
export const searchTickets = async (q: string, signal?: AbortSignal): Promise<TicketSearchHit[]> =>
  asRows(await request(`/booking/search?q=${encodeURIComponent(q)}`, { signal })).map(toHit);

const historyQs = (h: HistoryQuery) => {
  const qs = new URLSearchParams({ page: String(h.page), page_size: String(h.pageSize) });
  if (h.q.trim()) qs.set('q', h.q.trim());
  if (h.date) qs.set('date', h.date);
  if (h.directionId != null) qs.set('direction_id', String(h.directionId));
  if (h.routeId != null) qs.set('route_id', String(h.routeId));
  if (h.hour) qs.set('hour', h.hour);
  if (h.staffId) qs.set('staff_id', h.staffId);
  if (h.stationId != null) qs.set('station_id', String(h.stationId));
  return qs.toString();
};
const toPaged = <T>(v: unknown, map: (r: Row) => T): Paged<T> => {
  const r = asRow(v);
  return { items: optRows(r, 'items').map(map), total: optNum(r, 'total') ?? 0 };
};
const tripPart = (r: Row) => ({
  tripId: reqNum(r, 'trip_id'),
  tripName: stripTimeSuffix(optStr(r, 'trip_name')),
  routeLabel: optStr(r, 'route_label'),
  departDate: reqStr(r, 'depart_date').slice(0, 10),
  departTime: reqStr(r, 'depart_time').slice(0, 5),
});
const stopsPart = (r: Row) => ({
  customerName: optStr(r, 'customer_name'),
  phone: optStr(r, 'phone'),
  guestType: reqEnum(r, 'guest_type', GUEST_TYPES),
  firstStop: optStr(r, 'first_stop'),
  lastStop: optStr(r, 'last_stop'),
  pickupAddress: optStr(r, 'pickup_address'),
  dropoffAddress: optStr(r, 'dropoff_address'),
});

const toHistoryRow = (r: Row): HistoryRow => {
  const seatCodes = strList(r, 'seat_codes');
  return {
    ticketId: reqNum(r, 'ticket_id'),
    ticketNo: reqStr(r, 'ticket_no'),
    ticketNos: r.ticket_nos == null ? [reqStr(r, 'ticket_no')] : strList(r, 'ticket_nos'),
    groupTicketId: optNum(r, 'group_ticket_id'),
    status: reqEnum(r, 'status', STATUSES),
    ...tripPart(r),
    plate: optStr(r, 'plate'),
    vehicleTypeName: optStr(r, 'vehicle_type_name'),
    driverName: optStr(r, 'driver_name'),
    helperName: optStr(r, 'helper_name'),
    ...stopsPart(r),
    fromStationId: optNum(r, 'from_station_id'),
    toStationId: optNum(r, 'to_station_id'),
    pickupStopId: optNum(r, 'pickup_stop_id'),
    dropoffStopId: optNum(r, 'dropoff_stop_id'),
    hasLuggage: r.has_luggage == null ? false : reqBool(r, 'has_luggage'),
    luggageNote: optStr(r, 'luggage_note'),
    agentId: optNum(r, 'agent_id'),
    phoneExtra: strList(r, 'phone_extra'),
    note: optStr(r, 'note'),
    zeroPriceReason: optStr(r, 'zero_price_reason'),
    seatCodes,
    seatCount: optNum(r, 'seat_count') ?? seatCodes.length,
    subSeatCount: optNum(r, 'sub_seat_count') ?? 0,
    totalAmount: optNum(r, 'total_amount') ?? 0,
    bookedByName: optStr(r, 'booked_by_name'),
    bookedByCode: optStr(r, 'booked_by_code'),
    bookedStationName: optStr(r, 'booked_station_name'),
    soldByName: optStr(r, 'sold_by_name'),
    soldByCode: optStr(r, 'sold_by_code'),
    channel: optStr(r, 'channel'),
    actedAt: optTime(r, 'acted_at'),
  };
};
const toHistoryCancellation = (r: Row): HistoryCancellation => ({
  id: reqNum(r, 'cancellation_id'),
  ticketNo: optStr(r, 'ticket_no'),
  prevStatus: r.prev_status == null ? null : reqEnum(r, 'prev_status', STATUSES),
  ...tripPart(r),
  ...stopsPart(r),
  seatCode: reqStr(r, 'seat_code'),
  unitPrice: optNum(r, 'unit_price') ?? 0,
  reason: optStr(r, 'reason'),
  cancelledByName: optStr(r, 'cancelled_by_name'),
  cancelledByCode: optStr(r, 'cancelled_by_code'),
  cancelledAt: optTime(r, 'cancelled_at'),
});

export const listHistory = async (h: HistoryQuery, signal?: AbortSignal): Promise<Paged<HistoryRow>> =>
  toPaged(await request(`/booking/history?${historyQs(h)}`, { signal }), toHistoryRow);
export const listHistoryCancellations = async (h: HistoryQuery, signal?: AbortSignal): Promise<Paged<HistoryCancellation>> =>
  toPaged(await request(`/booking/history/cancellations?${historyQs(h)}${h.kind ? `&kind=${h.kind}` : ''}`, { signal }), toHistoryCancellation);
export async function getHistoryFilters(signal?: AbortSignal): Promise<HistoryFilterOptions> {
  const r = asRow(await request('/booking/history/filters', { signal }));
  return {
    directions: optRows(r, 'directions').map((x) => ({ id: reqNum(x, 'id'), label: reqStr(x, 'label') })),
    routes: optRows(r, 'routes').map((x) => ({ id: reqNum(x, 'id'), label: reqStr(x, 'label'), directionId: reqNum(x, 'direction_id') })),
    staff: optRows(r, 'staff').map((x) => ({ id: reqStr(x, 'id'), code: optStr(x, 'code'), name: reqStr(x, 'name') })),
    stations: optRows(r, 'stations').map(toStation),
  };
}

const toTimeline = (r: Row): TicketTimelineEntry => ({
  historyId: reqNum(r, 'history_id'),
  ticketId: reqNum(r, 'ticket_id'),
  ticketNo: optStr(r, 'ticket_no'),
  versionNo: optNum(r, 'version_no') ?? 1,
  event: reqEnum(r, 'event_type', TICKET_EVENTS),
  status: reqEnum(r, 'status', ['hold', 'sold', 'cancelled', 'transferred'] as const),
  reason: optStr(r, 'reason'),
  changedFields: optStr(r, 'changed_fields')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean),
  seatCodes: strList(r, 'seat_codes'),
  totalAmount: optNum(r, 'total_amount') ?? 0,
  paidAmount: optNum(r, 'paid_amount') ?? 0,
  paymentAmount: optNum(r, 'payment_amount'),
  paymentMethod: optStr(r, 'payment_method'),
  customerName: optStr(r, 'customer_name'),
  phone: optStr(r, 'phone'),
  tripName: stripTimeSuffix(optStr(r, 'trip_name')),
  departDate: optStr(r, 'depart_date').slice(0, 10),
  departTime: optStr(r, 'depart_time').slice(0, 5),
  actedByName: optStr(r, 'acted_by_name'),
  actedStationName: optStr(r, 'acted_station_name'),
  actedAt: optTime(r, 'acted_at'),
});
/** Dòng thời gian của một vé (v_ticket_timeline, B33) — cần khóa view_ticket_history (C24). */
export const getTicketTimeline = async (ticketId: number, signal?: AbortSignal): Promise<TicketTimelineEntry[]> =>
  asRows(await request(`/booking/tickets/${ticketId}/timeline`, { signal })).map(toTimeline);

/* ---------- ghi ---------- */

/**
 * Đặt / bán N ghế trong MỘT lần gọi: backend tạo N vé (mỗi ghế một vé) cùng `group_ticket_id`, `deposit` là TỔNG cọc (chia đều theo ghế, dư dồn vé đầu).
 * Kết quả có `tickets[]` để báo đủ mã vé và in đúng mã / QR cho từng ghế.
 */
export const bookTicket = async (tripId: number, seatCodes: string[], f: TicketFormInput, deposit: MoneyInput | null, rebook = false) =>
  created(
    await request('/booking/tickets', {
      method: 'POST',
      body: { trip_id: tripId, seat_codes: seatCodes, ...formBody(f), deposit: moneyBody(deposit), rebook },
    }),
  );

export const sellNewTicket = async (tripId: number, seatCodes: string[], f: TicketFormInput, method: PayMethod, rebook = false) =>
  created(
    await request('/booking/tickets/sell', {
      method: 'POST',
      body: { trip_id: tripId, seat_codes: seatCodes, ...formBody(f), payment_method: method, rebook },
    }),
  );

/**
 * `infoScope` (chỉ vé thuộc nhóm): 'group' = áp thông tin chung cho MỌI vé đang đặt cùng nhóm (nút "Tất cả"), 'one' = chỉ vé này (bấm tên ghế lẻ).
 * Không truyền = như trước (backend áp cho cả nhóm, B30).
 */
export const editHoldTicket = async (ticketId: number, f: TicketFormInput, deposit: MoneyInput, infoScope?: 'one' | 'group') =>
  void (await request(`/booking/tickets/${ticketId}`, {
    method: 'PATCH',
    body: { ...formBody(f), deposit_amount: deposit.amount, deposit_method: deposit.method, ...(infoScope ? { info_scope: infoScope } : {}) },
  }));

export const sellTicket = async (ticketId: number, seatCodes: string[], method: PayMethod, edit: TicketFormInput | null) =>
  created(
    await request(`/booking/tickets/${ticketId}/sell`, {
      method: 'POST',
      body: { seat_codes: seatCodes, payment_method: method, edit: edit ? formBody(edit) : null },
    }),
  );

export const addToGroup = async (ticketId: number, seatCodes: string[]) =>
  created(await request(`/booking/tickets/${ticketId}/group-add`, { method: 'POST', body: { seat_codes: seatCodes } }));

/** "Đặt thêm cho nhóm" nhiều ghế → mỗi ghế một vé riêng (cùng nhóm với vé mẫu). Trả vé của ghế cuối cùng. */
export const addToGroupPerSeat = async (ticketId: number, seatCodes: string[]) => {
  let last: CreatedTickets = { ticketId, ticketNo: '', tickets: [] };
  for (const [i, code] of seatCodes.entries()) {
    try {
      last = await addToGroup(ticketId, [code]);
    } catch (err) {
      const left = seatCodes.slice(i).join(', ');
      throw new Error(`Đã đặt thêm ${i} ghế, chưa đặt được ghế ${left}: ${err instanceof Error ? err.message : 'lỗi không rõ'}.`);
    }
  }
  return last;
};

/** `ticketId` (nối tuyến): ghế có nhiều vé theo chặng → chỉ hủy ghế của ĐÚNG vé này; không truyền = như cũ (vé duy nhất của ghế). */
export const cancelSeats = async (tripId: number, seatCodes: string[], reason: string, refund: MoneyInput | null, ticketId: number | null = null) =>
  void (await request(`/booking/trips/${tripId}/cancel-seats`, {
    method: 'POST',
    body: { seat_codes: seatCodes, reason: reason.trim(), refund: moneyBody(refund), ...(ticketId != null ? { ticket_id: ticketId } : {}) },
  }));

/**
 * `ticketId` (nối tuyến): chỉ chuyển vé này khỏi ghế nguồn có nhiều vé theo chặng; không truyền = như cũ.
 * `scope` (C8): 'group' = chuyển CẢ NHÓM (sang phơi khác các vé mới lập một nhóm mới), 'ticket' = đơn một vé (mặc định của backend).
 */
export const transferSeats = async (
  tripId: number,
  seatCodes: string[],
  toTripId: number,
  toSeatCodes: string[],
  ticketId: number | null = null,
  scope: 'ticket' | 'group' = 'ticket',
) =>
  void (await request(`/booking/trips/${tripId}/transfer`, {
    method: 'POST',
    body: { seat_codes: seatCodes, to_trip_id: toTripId, to_seat_codes: toSeatCodes, scope, ...(ticketId != null ? { ticket_id: ticketId } : {}) },
  }));

export const restoreCancelled = async (cancellationId: number, toTripId: number, toSeatCode: string) =>
  created(await request(`/booking/cancellations/${cancellationId}/restore`, { method: 'POST', body: { to_trip_id: toTripId, to_seat_code: toSeatCode } }));

/** Giữ tạm (hoặc gia hạn) các ghế trống đang chọn. */
export const holdSeats = async (tripId: number, seatCodes: string[]) =>
  void (await request(`/booking/trips/${tripId}/holds`, { method: 'POST', body: { seat_codes: seatCodes }, keepCache: true }));

/** Nhả ghế đang giữ của chính mình; `keepalive` khi gọi lúc trang đang đóng. */
export const releaseSeats = async (tripId: number, seatCodes: string[], keepalive = false) =>
  void (await request(`/booking/trips/${tripId}/holds`, { method: 'DELETE', body: { seat_codes: seatCodes }, keepalive, keepCache: true }));

/**
 * Xác nhận ĐÃ LÊN XE thủ công (nhân viên bán vé tích ghế, không cần quét QR):
 *   POST /booking/trips/:id/boarding  { items: [{ ticket_id, seat_code }] } → { confirmed: n }  (quyền sell_ticket; chỉ vé status = sold; phơi không hủy)
 *   Ghi boarded_at = now, boarded_by = người gọi, boarded_manual = true (theo từng vé với ghế nối tuyến); vé đã lên xe thì bỏ qua (gọi lại không lỗi).
 *   Sơ đồ ghế trả boarded_manual ở seats[] và seats[].tickets[] / tickets[] (true = nhân viên xác nhận, false = quét QR). Chưa có API "bỏ xác nhận".
 */
export const confirmBoarding = async (tripId: number, items: ReadonlyArray<{ ticketId: number; seatCode: string }>) =>
  void (await request(`/booking/trips/${tripId}/boarding`, {
    method: 'POST',
    body: { items: items.map((i) => ({ ticket_id: i.ticketId, seat_code: i.seatCode })) },
  }));

/**
 * LƠ XE QUÉT QR VÉ để xác nhận khách lên xe (C18, backend 2026-11-23):
 *   POST /booking/boarding/scan  { qr_text }   khóa scan_boarding, CHỈ tài xế / phụ xe của phơi (admin gốc luôn có); quét lại vé đã lên xe → 409 ALREADY_BOARDED.
 *   POST /booking/boarding/undo  { qr_text }   khóa undo_boarding — bấm nhầm thì hoàn tác; KHÔNG có nút "bỏ xác nhận" cho nhân viên bán vé.
 *   `qr_text` = chữ trong mã QR in trên vé (HN1|<json>|<chữ ký>), frontend gửi nguyên văn, không tự giải mã / kiểm chữ ký.
 *   Phản hồi (scan và undo): { ticket_no, seat_code, customer_name, trip_name, depart_date, depart_time, boarded_at }; trường nào thiếu thì để trống.
 *   Lỗi: 403 FORBIDDEN (không phải tài xế / phụ xe của phơi), 422 INVALID_QR (QR sai chữ ký / không đọc được), 409 ALREADY_BOARDED / NOT_BOARDED /
 *   SEAT_NOT_HELD / TRIP_CANCELLED. Màn quét hiện nguyên câu của backend (describeError); chỉ ALREADY_BOARDED hiện dạng cảnh báo.
 */
const toBoarding = (r: Row): BoardingResult => ({
  ticketNo: optStr(r, 'ticket_no'),
  seatCode: optStr(r, 'seat_code'),
  customerName: optStr(r, 'customer_name'),
  tripName: optStr(r, 'trip_name'),
  departDate: optStr(r, 'depart_date').slice(0, 10),
  departTime: optStr(r, 'depart_time').slice(0, 5),
  boardedAt: optStrOrNull(r, 'boarded_at'),
});
export const scanBoarding = async (qrText: string): Promise<BoardingResult> =>
  toBoarding(asRow(await request('/booking/boarding/scan', { method: 'POST', body: { qr_text: qrText.trim() } })));
export const undoBoarding = async (qrText: string): Promise<BoardingResult> =>
  toBoarding(asRow(await request('/booking/boarding/undo', { method: 'POST', body: { qr_text: qrText.trim() } })));

/** Ghi lý do in lại vé đã bán cho các ghế `seatCodes` của phơi (gọi sau khi đã mở được cửa sổ in). */
export const logReprint = async (tripId: number, seatCodes: string[], reason: string) =>
  void (await request(`/booking/trips/${tripId}/reprints`, { method: 'POST', body: { seat_codes: seatCodes, reason: reason.trim() } }));

/** Lưu thứ tự sắp tay (kéo thả) danh sách hành khách của phơi — `ticketIds` là MỌI vé của phơi theo thứ tự mới. */
export const setPaxOrder = async (tripId: number, ticketIds: number[]) =>
  void (await request(`/booking/trips/${tripId}/pax-order`, { method: 'PUT', body: { ticket_ids: ticketIds } }));

export async function addSubSeat(tripId: number): Promise<string> {
  return reqStr(asRow(await request(`/booking/trips/${tripId}/sub-seats`, { method: 'POST' })), 'seat_code');
}
