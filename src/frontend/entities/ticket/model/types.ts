/**
 * Đặt vé / bán vé — model frontend ánh xạ Plan/ERD_DatVe (giai đoạn 1, quyết định 18): ticket, trip_seat.ticket_id,
 * seat_cancellation, ticket_payment (chỉ đọc số tổng), customer (suy từ SĐT), agent.
 * Mã vé, số tiền đã thu, còn nợ… do backend tính (view v_ticket, B1); frontend không tự sinh mã chính thức.
 */

/** ticket.status còn hiệu lực trên sơ đồ ghế (cancelled / transferred không còn ghế nên không hiện ở đây). */
export type TicketStatus = 'hold' | 'sold';

/** ticket.guest_type (CHECK). */
export const GUEST_TYPES = ['Khách trạm', 'Trung chuyển', 'Rước đường'] as const;
export type GuestType = (typeof GUEST_TYPES)[number];

/** ticket_payment.method (CHECK). */
export const PAY_METHODS = ['Tiền mặt', 'Chuyển khoản'] as const;
export type PayMethod = (typeof PAY_METHODS)[number];

/** trip_seat.floor_type. */
export type FloorType = 'down' | 'up' | 'extra' | 'sub';

/** trips.status (ERD_Phoi) — màn đặt vé chỉ đọc. */
export type BookingTripStatus = 'open' | 'departed' | 'reopened' | 'cancelled';

/** Phơi trong danh sách Zone 1 (đã join tên hướng / tuyến / loại xe / xe / tài xế) + số ghế tính từ vé. */
export interface BookingTrip {
  id: number;
  code: string;
  name: string;
  /** YYYY-MM-DD */
  departDate: string;
  /** HH:MM */
  departTime: string;
  directionId: number;
  directionLabel: string;
  routeId: number;
  routeLabel: string;
  /** Trạm đi / trạm đến của phơi (trip.from_station_id / to_station_id, ERD_Phoi). Dùng cho Bộ lọc nâng cao. */
  fromStationId: number;
  toStationId: number;
  /**
   * Trạm khách LÊN được (board_station_ids) và XUỐNG được (alight_station_ids) của phơi. LUẬT (chốt 15/11/2026): MỌI trạm trên lộ trình phơi
   * đều nhận và trả khách được, đi ĐÚNG CHIỀU (trạm đi đứng trước trạm đến) — trạm đầu chỉ lên, trạm cuối chỉ xuống. Dùng lọc "phơi phù hợp
   * với khách" (tripServes) khi backend chưa trả routeStationIds.
   */
  boardStationIds: number[];
  alightStationIds: number[];
  /** Lộ trình có thứ tự (route_station_ids: trạm đi → trạm nhận thêm theo seq → trạm đến); null = backend chưa trả (BACKEND_TODO C15). */
  routeStationIds: number[] | null;
  /** Thứ tự hướng / tuyến như trang Admin (sort_order) — để bộ lọc Hướng đi / Tuyến sắp đúng thứ tự Admin. */
  directionSort: number;
  routeSort: number;
  vehicleTypeName: string;
  /** Để màn Chỉ định xe lọc xe cùng loại và chọn sẵn xe / tài xế / phụ xe hiện tại. */
  vehicleTypeId: number;
  vehicleId: number | null;
  driverId: number | null;
  helperId: number | null;
  plate: string;
  driverName: string;
  helperName: string;
  status: BookingTripStatus;
  /**
   * Phơi KHÔNG nhận ghi vé (B12, C13, ERD_KetPhoi P1): đã hủy, đã khởi hành mà không có Re-open đang mở (kể cả admin gốc), hoặc đã đóng băng.
   * Backend tính; frontend chỉ dùng để khoá nút. Trong Re-open, thao tác vé ĐÃ BÁN còn cần khóa edit_after_departure (frontend khoá thêm theo khóa).
   */
  sellLocked: boolean;
  /** Số ghế bán được (ô không ẩn của sơ đồ + ghế phụ). */
  seatTotal: number;
  /** Số ghế đang có vé (hold + sold). */
  seatBooked: number;
}

