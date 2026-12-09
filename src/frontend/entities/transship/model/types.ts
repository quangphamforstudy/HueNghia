/**
 * Trung chuyển / Rước liền (ERD_Trungchuyen, giai đoạn 2): pickup_request (hàng chờ khách Rước liền), shuttle_assignment (chặng đón /
 * trả của vé hoặc của khách chờ), pickup_print_batch (giờ In rước, TC-2, TC-24). Màn Admin > Quản lý vận tải > Trung chuyển
 * đọc từ view v_transship_list (TC-18) — mỗi khách MỘT dòng ở mỗi tab.
 */

/** shuttle_assignment.leg. */
export type Leg = 'pickup' | 'dropoff';

/**
 * shuttle_assignment.status (CHECK). TỰ CẬP NHẬT, không ai đổi tay (TC-21): chặng đón waiting → enroute (có tài xế) → done (vé đã bán);
 * chặng trả waiting → done ngay khi chỉ định tài xế (không có enroute). Không còn 'issue': lý do ghi ở driver_note.
 */
export const LEG_STATUSES = ['waiting', 'enroute', 'done'] as const;
export type LegStatus = (typeof LEG_STATUSES)[number];

/** 4 tab của màn (TC-18). */
export const TRANSSHIP_TABS = ['all', 'pickup', 'walkin', 'dropoff'] as const;
export type TransshipTab = (typeof TRANSSHIP_TABS)[number];

/** ticket.status của vé trên một dòng (cancelled: vé Trung chuyển đã hủy nhưng còn tài xế chưa xong, TC-16b). */
export type RowTicketStatus = 'hold' | 'sold' | 'cancelled';

/** Một dòng shuttle_assignment (chặng) + xe / tài xế đã join. Chưa có dòng DB (chưa phân tài xế, chưa ghi chú) → backend trả status waiting, mọi trường rỗng. */
export interface LegState {
  status: LegStatus;
  driverId: number | null;
  driverName: string;
  driverPhone: string;
  vehicleId: number | null;
  plate: string;
  vehicleTypeName: string;
  /** Giờ CHỈ ĐỊNH tài xế (bắt đầu đi đón / trả) — TC-11. */
  startedAt: number | null;
  /** Giờ THẬT hệ thống ghi lúc sang done (TC-19). */
  completedAt: number | null;
  /** Giờ bấm "In vé trung chuyển" chặng đón lần mới nhất (shuttle_assignment.ticket_printed_at, TC-24) — cột "In lúc" của chặng đón. */
  ticketPrintedAt: number | null;
  driverNote: string;
  /** Ghi chú Phòng vé (office_note). */
  officeNote: string;
  /** Giờ + người sửa note gần nhất (v_note_last_edit, TC-21); null = chưa ai sửa / chưa có nhật ký. */
  driverNoteEdit: NoteEdit | null;
  officeNoteEdit: NoteEdit | null;
}

export interface NoteEdit {
  at: number;
  by: string;
}

/** Một dòng của v_transship_list. key = 'T:<ticketId>' (đã có vé) hoặc 'P:<pickupRequestId>' (khách Rước liền còn chờ). */
export interface TransshipRow {
  key: string;
  ticketId: number | null;
  ticketNo: string;
  ticketStatus: RowTicketStatus | null;
  /** Nhóm vé (mỗi ghế một vé cùng nhóm); null = vé đứng riêng, khách Rước liền còn chờ hoặc backend cũ chưa trả. */
  groupTicketId: number | null;
  /** Chỉ có ở dòng HIỂN THỊ đã gộp (mergeGroupRows): mọi dòng vé gộp vào đó, theo thứ tự ghế; dòng không gộp = không có (chỉ chính nó, xem membersOf). */
  members?: readonly TransshipRow[];
  /** Khác null khi là khách Rước liền (kể cả đã chỉ định xe — khi đó ticketId cũng có giá trị). */
  pickupRequestId: number | null;
  customerName: string;
  phone: string;
  /** SĐT phụ (chỉ được thêm, TC-21). */
  phoneExtra: string[];
  /** Số khách (pickup_request.ticket_count; vé: số ghế × 2 nếu ghế đôi). */
  guestCount: number;
  seatCodes: string[];
  tripId: number | null;
  tripName: string;
  departDate: string;
  departTime: string;
  fromPlace: string;
  toPlace: string;
  fromStationId: number | null;
  toStationId: number | null;
  /** ticket.guest_type của vé ('Khách trạm' | 'Trung chuyển' | 'Rước đường'). Chỉ vé Trung chuyển mới có chặng đón; chặng trả theo dropoffAddress, mọi loại khách. */
  guestType: string;
  pickupAddress: string;
  dropoffAddress: string;
  note: string;
  /** Giá 1 ghế của vé hiện tại (0 khi chưa có vé) — điền sẵn khi đổi chỉ định. */
  unitPrice: number;
  isDoubleSeat: boolean;
  /** Giờ nhập khách / giờ nhập vé. */
  createdAt: number | null;
  /** Giờ bán vé (ticket.sold_at; null khi chưa bán / chưa có vé) — cột "In lúc" của chặng trả: vé trả in cùng vé xe lúc bán (TC-24). */
  soldAt: number | null;
  /** Ngày thực tế của chặng đón / trả, YYYY-MM-DD (TC-13) — backend tính. '' = không có chặng. */
  pickupDay: string;
  dropoffDay: string;
  pickup: LegState;
  dropoff: LegState;
}

