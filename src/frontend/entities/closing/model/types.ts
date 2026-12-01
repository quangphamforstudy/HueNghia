/**
 * Kết phơi + Kết ca của Phòng vé — model frontend ánh xạ Plan/ERD_KetPhoi (kết phơi = Đóng băng) và Plan/ERD_KetCa (kết ca của MỘT nhân viên).
 * Mọi con số do backend tính từ ticket / ticket_payment (client không gửi số, không tự cộng lại); frontend chỉ hiển thị, kiểm tra ô nhập
 * và ghép phần chênh để hiện "tạm tính". Tên người, trạm do backend join sẵn.
 */

/* ============================== KẾT PHƠI (ERD_KetPhoi) ============================== */

/** trip_manifest.status — KHÔNG có MANIFEST_CLOSED: "đã kết phơi" = frozenAt có giá trị (P1). */
export type ManifestStatus = 'DEPARTED' | 'REOPEN' | 'REOPEN_CLOSED';

/** trip_part.part_type. FINAL_ADJ chỉ có ở dữ liệu migrate (P2). */
export type PartType = 'BASE' | 'REOPEN' | 'FINAL_ADJ';

/** trip_closing_denomination.category — mỗi vé vào đúng một nhóm: AGENT → ROADSIDE → FREE → FARE (P3). */
export type DenomCategory = 'FARE' | 'ROADSIDE' | 'FREE' | 'AGENT';

/**
 * Các cột số của trip_part / trip_closing (P3). Ở trip_part REOPEN / FINAL_ADJ đây là phần CHÊNH nên cột nào cũng có thể ÂM.
 * Vé đại lý KHÔNG nằm trong total / paid / unpaid (chỉ ở agent*), nhưng vẫn nằm trong ticketCount / passengerCount.
 */
export interface Totals {
  ticketCount: number;
  passengerCount: number;
  totalAmount: number;
  paidAmount: number;
  /** Chỉ hiển thị — giá trị vé còn hold. */
  unpaidAmount: number;
  agentTicketCount: number;
  agentAmount: number;
  /** Thu ròng theo ticket_payment (gồm cọc vé hold) nên có thể khác paidAmount và có thể ÂM. */
  cashAmount: number;
  transferAmount: number;
  stationTicketCount: number;
  roadsidePassengerCount: number;
}

/** trip_closing_station / trip_part_station. */
export interface StationTotal {
  stationId: number;
  stationName: string;
  ticketCount: number;
  passengerCount: number;
  amount: number;
}

/** trip_closing_denomination (trạm × nhóm × mệnh giá). unitPrice null với ROADSIDE / FREE / AGENT. */
export interface Denomination {
  stationId: number;
  stationName: string;
  category: DenomCategory;
  unitPrice: number | null;
  seatCount: number;
  amount: number;
}

/** trip_closing_roadside_guest. Vé đại lý (isAgentTicket) vẫn liệt kê nhưng tiền không cộng vào tổng. */
export interface RoadsideGuest {
  customerName: string;
  phone: string;
  firstStop: string;
  lastStop: string;
  pickupLocation: string;
  seatCount: number;
  seatCodes: string[];
  amount: number;
  isAgentTicket: boolean;
}

/** Số liệu cả phơi: trước Đóng băng = A(now) "tạm tính" tính sống; sau Đóng băng = trip_closing + 3 bảng con (tổng thực tế, P7). */
export interface TripSummary {
  totals: Totals;
  stations: StationTotal[];
  denominations: Denomination[];
  roadside: RoadsideGuest[];
}

/** trip_part — lịch sử thay đổi: phần gốc chụp lúc Khởi hành + mỗi lần Đóng Re-open một phần chênh. */
export interface TripPart {
  id: number;
  type: PartType;
  /** Số thứ tự lần Re-open (REOPEN); null với BASE / FINAL_ADJ. */
  reopenSeq: number | null;
  capturedByName: string;
  capturedAt: number | null;
  totals: Totals;
  /** Chỉ REOPEN: vé giữ chỗ từ trước được thu nốt trong lần đó (chỉ hiển thị). */
  settledTicketCount: number;
  settledAmount: number;
}

/** trip_reopen_event. */
export interface ReopenEvent {
  id: number;
  seq: number;
  status: 'OPEN' | 'CLOSED';
  reason: string;
  openedByName: string;
  openedAt: number | null;
  closedAt: number | null;
}