/** trip_seat (cấu trúc ghế của phơi) + ticket_id. */
/**
 * Một vé trên ghế theo CHẶNG của lộ trình phơi (NỐI TUYẾN, BACKEND_TODO C13): ghế A1 có vé A → B rồi vé B → D. `fromSeq` / `toSeq` = vị trí
 * trạm đi / trạm đến trong lộ trình (routeStops, 0 = trạm đầu); vé chiếm [fromSeq, toSeq). null = CẢ TUYẾN (backend cũ chỉ trả ticket_id, hoặc vé
 * không có mã trạm).
 */
export interface SeatTicket {
  ticketId: number;
  fromSeq: number | null;
  toSeq: number | null;
  /** Chữ QR của vé này trên ghế này (`HN1|<json>|<chữ ký>`, backend tính lại mỗi lần đọc); null = chưa có. */
  qrText?: string | null;
  /** Lúc quét QR lên xe (ISO) — theo TỪNG vé (thẻ nối tuyến); null = chưa lên. */
  boardedAt?: string | null;
  boardedByName?: string | null;
  /** true = nhân viên bán vé xác nhận thủ công, false / không có = quét QR. */
  boardedManual?: boolean;
}

export interface TripSeat {
  seatCode: string;
  /** Tên hiển thị (layout_seats.label), rỗng = mã ghế. */
  label: string;
  floorType: FloorType;
  isHidden: boolean;
  sortOrder: number;
  /** Giá niêm yết của ghế TRỐNG (B1). */
  price: number;
  /** Vé ĐẦU TIÊN (theo chặng) của ghế; null = ghế trống. Ghế nối tuyến có nhiều vé — xem `tickets`. */
  ticketId: number | null;
  /** Mọi vé trên ghế theo chặng, sắp theo trạm đi (rỗng = ghế trống). */
  tickets: SeatTicket[];
  /** trip_seat.boarded_at (ISO) của vé ĐẦU TIÊN: lơ xe đã quét QR xác nhận khách lên xe; null / thiếu = chưa lên. Chỉ ghi qua app quét. */
  boardedAt?: string | null;
  /** Người quét lên xe (tài xế / phụ xe). */
  boardedByName?: string | null;
  /** true = nhân viên bán vé xác nhận lên xe thủ công; false / thiếu = quét QR. */
  boardedManual?: boolean;
  /** Chữ QR của vé đầu tiên trên ghế (in lên vé); ghế trống = null. Vé khác trên ghế nối tuyến: xem `tickets[].qrText`. */
  qrText?: string | null;
}

/** ticket + các số tổng của view v_ticket (B1) + tên người đặt / bán do backend join. */
/** Tài xế trung chuyển của một chặng của vé. done: chặng đã Đã đón / Đã trả. */
export interface ShuttleDriverInfo {
  leg: 'pickup' | 'dropoff';
  name: string;
  phone: string;
  done: boolean;
}