/** Đợt In rước MỚI NHẤT chưa ẩn (v_print_banner, TC-20 dạng 3): chỉ một dòng chữ giờ ở đầu trang, không gắn phơi. */
export interface PrintBatch {
  id: number;
  printedAt: number;
  /** HH:MM người có print_transship_list nhập khi bấm In rước. */
  labelTime: string;
}

/** Thông báo ghi chú Phòng vé cho điều hành trung chuyển (shuttle_notice, TC-20 dạng 1) chưa bị người đang xem đóng. */
export interface ShuttleNotice {
  id: number;
  /** Dòng để nhảy tới (backend đã lần theo chuỗi khách chờ → vé → khách chờ). */
  rowKey: string;
  leg: Leg;
  phone: string;
  noteSnapshot: string;
  createdAt: number;
}

export interface DriverOption {
  id: number;
  code: string;
  name: string;
  phone: string;
  license: string;
}
export interface ShuttleVehicleOption {
  id: number;
  plate: string;
  vehicleTypeId: number | null;
  vehicleTypeName: string;
  /** vehicles.default_driver_id (Thiết lập vận tải): tài xế mặc định của xe, null = chưa có. */
  defaultDriverId: number | null;
}
/** Xe đã "Gán" cho tài xế (shuttle_driver_vehicle): lần sau chọn tài xế đó, form tự điền xe này. Không hết hạn. */
export interface DriverVehiclePref {
  driverId: number;
  vehicleId: number;
}
export interface StationOption {
  id: number;
  name: string;
}
/** Danh sách chọn của màn: tài xế trung chuyển (crew_role = shuttle_driver, đang làm), xe scope shuttle, trạm đang dùng. */
export interface TransshipOptions {
  drivers: DriverOption[];
  vehicles: ShuttleVehicleOption[];
  stations: StationOption[];
  driverVehicles: DriverVehiclePref[];
}

/* ---------- Dữ liệu form gửi lên ---------- */

/** Một dòng đích của thao tác theo chặng: vé HOẶC khách chờ. */
export interface LegTarget {
  ticketId: number | null;
  pickupRequestId: number | null;
  leg: Leg;
}

/** Khách Rước liền mới (fn_save_pickup_request). */
export interface PickupInput {
  customerName: string;
  phone: string;
  /** SĐT phụ, ngăn cách bằng dấu phẩy. */
  phoneExtra: string;
  ticketCount: number;
  /** YYYY-MM-DD (TC-9: chọn tự do). */
  pickupDate: string;
  fromStationId: number | null;
  pickupAddress: string;
  /** Điểm dừng (stop_station) của trạm đi khớp đúng chữ ô Trung chuyển đi; null = gõ tay ngoài danh mục (cùng quy tắc form Đặt vé, ERD_DatVe C29). */
  pickupStopId: number | null;
  toStationId: number | null;
  dropoffAddress: string;
  /** Như pickupStopId nhưng cho ô Trung chuyển đến (điểm dừng của trạm đến). */
  dropoffStopId: number | null;
  note: string;
}

/** Dữ liệu một tờ vé trung chuyển (buildTransshipTicketPageHtml của bản cũ): mỗi khách mỗi chặng một tờ. */
export interface TicketSheet {
  leg: Leg;
  ticketNo: string;
  customerName: string;
  phone: string;
  /** SĐT phụ của khách — in đủ trên vé cùng SĐT chính. */
  phoneExtra: string[];
  route: string;
  time: string;
  /** Số lượng khách của vé (ghế đôi tính 2), in thay cho số ghế. */
  guestCount: number;
  /** Địa chỉ đón (chặng đón) hoặc trả (chặng trả). */
  address: string;
}

/** Gán / đổi / bỏ tài xế và xe hàng loạt (fn_update_shuttle). KHÔNG có trạng thái: trạng thái tự cập nhật (TC-21). */
export interface LegUpdateInput {
  /** null = giữ nguyên tài xế hiện có (trừ khi clearDriver). */
  driverId: number | null;
  /** null = giữ nguyên xe hiện có. */
  vehicleId: number | null;
  /** Bỏ tài xế (kéo theo bỏ xe) — chặng đã done thì backend từ chối. */
  clearDriver: boolean;
}

/** Chỉ định xe cho khách Rước liền (fn_assign_pickup = bán vé, ERD B11). */
export interface AssignInput {
  tripId: number;
  seatCodes: string[];
  unitPrice: number;
  isDoubleSeat: boolean;
  zeroPriceReason: string;
  paymentMethod: 'Tiền mặt' | 'Chuyển khoản';
  /** Vé khách đang có lúc mở màn chỉ định (TC-14) — khác lúc lưu thì backend từ chối. null = chưa có vé. */
  expectTicketId: number | null;
}

/** Kết quả chỉ định xe: vé đầu + MỖI GHẾ MỘT VÉ cùng nhóm (C20). `tickets` rỗng = backend cũ / một vé. */
export interface AssignedTickets {
  ticketId: number;
  ticketNo: string;
  tickets: Array<{ ticketId: number; ticketNo: string; seatCodes: string[] }>;
}

/** Bộ lọc phía giao diện (không gửi lên máy chủ trừ ngày). */
export interface TransshipFilters {
  search: string;
  fromPlace: string;
  toPlace: string;
  /** Khung giờ nhập khách / vé: "HH:mm" (24 giờ) hoặc '' = không giới hạn đầu đó. */
  timeFrom: string;
  timeTo: string;
  assigned: '' | 'pending' | 'assigned';
}
