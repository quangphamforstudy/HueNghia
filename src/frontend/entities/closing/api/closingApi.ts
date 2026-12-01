import { asRow, asRows, optNum, optRows, optStr, optTime, reqBool, reqEnum, reqNum, reqStr, reqStrList, request } from '@/shared/api';
import type { Row } from '@/shared/api';
import type {
  Advance,
  AdvanceReturnInput,
  DenomCategory,
  DepartInput,
  DepartPreview,
  ExpenseInput,
  PendingStaff,
  Reminders,
  ShiftClosing,
  ShiftHistoryRange,
  ShiftConfirmInput,
  ShiftReminder,
  ShiftReport,
  StaffShiftClosing,
  StaffShiftFilters,
  Totals,
  TripManifest,
  TripPart,
  TripReminder,
  TripSummary,
} from '../model/types';

/**
 * API module Kết phơi + Kết ca (Plan/ERD_KetPhoi, Plan/ERD_KetCa, giai đoạn 3). HỢP ĐỒNG ĐỀ XUẤT cho backend — tên trường JSON theo cột ERD
 * (snake_case). Mọi thao tác ghi đi qua các hàm DB theo chức năng (SECURITY DEFINER): backend lấy người thao tác + trạm từ phiên, TỰ KIỂM
 * khóa quyền và trạng thái phơi, khóa dòng trip FOR UPDATE, ghi một giao dịch + activity_logs. Frontend KHÔNG gửi số tiền đã tính, người
 * thao tác, trạm; chỉ gửi những gì người dùng nhập. Lỗi: 422 VALIDATION_ERROR, 409 (TRIP_FROZEN | REOPEN_OPEN | NOT_DEPARTED |
 * ALREADY_DEPARTED | ADVANCE_RETURNED | NOTHING_TO_CLOSE), 403 FORBIDDEN.
 *
 * KẾT PHƠI (= Đóng băng, ERD_KetPhoi P1–P9)
 *   GET  /closing/trips/:id/depart-preview     → { trip_id, trip_label, plate, driver_name, helper_name, depart_date, depart_time,
 *                                                  block_reason, summary } — xem trước phơi TRƯỚC khi Khởi hành. block_reason rỗng = khởi hành
 *                                                  được; có chữ = chưa chỉ định xe / tài xế, phơi đã hủy, đã khởi hành.
 *   GET  /closing/trips/:id/manifest           → trip_manifest + { status DEPARTED|REOPEN|REOPEN_CLOSED, departed_by_name, departed_at,
 *                                                  frozen_at, frozen_by_name, frozen_note, summary, parts[], reopens[], advance }; 404 nếu chưa
 *                                                  khởi hành. summary = A(now) tính SỐNG từ ticket + ticket_payment trước Đóng băng ("tạm
 *                                                  tính"), = trip_closing + 3 bảng con sau Đóng băng. parts[] = trip_part (BASE, REOPEN…) với
 *                                                  các cột số là phần CHÊNH; frontend lấy summary − SUM(parts) làm "phát sinh chưa chụp".
 *                                                  summary = { totals{ticket_count, passenger_count, total_amount, paid_amount, unpaid_amount,
 *                                                  agent_ticket_count, agent_amount, cash_amount, transfer_amount, station_ticket_count,
 *                                                  roadside_passenger_count}, stations[{station_id, station_name, ticket_count,
 *                                                  passenger_count, amount}], denominations[{station_id, station_name, category FARE|ROADSIDE|
 *                                                  FREE|AGENT, unit_price, seat_count, amount}], roadside[{customer_name, phone, first_stop,
 *                                                  last_stop, pickup_location, seat_count, seat_codes[], amount, is_agent_ticket}] }.
 *                                                  advance = { can_edit_given, can_edit_return (quyền của người đang đăng nhập), given_amount, given_revision, given_by_name, returned: null | { returned_amount,
 *                                                  shortfall_reason, note, received_by_name, received_at, revision } }.
 *   POST /closing/trips/:id/depart             fn_depart_trip   { advance_amount } — assign_depart_reopen; ghi trip_manifest + trip_part BASE
 *                                                  + trip_advance_given_log; từ đây khóa ghi vé / tiền ngoài Re-open.
 *   POST /closing/trips/:id/reopen             fn_open_reopen   { reason } — assign_depart_reopen HOẶC edit_after_departure; mỗi lần một Re-open.
 *   POST /closing/trips/:id/reopen/close       fn_close_reopen  {} — ghi trip_part REOPEN (phần chênh).
 *   POST /closing/trips/:id/freeze             fn_freeze_trip   { note } — khóa freeze_trip (admin gốc luôn có); ghi trip_closing + 3 bảng con,
 *                                                  đặt frozen_at; KHÓA HẲN mọi ghi vé / tiền. Từ chối khi còn Re-open OPEN hoặc đã đóng băng.
 *   POST /closing/trips/:id/advance-return     { returned_amount, shortfall_reason, note } — nhận lại tiền ứng LẦN ĐẦU (assign_depart_reopen),
 *                                                  mọi lúc sau khởi hành kể cả đã đóng băng; returned_amount trong 0..advance_amount, trả thiếu
 *                                                  thì shortfall_reason bắt buộc.
 *   PATCH /closing/trips/:id/advance-return    cùng body — sửa nhận lại: người nhận hoặc admin gốc khi chưa đóng băng, sau đó chỉ admin gốc.
 *   PATCH /closing/trips/:id/advance-given     { advance_amount } — sửa tiền ứng ĐÃ ĐƯA: người Khởi hành hoặc admin gốc, khi chưa đóng băng
 *                                                  VÀ chưa có dòng nhận lại; đã có dòng nhận lại thì KHÓA VĨNH VIỄN kể cả admin gốc (O3).
 *
 * KẾT CA (ERD_KetCa S1–S14) — của MỘT nhân viên, không gắn phơi
 *   GET  /closing/shift/report?user_id=        → báo cáo SỐNG của người đang đăng nhập (bỏ user_id) hoặc, với admin gốc, của nhân viên được
 *                                                  kết thay: { user_id, user_name, station_name, period_from, sold_ticket_count,
 *                                                  booked_ticket_count, deposit_prepaid_amount, cash_amount, transfer_amount,
 *                                                  stations[{station_id, station_name, sold_ticket_count, cash_amount, transfer_amount}],
 *                                                  advances[{trip_id, trip_label, kind given|returned, amount (phần CHÊNH, có thể ÂM), revision}], show_advance,
 *                                                  visible{money, sold, booked, advance, expense} (S1: mục HIỆN theo khóa; dòng chưa đếm luôn hiện), can_close }.
 *                                                  Số tiền ĐÃ chốt theo S3 (cọc tiền mặt mình thu, hoàn sau bán…), tiền triệt tiêu nhau vẫn là dòng.
 *   POST /closing/shift                        fn_confirm_shift_closing { actual_cash, actual_transfer (đồng, bội số 1000, được ÂM),
 *                                                  expenses[{reason, amount, approver}], note, on_behalf_of_user_id | null } → shift_closing.
 *                                                  Backend tính LẠI mọi số từ bảng nguồn, ghi dòng con + header trong một giao dịch (S10);
 *                                                  kết ca rỗng → 422 NOTHING_TO_CLOSE; kết thay chỉ admin gốc, chỉ cho tài khoản khóa / nghỉ việc,
 *                                                  note bắt buộc (S13).
 *   GET  /closing/shift/history                → shift_closing của người đang đăng nhập (mới nhất trước, tối đa 50): cột header + user_name,
 *                                                  closed_on_behalf_by_name, station_name.
 *   GET  /closing/shift/pending-staff          → (admin gốc) nhân viên còn mục chưa kết mà tài khoản bị khóa / đã nghỉ việc:
 *                                                  [{ user_id, name, code, reason locked|resigned }].
 *
 * NHẮC VIỆC TRÊN CHUÔNG Ở HEADER (chỉ đọc, không đổi dữ liệu)
 *   GET  /closing/reminders/trips              → (freeze_trip hoặc admin gốc) ERD_KetPhoi P9: { remind_hours, items[{ trip_id, trip_label, depart_date,
 *                                                  depart_time, plate, departed_at, hours_since_departed, has_open_reopen, advance_pending }] } —
 *                                                  phơi đã khởi hành quá remind_hours (trip_freeze_remind_hours, 72) chưa đóng băng, tính từ
 *                                                  trip_manifest.created_at, kể cả phơi đang Re-open; cũ nhất trước.
 *   GET  /closing/reminders/shifts             → (CHỈ admin gốc) ERD_KetCa S14b: { remind_hours, items[{ user_id, name, code, station_name,
 *                                                  pending_since, hours_pending, reason active|locked|resigned }] } — nhân viên CÓ KHÓA kết ca còn
 *                                                  dòng chưa đếm quá remind_hours giờ; cũ nhất trước. Ngưỡng 72 giờ (chủ chốt 30/10/2026, cùng mức với phơi); frontend không hard-code.
 */