export interface Ticket {
  id: number;
  ticketNo: string;
  status: TicketStatus;
  /** Mã nhóm (B30): các vé cùng giá trị là một nhóm; null = vé đứng riêng. */
  groupTicketId: number | null;
  customerName: string;
  phone: string;
  phoneExtra: string[];
  /**
   * Tài xế trung chuyển đã gán cho các chặng của vé (shuttle_assignment.driver_id NOT NULL; rỗng = chưa có). Có phần tử → SĐT chính KHÓA, chỉ
   * thêm SĐT phụ (ERD_Trungchuyen TC-21 c) và hủy / chuyển một phần ghế phải cảnh báo báo tài xế (TC-16 a).
   */
  shuttleDrivers: ShuttleDriverInfo[];
  /** Các chặng trung chuyển đã IN vé (shuttle_assignment.ticket_printed_at NOT NULL); rỗng = chưa in. Đổi màu tag TC trên sơ đồ ghế, hiện "Đã in vé" ở bảng. */
  shuttlePrintedLegs: Array<'pickup' | 'dropoff'>;
  guestType: GuestType;
  firstStop: string;
  lastStop: string;
  fromStationId: number | null;
  toStationId: number | null;
  pickupAddress: string;
  /** Điểm dừng (stop_station) người bán CHỌN từ gợi ý ở ô Địa điểm rước; null khi gõ tay không khớp danh mục (ERD_DatVe C29). */
  pickupStopId: number | null;
  dropoffAddress: string;
  /** Điểm dừng người bán CHỌN từ gợi ý ở ô Trung chuyển đến (thuộc trạm đến); null khi gõ tay không khớp danh mục (ERD_DatVe C29). */
  dropoffStopId: number | null;
  hasLuggage: boolean;
  luggageNote: string;
  note: string;
  unitPrice: number;
  isDoubleSeat: boolean;
  zeroPriceReason: string;
  agentId: number | null;
  agentName: string;
  /** Mã ghế của vé (trip_seat.ticket_id = vé), backend sắp theo thứ tự sơ đồ. */
  seatCodes: string[];
  /** SUM(deposit) — để hiện "Cọc" trên thẻ ghế. */
  depositAmount: number;
  /** Phương thức của dòng deposit gần nhất (null = chưa cọc) — mặc định cho phần cọc tăng / hoàn khi sửa vé (B4). */
  depositMethod: PayMethod | null;
  /** Đã thu ròng = deposit + payment + transfer_in − refund − transfer_out (B1, B23). */
  paidAmount: number;
  /** unit_price × số ghế. */
  totalAmount: number;
  /** GREATEST(0, total − paid). */
  remainingAmount: number;
  bookedByName: string;
  /** employees.employee_code của người đặt; admin gốc (không có nhân viên) = ''. */
  bookedByCode: string;
  soldByName: string;
  /** employees.employee_code của người bán; '' khi vé còn hold hoặc admin gốc. */
  soldByCode: string;
  /** Số dòng lịch sử của vé (cả các vé trước trong chuỗi chuyển / đặt lại) — cho nút "Lịch sử vé (n)" mà chưa cần tải timeline. */
  historyCount: number;
  createdAt: number | null;
  updatedAt: number | null;
  /**
   * Thứ tự sắp tay của vé trong danh sách hành khách của phơi (ticket.pax_order, 1, 2, 3…; null = chưa sắp). Dùng cho kiểu sắp xếp
   * "Thủ công" ở tab Hành khách / Rước đường — lưu trên server nên mọi quầy thấy cùng một thứ tự.
   */
  paxOrder: number | null;
  /** Kênh bán của vé (counter | pickup | online); '' khi backend chưa trả. */
  channel: string;
  /**
   * Vé khách đặt qua website, còn hạn giữ chỗ và đang chờ khách thanh toán (backend `online_pending`). Nhân viên chỉ BÁN (thu tiền tại quầy) được;
   * sửa / hủy / chuyển bị chặn (409 ONLINE_HOLD) cho tới khi khách trả tiền hoặc hết hạn giữ chỗ.
   */
  onlinePending: boolean;
  /** Hạn giữ chỗ (ms) của vé hold; null = không có. */
  holdExpiresAt: number | null;
  /** Đơn thanh toán online chứa vé; null = vé không đi qua đơn online. */
  paymentOrderId: number | null;
}

/**
 * Ghế đang được một nhân viên CHỌN (seat_holds): giữ tạm 5 phút, người chọn gia hạn mỗi 2 phút. Người khác thấy nhãn "<tên> đang chọn"
 * và không chọn / đặt được ghế đó cho tới khi người kia bỏ chọn hoặc hết hạn.
 */
export interface SeatHold {
  seatCode: string;
  /** Chính người đang xem giữ (kể cả ở tab / máy khác của cùng tài khoản). */
  mine: boolean;
  byName: string;
  expiresAt: number | null;
}