/** trip_advance_return — bản HIỆN HÀNH (P4); log các lần sửa do backend giữ. */
export interface AdvanceReturn {
  returnedAmount: number;
  shortfallReason: string;
  note: string;
  receivedByName: string;
  receivedAt: number | null;
  revision: number;
}

/** Tiền ứng cho tài xế: đã đưa (trip_manifest.advance_amount) + nhận lại (trip_advance_return, tối đa một dòng). */
export interface Advance {
  /** Quyền của người đang đăng nhập do backend tính (P4, O2, O3); mock / backend cũ không trả → frontend tự suy theo khóa. */
  canEditGiven?: boolean;
  canEditReturn?: boolean;
  givenAmount: number;
  givenRevision: number;
  givenByName: string;
  returned: AdvanceReturn | null;
}

/** Phơi đã khởi hành: trip_manifest + các phần + số liệu cả phơi. */
export interface TripManifest {
  tripId: number;
  tripLabel: string;
  plate: string;
  driverName: string;
  helperName: string;
  departDate: string;
  departTime: string;
  status: ManifestStatus;
  departedByName: string;
  departedAt: number | null;
  /** Có giá trị = ĐÃ KẾT PHƠI (đóng băng, khóa hẳn). */
  frozenAt: number | null;
  frozenByName: string;
  /** trip_closing.note. */
  frozenNote: string;
  summary: TripSummary;
  parts: TripPart[];
  reopens: ReopenEvent[];
  advance: Advance;
}

/** Xem trước phơi ngay trước khi bấm "Xác nhận khởi hành" (số liệu tính sống, chưa có trip_manifest). */
export interface DepartPreview {
  tripId: number;
  tripLabel: string;
  plate: string;
  driverName: string;
  helperName: string;
  departDate: string;
  departTime: string;
  /** Rỗng = khởi hành được; có chữ = lý do chặn (chưa chỉ định xe / tài xế, phơi đã hủy / đã khởi hành…). */
  blockReason: string;
  summary: TripSummary;
}

export interface DepartInput {
  advanceAmount: number;
}

export interface AdvanceReturnInput {
  returnedAmount: number;
  shortfallReason: string;
  note: string;
}

/* ============================== KẾT CA (ERD_KetCa) ============================== */

/** shift_closing_station — tiền vé bán được theo trạm ghi nhận (S3); có thể ÂM. */
export interface ShiftStationRow {
  stationId: number;
  stationName: string;
  soldTicketCount: number;
  cashAmount: number;
  transferAmount: number;
}

/** shift_closing_advance — kind given trừ khỏi số phải nộp, returned cộng vào (S7). */
export interface ShiftAdvanceRow {
  tripId: number;
  tripLabel: string;
  kind: 'given' | 'returned';
  /** Phần CHÊNH so với các dòng cùng loại đã đếm của phơi (CHECK khác 0) — có thể ÂM khi sửa số tiền ứng về thấp hơn (S7). */
  amount: number;
  /** trip_manifest.advance_revision (given) / trip_advance_return.revision (returned) lúc đếm; > 1 = dòng chênh do SỬA sau khi ca trước đã chốt (S7a). */
  revision: number;
}

/**
 * Báo cáo kết ca tính sống cho MỘT nhân viên (S1–S5, S7): mọi dòng chưa đếm của người đó. Màn Kết ca đọc cái này, người dùng nhập
 * actual_cash / actual_transfer / chi rồi gửi lại; backend tính lại và ghi (S10).
 */
export interface ShiftReport {
  userId: string;
  userName: string;
  stationName: string;
  /** Mốc dưới của kỳ — chỉ để hiển thị (S2). null = chưa kết ca lần nào. */
  periodFrom: number | null;
  soldTicketCount: number;
  bookedTicketCount: number;
  /** Cọc ròng của các vé mình bán đã đếm — chỉ hiển thị, KHÔNG vào đối soát (S4). */
  depositPrepaidAmount: number;
  cashAmount: number;
  transferAmount: number;
  stations: ShiftStationRow[];
  advances: ShiftAdvanceRow[];
  /** Hiện mục tiền ứng (S1 / S7: người có assign_depart_reopen hoặc còn dòng ứng chưa đếm). */
  showAdvance: boolean;
  /** S1: mục nào HIỆN theo khóa quyền (backend tính; dòng chưa đếm luôn hiện). Backend cũ / mock không trả → coi như hiện hết. */
  visible?: ShiftVisible;
  /** S1: nút Kết ca hiện cho người có ít nhất một khóa (sell / book / assign_depart_reopen) hoặc còn dòng chưa đếm. */
  canClose?: boolean;
}