const PART_TYPES = ['BASE', 'REOPEN', 'FINAL_ADJ'] as const;
const STATUSES = ['DEPARTED', 'REOPEN', 'REOPEN_CLOSED'] as const;
const CATEGORIES: readonly DenomCategory[] = ['FARE', 'ROADSIDE', 'FREE', 'AGENT'];
const num = (r: Row, key: string) => optNum(r, key) ?? 0;

const toTotals = (r: Row): Totals => ({
  ticketCount: num(r, 'ticket_count'),
  passengerCount: num(r, 'passenger_count'),
  totalAmount: num(r, 'total_amount'),
  paidAmount: num(r, 'paid_amount'),
  unpaidAmount: num(r, 'unpaid_amount'),
  agentTicketCount: num(r, 'agent_ticket_count'),
  agentAmount: num(r, 'agent_amount'),
  cashAmount: num(r, 'cash_amount'),
  transferAmount: num(r, 'transfer_amount'),
  stationTicketCount: num(r, 'station_ticket_count'),
  roadsidePassengerCount: num(r, 'roadside_passenger_count'),
});

const toSummary = (r: Row): TripSummary => ({
  totals: toTotals(asRow(r.totals)),
  stations: optRows(r, 'stations').map((x) => ({
    stationId: reqNum(x, 'station_id'),
    stationName: optStr(x, 'station_name'),
    ticketCount: num(x, 'ticket_count'),
    passengerCount: num(x, 'passenger_count'),
    amount: num(x, 'amount'),
  })),
  denominations: optRows(r, 'denominations').map((x) => ({
    stationId: reqNum(x, 'station_id'),
    stationName: optStr(x, 'station_name'),
    category: reqEnum(x, 'category', CATEGORIES),
    unitPrice: optNum(x, 'unit_price'),
    seatCount: num(x, 'seat_count'),
    amount: num(x, 'amount'),
  })),
  roadside: optRows(r, 'roadside').map((x) => ({
    customerName: optStr(x, 'customer_name'),
    phone: optStr(x, 'phone'),
    firstStop: optStr(x, 'first_stop'),
    lastStop: optStr(x, 'last_stop'),
    pickupLocation: optStr(x, 'pickup_location'),
    seatCount: num(x, 'seat_count'),
    seatCodes: x.seat_codes == null ? [] : reqStrList(x, 'seat_codes'),
    amount: num(x, 'amount'),
    isAgentTicket: reqBool(x, 'is_agent_ticket'),
  })),
});