/** Một lần IN LẠI vé đã bán (ticket_reprint, bảng MỚI) — lý do bắt buộc; hiện ở tab "In lại vé" của phơi. */
export interface TicketReprint {
  id: number;
  ticketId: number;
  ticketNo: string;
  /** Các ghế được in lại trong lần này (có thể ít hơn số ghế của vé). */
  seatCodes: string[];
  reason: string;
  printedAt: number | null;
  printedByName: string;
  /** Mã nhân viên người in (employees.employee_code qua users). */
  printedByCode: string;
  /** Mã lần bấm "In lại" (C22): một lần bấm = một giá trị cho mọi vé / ghế của lần đó; null = dòng cũ chưa có (gom theo giây). */
  batchId: number | null;
  customerName: string;
  phone: string;
  firstStop: string;
  lastStop: string;
}

/** seat_cancellation + bản chụp khách của vé gốc (join ticket) để hiện bảng Ghế hủy. */
export interface SeatCancellation {
  id: number;
  ticketId: number;
  ticketNo: string;
  seatCode: string;
  prevStatus: TicketStatus | null;
  unitPrice: number;
  reason: string;
  cancelledAt: number | null;
  cancelledByName: string;
  /** Mã nhân viên người hủy (employees.employee_code qua users, như booked_by_code của tab Lịch sử). */
  cancelledByCode: string;
  customerName: string;
  phone: string;
  /** Loại khách + điểm rước / trả của vé gốc — cột "Hành trình" dạng PaxRoute như tab Lịch sử (seat-map cancellations[], C11). */
  guestType: GuestType;
  firstStop: string;
  lastStop: string;
  pickupAddress: string;
  dropoffAddress: string;
  /** Ghi chú của vé gốc — để thẻ ghế hủy hiện như lúc còn khách. */
  note: string;
  /** Số đã hoàn khi hủy (SUM refund ghi cùng lần hủy), 0 = không hoàn. */
  refundAmount: number;
  /**
   * Mã vé MỚI đã tạo khi đặt lại ghế hủy này (ticket.restored_from_cancellation_id = dòng này); rỗng = chưa đặt lại.
   * Đã đặt lại thì ghế rời "Danh sách ghế hủy (đặt lại được)" và không đặt lại lần nữa (yêu cầu 11/2026, thay quyết định 27).
   */
  restoredTicketNo: string;
}

/** Một khách quá khứ gợi ý khi nhập SĐT (GET /booking/customer-suggest): lần đặt GẦN NHẤT của số điện thoại đó. */
export interface CustomerSuggestion {
  phone: string;
  name: string;
  fromStationId: number | null;
  toStationId: number | null;
  firstStop: string;
  lastStop: string;
}

export interface StationOption {
  id: number;
  name: string;
}

/** Điểm dừng đang hoạt động (stop_station) — nguồn gợi ý ô Địa điểm rước / Trung chuyển đi / Trung chuyển đến (ERD_DatVe C29). */
export interface StopOption {
  id: number;
  stationId: number;
  name: string;
}

/** Giá theo (trạm đi, trạm đến) cho loại xe của phơi — đọc từ station_price (ERD_Gia), dùng điền sẵn ô giá (B5). */
export interface TripFare {
  fromStationId: number;
  toStationId: number;
  price: number;
  /** 0 = loại xe này KHÔNG có ghế đôi (không tự tính giá đơn × 2). */
  doubleSeatPrice: number;
}

/**
 * Một điểm trên lộ trình của phơi: trạm đi (trip.from_station_id) → các trạm nhận thêm khách (trip_pickup_station, theo cột seq
 * — cột MỚI đề xuất cho backend) → trạm đến (trip.to_station_id). ERD_Phoi.
 */
export interface RouteStop {
  stationId: number;
  name: string;
  kind: 'start' | 'pickup' | 'end';
}