/** ERD_KetCa S1 — mục của màn Kết ca. */
export interface ShiftVisible {
  money: boolean;
  sold: boolean;
  booked: boolean;
  advance: boolean;
  expense: boolean;
}

/** Khoảng ngày lọc Lịch sử kết ca (YYYY-MM-DD giờ VN, gồm hai đầu); '' = không giới hạn đầu đó. */
export interface ShiftHistoryRange {
  from: string;
  to: string;
}

/** shift_closing (+ tên người) — một lần kết ca đã ghi. */
export interface ShiftClosing {
  id: number;
  userName: string;
  closedOnBehalfByName: string;
  stationName: string;
  periodFrom: number | null;
  closedAt: number | null;
  isLegacy: boolean;
  soldTicketCount: number;
  bookedTicketCount: number;
  cashAmount: number;
  transferAmount: number;
  expenseAmount: number;
  advanceGivenAmount: number;
  advanceReturnedAmount: number;
  payableAmount: number;
  actualCash: number;
  actualTransfer: number;
  diffAmount: number;
  note: string;
}

/** Bộ lọc Lịch sử kết ca của mọi nhân viên (Thống kê nhân sự); '' = không lọc. */
export interface StaffShiftFilters extends ShiftHistoryRange {
  /** station_id. */
  stationId: string;
  /** employee_types.code. */
  typeCode: string;
}

/** Một lần kết ca kèm người kết (nhân viên bất kỳ). */
export interface StaffShiftClosing extends ShiftClosing {
  userId: string;
  employeeCode: string;
  employeeTypeName: string;
  stationId: number;
}

/** Nhân viên còn mục chưa kết mà admin gốc được kết thay (S13): tài khoản bị khóa hoặc đã nghỉ việc. */
export interface PendingStaff {
  userId: string;
  name: string;
  code: string;
  reason: 'locked' | 'resigned';
}

/** shift_closing_expense — dòng Chi nhân viên tự gõ (S6). */
export interface ExpenseInput {
  reason: string;
  /** Đồng. */
  amount: number;
  approver: string;
}

/** Client chỉ gửi những gì người dùng nhập (S10). */
export interface ShiftConfirmInput {
  actualCash: number;
  actualTransfer: number;
  expenses: ExpenseInput[];
  note: string;
  /** Admin gốc kết thay (S13); bỏ trống = tự kết. */
  onBehalfOfUserId: string | null;
}

/* ============================== NHẮC VIỆC TRÊN CHUÔNG (ERD_KetPhoi P9, ERD_KetCa S14b) ============================== */

/** Phơi đã khởi hành quá N giờ mà chưa đóng băng — CHỈ nhắc, không tự đóng (P9). */
export interface TripReminder {
  tripId: number;
  tripLabel: string;
  departDate: string;
  departTime: string;
  plate: string;
  departedAt: number | null;
  hoursSinceDeparted: number;
  /** Phơi đang có Re-open OPEN vẫn nằm trong báo cáo (P9). */
  hasOpenReopen: boolean;
  /** Có tiền ứng mà chưa có dòng nhận lại (O1). */
  advancePending: boolean;
}

/** Nhân viên có mục chưa kết quá N giờ (S14b). reason: active = đang làm (tự kết được); locked / resigned = admin gốc kết thay (S13). */
export interface ShiftReminder {
  userId: string;
  name: string;
  code: string;
  stationName: string;
  /** Mốc dòng chưa đếm CŨ NHẤT của người đó. */
  pendingSince: number | null;
  hoursPending: number;
  reason: 'active' | 'locked' | 'resigned';
}

export interface Reminders<T> {
  /** Ngưỡng N giờ do backend cấu hình (72 giờ cho cả nhắc phơi — trip_freeze_remind_hours — lẫn nhắc kết ca, chủ chốt 30/10/2026). */
  remindHours: number;
  items: T[];
}