const toPart = (r: Row): TripPart => ({
  id: reqNum(r, 'trip_part_id'),
  type: reqEnum(r, 'part_type', PART_TYPES),
  reopenSeq: optNum(r, 'reopen_seq'),
  capturedByName: optStr(r, 'captured_by_name'),
  capturedAt: optTime(r, 'captured_at'),
  totals: toTotals(r),
  settledTicketCount: num(r, 'settled_ticket_count'),
  settledAmount: num(r, 'settled_amount'),
});

const toAdvance = (r: Row): Advance => ({
  canEditGiven: r.can_edit_given == null ? undefined : reqBool(r, 'can_edit_given'),
  canEditReturn: r.can_edit_return == null ? undefined : reqBool(r, 'can_edit_return'),
  givenAmount: num(r, 'given_amount'),
  givenRevision: optNum(r, 'given_revision') ?? 1,
  givenByName: optStr(r, 'given_by_name'),
  returned:
    r.returned == null
      ? null
      : (() => {
          const x = asRow(r.returned);
          return {
            returnedAmount: num(x, 'returned_amount'),
            shortfallReason: optStr(x, 'shortfall_reason'),
            note: optStr(x, 'note'),
            receivedByName: optStr(x, 'received_by_name'),
            receivedAt: optTime(x, 'received_at'),
            revision: optNum(x, 'revision') ?? 1,
          };
        })(),
});