/** Toàn bộ dữ liệu sơ đồ ghế của 1 phơi (GET /booking/trips/:id/seat-map). */
export interface SeatMap {
  trip: BookingTrip;
  /** Số ô mỗi hàng của sơ đồ (layout.cols_per_row). */
  colsPerRow: 2 | 3;
  seats: TripSeat[];
  tickets: Ticket[];
  cancellations: SeatCancellation[];
  /** Các lần in lại vé của phơi, mới nhất trước (reprints; backend chưa trả → []). */
  reprints: TicketReprint[];
  /** Ghế đang được nhân viên chọn (chưa hết hạn), kể cả của chính mình (holds). */
  holds: SeatHold[];
  /** Gợi ý Trạm đi / Trạm đến của phơi (trạm đi / đến / nhận thêm của tuyến). */
  fromStations: StationOption[];
  toStations: StationOption[];
  fares: TripFare[];
  /** Lộ trình đã sắp đúng thứ tự đi (route_stops: trạm đi → trạm nhận thêm theo seq → trạm đến). */
  routeStops: RouteStop[];
  /**
   * Backend đã hỗ trợ NỐI TUYẾN (seat-map trả `tickets[]` theo chặng trên từng ghế + route_stops). false = backend cũ (1 ghế 1 vé): giao diện
   * nối tuyến tự ẩn, mọi thứ như trước.
   */
  segmented: boolean;
}

/** ticket_history.event_type (ERD_DatVe B33) — cùng tên action của activity_logs (B18). */
export const TICKET_EVENTS = [
  'migrated',
  'book',
  'edit',
  'add_group',
  'sell',
  'split_sell',
  'cancel_seat',
  'transfer',
  'restore',
  'rebook',
  'refund',
  'assign_pickup',
  'reprint',
] as const;
export type TicketEvent = (typeof TICKET_EVENTS)[number];

/**
 * Một bản chụp của v_ticket_timeline (B33, C24): vé đổi nội dung / ghế / trạng thái / tiền lần nào thì có một dòng.
 * Dòng thời gian của một vé gồm cả các vé TRƯỚC nó trong chuỗi (vé gốc khi chuyển ghế: transferred_from_ticket_id; vé bị hủy khi đặt
 * lại vé hủy: restored_from_cancellation_id → seat_cancellation.ticket_id) để thấy đủ Đặt → Hủy → Đặt lại → Hủy…; vé "Đặt lại" từ
 * trang Lịch sử không lưu vé nguồn (C21) nên chuỗi dừng ở đó.
 */
export interface TicketTimelineEntry {
  historyId: number;
  ticketId: number;
  ticketNo: string;
  versionNo: number;
  event: TicketEvent;
  /** Trạng thái vé SAU thao tác. */
  status: 'hold' | 'sold' | 'cancelled' | 'transferred';
  reason: string;
  /** Tên cột đổi so với bản trước (changed_fields), rỗng ở bản đầu. */
  changedFields: string[];
  seatCodes: string[];
  totalAmount: number;
  paidAmount: number;
  /** Số tiền của dòng ticket_payment gây ra lần chụp (payment_id), null = không có. */
  paymentAmount: number | null;
  paymentMethod: string;
  customerName: string;
  phone: string;
  /** Phơi lúc chụp (trip_* chụp ở ticket_history). */
  tripName: string;
  departDate: string;
  departTime: string;
  actedByName: string;
  actedStationName: string;
  actedAt: number | null;
}

/** agent */
export interface Agent {
  id: number;
  code: string;
  name: string;
  commissionRate: number;
}

/** app_settings liên quan đặt vé (B29). */
export interface BookingSettings {
  requirePhone: boolean;
  requireName: boolean;
}

/** Một dòng kết quả tra cứu khách (ô tìm kiếm SĐT / mã vé / tên). */
export interface TicketSearchHit {
  ticketId: number;
  ticketNo: string;
  /** Nhóm vé (mỗi ghế một vé cùng nhóm); null = vé đứng riêng / backend cũ. */
  groupTicketId: number | null;
  tripId: number;
  tripName: string;
  departDate: string;
  departTime: string;
  customerName: string;
  phone: string;
  seatCodes: string[];
  status: TicketStatus;
}

/* ---------- Lịch sử (B33, B34) ---------- */

/**
 * Một dòng v_customer_history: bản chụp CUỐI của một vé còn hiệu lực (hold / sold), mỗi vé một dòng (C22).
 * Phần khách / chặng / ghế / tiền là bản chụp ở ticket_history; phần trip_* (tên phơi, biển số, tài xế...) là phơi HIỆN TẠI (JOIN trip, B34).
 */
export interface HistoryRow {
  ticketId: number;
  ticketNo: string;
  /** Mã của MỌI vé trong dòng (backend gộp mỗi NHÓM một dòng, C21); thiếu `ticket_nos` thì chỉ có `ticketNo`. */
  ticketNos: string[];
  /** Nhóm vé (mỗi ghế một vé cùng nhóm); null = vé đứng riêng. */
  groupTicketId: number | null;
  status: TicketStatus;
  tripId: number;
  tripName: string;
  routeLabel: string;
  departDate: string;
  departTime: string;
  plate: string;
  vehicleTypeName: string;
  driverName: string;
  helperName: string;
  customerName: string;
  phone: string;
  phoneExtra: string[];
  guestType: GuestType;
  firstStop: string;
  lastStop: string;
  /** Mã trạm đi / đến chụp ở ticket_history (null = dòng cũ chưa có) — để Đặt lại vé lọc phơi theo trạm của khách. */
  fromStationId: number | null;
  toStationId: number | null;
  pickupAddress: string;
  dropoffAddress: string;
  /** Mã điểm dừng đón / trả, baga, đại lý của nhóm (C21; null / false / '' khi backend không trả). */
  pickupStopId: number | null;
  dropoffStopId: number | null;
  hasLuggage: boolean;
  luggageNote: string;
  agentId: number | null;
  note: string;
  zeroPriceReason: string;
  seatCodes: string[];
  seatCount: number;
  /** > 0 thì vé có ghế phụ (B35). */
  subSeatCount: number;
  totalAmount: number;
  bookedByName: string;
  /** employees.employee_code của người đặt (NV00001) — cột "Mã NV" hiện mã, tên chỉ ở tooltip. */
  bookedByCode: string;
  bookedStationName: string;
  /** '' khi vé còn hold (B34: người bán hiện "—"). */
  soldByName: string;
  soldByCode: string;
  /** Kênh bán của vé (ticket.channel): counter | pickup | online; '' khi backend chưa trả. Vé online hiện tag "Online" ở cột Người bán. */
  channel: string;
  /** acted_at của bản cuối — lần thao tác gần nhất. */
  actedAt: number | null;
}

/** Một ghế hủy ở MỌI phơi (nút "Ghế hủy" của tab Lịch sử): seat_cancellation + bản chụp khách của vé gốc + phơi. */
export interface HistoryCancellation {
  id: number;
  ticketNo: string;
  prevStatus: TicketStatus | null;
  tripId: number;
  tripName: string;
  routeLabel: string;
  departDate: string;
  departTime: string;
  customerName: string;
  phone: string;
  guestType: GuestType;
  firstStop: string;
  lastStop: string;
  pickupAddress: string;
  dropoffAddress: string;
  seatCode: string;
  unitPrice: number;
  reason: string;
  cancelledByName: string;
  /** Mã nhân viên người hủy — cột "Nhân viên" hiện mã (thống nhất với tab Ghế hủy của phơi). */
  cancelledByCode: string;
  cancelledAt: number | null;
}

export const HOUR_SLOTS = ['morning', 'afternoon', 'evening'] as const;
/** Khung giờ theo giờ khởi hành: sáng 00–12, chiều 12–18, tối 18–24. */
export type HourSlot = (typeof HOUR_SLOTS)[number];

/** Bộ lọc tab Lịch sử (B34). '' / null = không lọc. */
/** Loại vé của ghế hủy: vé đã đặt (hold) hay đã bán (sold); '' = tất cả. */
export type CancelKind = '' | 'hold' | 'sold';