const toManifest = (r: Row): TripManifest => ({
  tripId: reqNum(r, 'trip_id'),
  tripLabel: optStr(r, 'trip_label'),
  plate: optStr(r, 'plate'),
  driverName: optStr(r, 'driver_name'),
  helperName: optStr(r, 'helper_name'),
  departDate: reqStr(r, 'depart_date').slice(0, 10),
  departTime: reqStr(r, 'depart_time').slice(0, 5),
  status: reqEnum(r, 'status', STATUSES),
  departedByName: optStr(r, 'departed_by_name'),
  departedAt: optTime(r, 'departed_at'),
  frozenAt: optTime(r, 'frozen_at'),
  frozenByName: optStr(r, 'frozen_by_name'),
  frozenNote: optStr(r, 'frozen_note'),
  summary: toSummary(asRow(r.summary)),
  parts: optRows(r, 'parts').map(toPart),
  reopens: optRows(r, 'reopens').map((x) => ({
    id: reqNum(x, 'reopen_event_id'),
    seq: reqNum(x, 'seq'),
    status: reqEnum(x, 'status', ['OPEN', 'CLOSED'] as const),
    reason: optStr(x, 'reason'),
    openedByName: optStr(x, 'opened_by_name'),
    openedAt: optTime(x, 'opened_at'),
    closedAt: optTime(x, 'closed_at'),
  })),
  advance: toAdvance(asRow(r.advance)),
});

const toPreview = (r: Row): DepartPreview => ({
  tripId: reqNum(r, 'trip_id'),
  tripLabel: optStr(r, 'trip_label'),
  plate: optStr(r, 'plate'),
  driverName: optStr(r, 'driver_name'),
  helperName: optStr(r, 'helper_name'),
  departDate: reqStr(r, 'depart_date').slice(0, 10),
  departTime: reqStr(r, 'depart_time').slice(0, 5),
  blockReason: optStr(r, 'block_reason'),
  summary: toSummary(asRow(r.summary)),
});

const toReport = (r: Row): ShiftReport => ({
  userId: reqStr(r, 'user_id'),
  userName: optStr(r, 'user_name'),
  stationName: optStr(r, 'station_name'),
  periodFrom: optTime(r, 'period_from'),
  soldTicketCount: num(r, 'sold_ticket_count'),
  bookedTicketCount: num(r, 'booked_ticket_count'),
  depositPrepaidAmount: num(r, 'deposit_prepaid_amount'),
  cashAmount: num(r, 'cash_amount'),
  transferAmount: num(r, 'transfer_amount'),
  stations: optRows(r, 'stations').map((x) => ({
    stationId: reqNum(x, 'station_id'),
    stationName: optStr(x, 'station_name'),
    soldTicketCount: num(x, 'sold_ticket_count'),
    cashAmount: num(x, 'cash_amount'),
    transferAmount: num(x, 'transfer_amount'),
  })),
  advances: optRows(r, 'advances').map((x) => ({
    tripId: reqNum(x, 'trip_id'),
    tripLabel: optStr(x, 'trip_label'),
    kind: reqEnum(x, 'kind', ['given', 'returned'] as const),
    amount: num(x, 'amount'),
    revision: optNum(x, 'revision') ?? 1,
  })),
  showAdvance: reqBool(r, 'show_advance'),
  visible:
    r.visible == null
      ? undefined
      : (() => {
          const v = asRow(r.visible);
          return {
            money: reqBool(v, 'money'),
            sold: reqBool(v, 'sold'),
            booked: reqBool(v, 'booked'),
            advance: reqBool(v, 'advance'),
            expense: reqBool(v, 'expense'),
          };
        })(),
  canClose: r.can_close == null ? undefined : reqBool(r, 'can_close'),
});