export interface HistoryQuery {
  q: string;
  /** YYYY-MM-DD theo ngày đi (trip_depart_at). */
  date: string;
  directionId: number | null;
  routeId: number | null;
  hour: HourSlot | '';
  /** users.user_id: khớp booked_by HOẶC sold_by. */
  staffId: string;
  /** khớp booked_station_id HOẶC selling_station_id. */
  stationId: number | null;
  /** Chỉ dùng ở danh sách ghế hủy. */
  kind: CancelKind;
  page: number;
  pageSize: number;
}

export interface Paged<T> {
  items: T[];
  total: number;
}

/** Danh sách chọn cho bộ lọc, đã giới hạn theo trạm của người xem (F58). */
export interface HistoryFilterOptions {
  directions: Array<{ id: number; label: string }>;
  routes: Array<{ id: number; label: string; directionId: number }>;
  staff: Array<{ id: string; code: string; name: string }>;
  stations: StationOption[];
}

/* ---------- Dữ liệu form gửi lên ---------- */

/** Phần thông tin chung của vé (B30: phần sửa theo cho các vé chưa bán cùng nhóm). */
export interface TicketInfoInput {
  customerName: string;
  phone: string;
  phoneExtra: string[];
  guestType: GuestType;
  fromStationId: number | null;
  toStationId: number | null;
  firstStop: string;
  lastStop: string;
  pickupAddress: string;
  /** Điểm dừng (stop_station) người bán CHỌN từ gợi ý ở ô Địa điểm rước; null khi gõ tay không khớp danh mục (ERD_DatVe C29). */
  pickupStopId: number | null;
  dropoffAddress: string;
  /** Điểm dừng người bán CHỌN từ gợi ý ở ô Trung chuyển đến (thuộc trạm đến); null khi gõ tay không khớp danh mục (ERD_DatVe C29). */
  dropoffStopId: number | null;
  hasLuggage: boolean;
  luggageNote: string;
  note: string;
  agentId: number | null;
}

/**
 * Bộ lọc nâng cao của danh sách phơi (Zone 1). Trạm đi / trạm đến lọc ngay trên danh sách (phơi mang from/to station id);
 * điểm trung chuyển đi / đến gửi lên máy chủ (pickup_stop_id / dropoff_stop_id): phơi có ÍT NHẤT 1 vé hold/sold qua điểm đó.
 * null = không lọc ô đó.
 */
export interface TripAdvFilter {
  fromStationId: number | null;
  toStationId: number | null;
  pickupStopId: number | null;
  dropoffStopId: number | null;
}
export const NO_ADV_FILTER: TripAdvFilter = { fromStationId: null, toStationId: null, pickupStopId: null, dropoffStopId: null };
/** Số ô đang lọc (hiện trên nút Bộ lọc nâng cao). */
export const advFilterCount = (f: TripAdvFilter) => Object.values(f).filter((v) => v != null).length;

/** Thông tin vé + giá (panel Đặt vé). */
export interface TicketFormInput extends TicketInfoInput {
  unitPrice: number;
  isDoubleSeat: boolean;
  zeroPriceReason: string;
}

export interface MoneyInput {
  amount: number;
  method: PayMethod;
}

/** Kết quả đặt / bán: vé đầu + (đặt / bán N ghế) danh sách mọi vé vừa tạo, mỗi ghế một vé. `tickets` rỗng = backend cũ / thao tác một vé. */
export interface CreatedTickets {
  ticketId: number;
  ticketNo: string;
  tickets: Array<{ ticketId: number; ticketNo: string; seatCodes: string[] }>;
}

/**
 * Kết quả quét QR lên xe (POST /booking/boarding/scan | undo): vé và ghế vừa được xác nhận / hoàn tác. Mọi trường chỉ để HIỂN THỊ cho lơ xe
 * thấy quét đúng vé; trường nào backend chưa trả thì để trống.
 */
export interface BoardingResult {
  ticketNo: string;
  seatCode: string;
  customerName: string;
  tripName: string;
  departDate: string;
  departTime: string;
  /** Lúc xác nhận lên xe (ISO); undo thì null. */
  boardedAt: string | null;
}