const toClosing = (r: Row): ShiftClosing => ({
  id: reqNum(r, 'shift_closing_id'),
  userName: optStr(r, 'user_name'),
  closedOnBehalfByName: optStr(r, 'closed_on_behalf_by_name'),
  stationName: optStr(r, 'station_name'),
  periodFrom: optTime(r, 'period_from'),
  closedAt: optTime(r, 'closed_at'),
  isLegacy: reqBool(r, 'is_legacy'),
  soldTicketCount: num(r, 'sold_ticket_count'),
  bookedTicketCount: num(r, 'booked_ticket_count'),
  cashAmount: num(r, 'cash_amount'),
  transferAmount: num(r, 'transfer_amount'),
  expenseAmount: num(r, 'expense_amount'),
  advanceGivenAmount: num(r, 'advance_given_amount'),
  advanceReturnedAmount: num(r, 'advance_returned_amount'),
  payableAmount: num(r, 'payable_amount'),
  actualCash: num(r, 'actual_cash'),
  actualTransfer: num(r, 'actual_transfer'),
  diffAmount: num(r, 'diff_amount'),
  note: optStr(r, 'note'),
});

const toStaffClosing = (r: Row): StaffShiftClosing => ({
  ...toClosing(r),
  userId: reqStr(r, 'user_id'),
  employeeCode: optStr(r, 'employee_code'),
  employeeTypeName: optStr(r, 'employee_type_name'),
  stationId: reqNum(r, 'station_id'),
});

/* ---------- Kết phơi ---------- */

export async function getDepartPreview(tripId: number, signal?: AbortSignal): Promise<DepartPreview> {
  return toPreview(asRow(await request(`/closing/trips/${tripId}/depart-preview`, { signal })));
}

/** null = phơi chưa khởi hành (404 NOT_DEPARTED được backend trả bằng body rỗng cho tiện) — màn gọi chỉ khi trip.status khác 'open'. */
export async function getManifest(tripId: number, signal?: AbortSignal): Promise<TripManifest> {
  return toManifest(asRow(await request(`/closing/trips/${tripId}/manifest`, { signal })));
}

export async function depart(tripId: number, input: DepartInput): Promise<void> {
  await request(`/closing/trips/${tripId}/depart`, { method: 'POST', body: { advance_amount: input.advanceAmount } });
}

export async function openReopenEvent(tripId: number, reason: string): Promise<void> {
  await request(`/closing/trips/${tripId}/reopen`, { method: 'POST', body: { reason: reason.trim() } });
}

export async function closeReopenEvent(tripId: number): Promise<void> {
  await request(`/closing/trips/${tripId}/reopen/close`, { method: 'POST', body: {} });
}

export async function freezeTrip(tripId: number, note: string): Promise<void> {
  await request(`/closing/trips/${tripId}/freeze`, { method: 'POST', body: { note: note.trim() } });
}

const returnBody = (i: AdvanceReturnInput) => ({ returned_amount: i.returnedAmount, shortfall_reason: i.shortfallReason.trim(), note: i.note.trim() });

/** edit = false: nhận lại lần đầu (POST); true: sửa nhận lại (PATCH). */
export async function saveAdvanceReturn(tripId: number, input: AdvanceReturnInput, edit: boolean): Promise<void> {
  await request(`/closing/trips/${tripId}/advance-return`, { method: edit ? 'PATCH' : 'POST', body: returnBody(input) });
}

export async function editAdvanceGiven(tripId: number, advanceAmount: number): Promise<void> {
  await request(`/closing/trips/${tripId}/advance-given`, { method: 'PATCH', body: { advance_amount: advanceAmount } });
}

/* ---------- Kết ca ---------- */

export async function getShiftReport(userId: string | null, signal?: AbortSignal): Promise<ShiftReport> {
  const q = userId ? `?user_id=${encodeURIComponent(userId)}` : '';
  return toReport(asRow(await request(`/closing/shift/report${q}`, { signal })));
}

const expenseBody = (e: ExpenseInput) => ({ reason: e.reason, amount: e.amount, approver: e.approver });

export async function confirmShift(input: ShiftConfirmInput): Promise<ShiftClosing> {
  const body = {
    actual_cash: input.actualCash,
    actual_transfer: input.actualTransfer,
    expenses: input.expenses.map(expenseBody),
    note: input.note.trim(),
    on_behalf_of_user_id: input.onBehalfOfUserId,
  };
  return toClosing(asRow(await request('/closing/shift', { method: 'POST', body })));
}

/**
 * Lịch sử kết ca của mình, mới nhất trước. `range` → `date_from` / `date_to` (YYYY-MM-DD giờ VN, gồm hai đầu, đầu nào bỏ trống thì không giới hạn):
 * có lọc thì tối đa 500 dòng, không lọc thì 50 dòng mới nhất; sai định dạng ngày → 422 INVALID_DATE.
 */
export async function listShiftHistory(range: ShiftHistoryRange = { from: '', to: '' }, signal?: AbortSignal): Promise<ShiftClosing[]> {
  const qs = new URLSearchParams();
  if (range.from) qs.set('date_from', range.from);
  if (range.to) qs.set('date_to', range.to);
  const q = qs.toString();
  return asRows(await request(`/closing/shift/history${q ? `?${q}` : ''}`, { signal })).map(toClosing);
}

/**
 * GET /admin/hr-stats/shift-closings (view_staff_stats): kết ca của MỌI nhân viên, mới nhất trước, tối đa 500 dòng, chỉ ở trạm người xem được.
 * Lọc `date_from` / `date_to` (YYYY-MM-DD giờ VN, gồm hai đầu), `station_id`, `type_code` (employee_types.code); bỏ trống thì không lọc.
 */
export async function listStaffShiftClosings(f: StaffShiftFilters, signal?: AbortSignal): Promise<StaffShiftClosing[]> {
  const qs = new URLSearchParams();
  if (f.from) qs.set('date_from', f.from);
  if (f.to) qs.set('date_to', f.to);
  if (f.stationId) qs.set('station_id', f.stationId);
  if (f.typeCode) qs.set('type_code', f.typeCode);
  const q = qs.toString();
  return asRows(await request(`/admin/hr-stats/shift-closings${q ? `?${q}` : ''}`, { signal })).map(toStaffClosing);
}

export async function listPendingStaff(signal?: AbortSignal): Promise<PendingStaff[]> {
  return asRows(await request('/closing/shift/pending-staff', { signal })).map((r) => ({
    userId: reqStr(r, 'user_id'),
    name: optStr(r, 'name'),
    code: optStr(r, 'code'),
    reason: reqEnum(r, 'reason', ['locked', 'resigned'] as const),
  }));
}

/* ---------- Nhắc việc ---------- */

export async function listTripReminders(signal?: AbortSignal): Promise<Reminders<TripReminder>> {
  const r = asRow(await request('/closing/reminders/trips', { signal }));
  return {
    remindHours: num(r, 'remind_hours'),
    items: optRows(r, 'items').map((x) => ({
      tripId: reqNum(x, 'trip_id'),
      tripLabel: optStr(x, 'trip_label'),
      departDate: reqStr(x, 'depart_date').slice(0, 10),
      departTime: reqStr(x, 'depart_time').slice(0, 5),
      plate: optStr(x, 'plate'),
      departedAt: optTime(x, 'departed_at'),
      hoursSinceDeparted: num(x, 'hours_since_departed'),
      hasOpenReopen: reqBool(x, 'has_open_reopen'),
      advancePending: reqBool(x, 'advance_pending'),
    })),
  };
}

export async function listShiftReminders(signal?: AbortSignal): Promise<Reminders<ShiftReminder>> {
  const r = asRow(await request('/closing/reminders/shifts', { signal }));
  return {
    remindHours: num(r, 'remind_hours'),
    items: optRows(r, 'items').map((x) => ({
      userId: reqStr(x, 'user_id'),
      name: optStr(x, 'name'),
      code: optStr(x, 'code'),
      stationName: optStr(x, 'station_name'),
      pendingSince: optTime(x, 'pending_since'),
      hoursPending: num(x, 'hours_pending'),
      reason: reqEnum(x, 'reason', ['active', 'locked', 'resigned'] as const),
    })),
  };
}
