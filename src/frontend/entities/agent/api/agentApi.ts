import { asRow, asRows, optNum, optStr, optTime, reqBool, reqEnum, reqNum, reqStr, request } from '@/shared/api';
import type { Row } from '@/shared/api';
import { cleanRate } from '../model/validation';
import { DEBT_STATUSES, PAY_METHODS, PERIOD_STATUSES } from '../model/types';
import type {
  Agent,
  AgentDebt,
  AgentFilters,
  AgentInput,
  AgentPeriod,
  AgentTripStat,
  DebtDetail,
  ManualDebtInput,
  PaymentInput,
  PeriodInput,
  PeriodSummary,
  PeriodTripStat,
} from '../model/types';

/**
 * API module Đại lý (Plan/ERD_DaiLy, đã chốt 31/10/2026). HỢP ĐỒNG ĐỀ XUẤT cho backend — tên trường JSON theo cột ERD (snake_case).
 * Mọi thao tác ghi đi qua hàm DB theo chức năng (A8): backend lấy người thao tác từ phiên, TỰ KIỂM khóa quyền (A11) rồi ghi một giao
 * dịch + activity_logs (entity_type = agent | agent_period | agent_debt). Frontend không gửi người thao tác và không tự tính tiền.
 * Tiền là số nguyên đồng. Ngày YYYY-MM-DD (múi giờ Asia/Ho_Chi_Minh). Lỗi: 422 VALIDATION_ERROR, 403 FORBIDDEN, 404 NOT_FOUND.
 *
 * THIẾT LẬP (khóa manage_agents; ĐỌC danh sách đại lý còn mở cho nhân viên vé để chọn ở ô Đại lý — phần ticketstaff không thuộc module này)
 *   GET   /admin/agents                        → [{ agent_id, code, name, phone, note, commission_rate, is_active, deactivated_at }]
 *                                                code do sequence cấp (DL001..), không bao giờ cấp lại (F3). Gồm cả đại lý đã ngừng.
 *   POST  /admin/agents                        { name, phone, note, commission_rate }       → 409 NAME_TAKEN nếu trùng tên trong đại lý ĐANG HOẠT ĐỘNG (A2)
 *   PATCH /admin/agents/:id                    { name, phone, note, commission_rate }       — đổi tỷ lệ ghi cả tỷ lệ cũ và mới vào nhật ký (A4); KHÔNG đổi vé cũ (A3)
 *   POST  /admin/agents/:id/deactivate         — "Ngừng hoạt động" (A1, thay xoá cứng): is_active = FALSE + deactivated_at/by. Không chặn, không cảnh báo (C4).
 *   POST  /admin/agents/:id/activate           — "Kích hoạt lại": 409 NAME_TAKEN nếu tên đang trùng đại lý hoạt động khác (A1, A2).
 *
 * THỐNG KÊ (khóa view_agent_stats hoặc close_agent_period) — view sống, CHỈ vé đã bán (A5, C10)
 *   GET   /admin/agent-stats?agent_id&from&to  → [{ agent_id, agent_name, trip_id, trip_date, departure_time, route_name, plate, seat_count,
 *                                                  revenue_amount, commission_amount }] = v_agent_trip_stats. Ngày lọc = COALESCE(trip_manifest.trip_date,
 *                                                  trip.trip_date) (ngày thực tế phơi chạy). Loại phơi mẫu và phơi hủy. Tên = tên hiện tại của đại lý, không có thì
 *                                                  agent_name chụp trên vé. Frontend tự gộp theo đại lý để ra tab "Tổng hợp" (chỉ cộng dòng đã trả về).
 *
 * KỲ CHỐT (khóa close_agent_period để chốt; MỞ LẠI chỉ admin gốc)
 *   GET   /admin/agent-periods                 → [{ period_id, name, date_from, date_to, status, closed_at, closed_by_name, note, has_payment }]
 *   POST  /admin/agent-periods/close           { name, date_from, date_to, note } → fn_close_agent_period (một giao dịch: tạo kỳ + ghi bản chụp + closed)
 *                                                422 nếu date_to >= hôm nay giờ VN (C13); 409 PERIOD_OVERLAP nếu chồng ngày kỳ đã chốt (A6);
 *                                                409 TRIPS_NOT_FROZEN nếu còn phơi (không mẫu, không hủy) trong kỳ chưa đóng băng — message liệt kê các phơi đó.
 *   POST  /admin/agent-periods/:id/reopen      — chỉ admin gốc; 409 PERIOD_HAS_PAYMENT nếu công nợ của kỳ đã có dòng nộp chưa hủy (C12). Công nợ sinh từ kỳ
 *                                                tự chuyển cancelled, xóa bản chụp, kỳ về open (A6).
 *   GET   /admin/agent-periods/:id/summary     → [{ summary_id, agent_id, agent_name, trip_count, seat_count, revenue_amount, commission_amount, debt_id }]
 *   GET   /admin/agent-periods/:id/trips       → [{ summary_id, agent_id, agent_name, trip_id, trip_date, departure_time, route_name, plate, seat_count,
 *                                                  revenue_amount, commission_amount }]
 *
 * CÔNG NỢ (khóa manage_agent_debt; ĐIỀU CHỈNH chỉ admin gốc) — số hiển thị do backend tính từ v_agent_debt, frontend không cộng trừ lại
 *   GET   /admin/agent-debts?agent_id&status   → [{ debt_id, agent_id, agent_name, category, period_name, amount_due, adjusted_amount, due_now,
 *                                                  paid_amount, remaining_amount, due_date, status open|settled|cancelled, note }]
 *   GET   /admin/agent-debts/:id               → như trên + payments[{ payment_id, amount, method, reference, note, paid_at, created_by_name,
 *                                                  voided_at, voided_by_name, void_reason }] + adjustments[{ adjustment_id, amount, reason, created_at, created_by_name }]
 *   GET   /admin/agent-debts/creatable         → dòng tổng hợp của kỳ ĐÃ CHỐT chưa có công nợ chưa hủy và doanh thu − hoa hồng > 0 (cùng shape /summary + period_name)
 *   POST  /admin/agent-debts                   { summary_id } → tạo từ dòng tổng hợp: amount_due = revenue − commission, KHÔNG sửa tay (A7)
 *                                              | { agent_id, category, amount_due, due_date, note } → khoản nhập tay (summary_id NULL)
 *   POST  /admin/agent-debts/:id/payments      — màn hình gọi là "Xác nhận đã nhận tiền" (kế toán xác nhận đã nhận khoản đại lý nộp); { amount, method: 'Tiền mặt' | 'Chuyển khoản', reference, note } — tổng nộp chưa hủy không vượt due_now
 *   POST  /admin/agent-debts/:id/payments/:payment_id/void  { reason } — hủy dòng nộp nhầm, không xóa
 *   POST  /admin/agent-debts/:id/adjustments   { amount (≠ 0, âm = giảm), reason } — admin gốc; due_now không < 0 và không < tổng đã nộp
 *   POST  /admin/agent-debts/:id/cancel        — chỉ khi chưa có dòng nộp nào chưa hủy
 */

const qs = (params: Record<string, string>) => {
  const s = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
  return s ? `?${s}` : '';
};
const dateOf = (r: Row, key: string) => optStr(r, key).slice(0, 10);

const toAgent = (r: Row): Agent => ({
  id: reqNum(r, 'agent_id'),
  code: reqStr(r, 'code'),
  name: reqStr(r, 'name'),
  phone: optStr(r, 'phone'),
  note: optStr(r, 'note'),
  commissionRate: optNum(r, 'commission_rate') ?? 0,
  isActive: reqBool(r, 'is_active'),
  deactivatedAt: optTime(r, 'deactivated_at'),
});

const tripStat = (r: Row): AgentTripStat => ({
  agentId: reqNum(r, 'agent_id'),
  agentName: optStr(r, 'agent_name'),
  tripId: reqNum(r, 'trip_id'),
  tripDate: dateOf(r, 'trip_date'),
  departureTime: optStr(r, 'departure_time').slice(0, 5),
  routeName: optStr(r, 'route_name'),
  plate: optStr(r, 'plate'),
  seatCount: reqNum(r, 'seat_count'),
  revenueAmount: reqNum(r, 'revenue_amount'),
  commissionAmount: optNum(r, 'commission_amount') ?? 0,
});

const toPeriod = (r: Row): AgentPeriod => ({
  id: reqNum(r, 'period_id'),
  name: reqStr(r, 'name'),
  dateFrom: dateOf(r, 'date_from'),
  dateTo: dateOf(r, 'date_to'),
  status: reqEnum(r, 'status', PERIOD_STATUSES),
  closedAt: optTime(r, 'closed_at'),
  closedByName: optStr(r, 'closed_by_name'),
  note: optStr(r, 'note'),
  hasPayment: r.has_payment == null ? false : reqBool(r, 'has_payment'),
});

const toSummary = (r: Row): PeriodSummary => ({
  summaryId: reqNum(r, 'summary_id'),
  agentId: reqNum(r, 'agent_id'),
  agentName: optStr(r, 'agent_name'),
  tripCount: reqNum(r, 'trip_count'),
  seatCount: reqNum(r, 'seat_count'),
  revenueAmount: reqNum(r, 'revenue_amount'),
  commissionAmount: reqNum(r, 'commission_amount'),
  debtId: optNum(r, 'debt_id'),
});

const toDebt = (r: Row): AgentDebt => ({
  id: reqNum(r, 'debt_id'),
  agentId: reqNum(r, 'agent_id'),
  agentName: optStr(r, 'agent_name'),
  category: optStr(r, 'category'),
  periodName: optStr(r, 'period_name'),
  amountDue: reqNum(r, 'amount_due'),
  adjustedAmount: optNum(r, 'adjusted_amount') ?? 0,
  dueNow: reqNum(r, 'due_now'),
  paidAmount: optNum(r, 'paid_amount') ?? 0,
  remainingAmount: reqNum(r, 'remaining_amount'),
  dueDate: dateOf(r, 'due_date'),
  status: reqEnum(r, 'status', DEBT_STATUSES),
  note: optStr(r, 'note'),
});

/* ---------- thiết lập ---------- */

export const listAgents = async (signal?: AbortSignal): Promise<Agent[]> => asRows(await request('/admin/agents', { signal })).map(toAgent);

const agentBody = (i: AgentInput) => ({ name: i.name.trim(), phone: i.phone.trim(), note: i.note.trim(), commission_rate: cleanRate(i.commissionRate) ?? 0 });
export const createAgent = async (i: AgentInput) => void (await request('/admin/agents', { method: 'POST', body: agentBody(i) }));
export const updateAgent = async (id: number, i: AgentInput) => void (await request(`/admin/agents/${id}`, { method: 'PATCH', body: agentBody(i) }));
export const deactivateAgent = async (id: number) => void (await request(`/admin/agents/${id}/deactivate`, { method: 'POST' }));
export const activateAgent = async (id: number) => void (await request(`/admin/agents/${id}/activate`, { method: 'POST' }));

/* ---------- thống kê ---------- */

export const listStats = async (f: AgentFilters, signal?: AbortSignal): Promise<AgentTripStat[]> =>
  asRows(await request(`/admin/agent-stats${qs({ agent_id: f.agentId, from: f.from, to: f.to })}`, { signal })).map(tripStat);

/* ---------- kỳ chốt ---------- */

export const listPeriods = async (signal?: AbortSignal): Promise<AgentPeriod[]> => asRows(await request('/admin/agent-periods', { signal })).map(toPeriod);
export const closePeriod = async (i: PeriodInput) =>
  void (await request('/admin/agent-periods/close', {
    method: 'POST',
    body: { name: i.name.trim(), date_from: i.dateFrom, date_to: i.dateTo, note: i.note.trim() },
  }));
export const reopenPeriod = async (id: number) => void (await request(`/admin/agent-periods/${id}/reopen`, { method: 'POST' }));
export const listPeriodSummary = async (id: number, signal?: AbortSignal): Promise<PeriodSummary[]> =>
  asRows(await request(`/admin/agent-periods/${id}/summary`, { signal })).map(toSummary);
export const listPeriodTrips = async (id: number, signal?: AbortSignal): Promise<PeriodTripStat[]> =>
  asRows(await request(`/admin/agent-periods/${id}/trips`, { signal })).map((r) => ({ ...tripStat(r), summaryId: reqNum(r, 'summary_id') }));

/* ---------- công nợ ---------- */

export const listDebts = async (agentId: string, status: string, signal?: AbortSignal): Promise<AgentDebt[]> =>
  asRows(await request(`/admin/agent-debts${qs({ agent_id: agentId, status })}`, { signal })).map(toDebt);

export async function getDebt(id: number, signal?: AbortSignal): Promise<DebtDetail> {
  const r = asRow(await request(`/admin/agent-debts/${id}`, { signal }));
  return {
    ...toDebt(r),
    payments: asRows(r.payments ?? []).map((p) => ({
      id: reqNum(p, 'payment_id'),
      amount: reqNum(p, 'amount'),
      method: reqEnum(p, 'method', PAY_METHODS),
      reference: optStr(p, 'reference'),
      note: optStr(p, 'note'),
      paidAt: optTime(p, 'paid_at') ?? 0,
      createdByName: optStr(p, 'created_by_name'),
      voidedAt: optTime(p, 'voided_at'),
      voidedByName: optStr(p, 'voided_by_name'),
      voidReason: optStr(p, 'void_reason'),
    })),
    adjustments: asRows(r.adjustments ?? []).map((a) => ({
      id: reqNum(a, 'adjustment_id'),
      amount: reqNum(a, 'amount'),
      reason: reqStr(a, 'reason'),
      createdAt: optTime(a, 'created_at') ?? 0,
      createdByName: optStr(a, 'created_by_name'),
    })),
  };
}

export const listCreatable = async (signal?: AbortSignal): Promise<Array<PeriodSummary & { periodName: string }>> =>
  asRows(await request('/admin/agent-debts/creatable', { signal })).map((r) => ({ ...toSummary(r), periodName: optStr(r, 'period_name') }));

export const createDebtFromSummary = async (summaryId: number) =>
  void (await request('/admin/agent-debts', { method: 'POST', body: { summary_id: summaryId } }));
export const createManualDebt = async (i: ManualDebtInput) =>
  void (await request('/admin/agent-debts', {
    method: 'POST',
    body: { agent_id: i.agentId, category: i.category.trim(), amount_due: i.amountDue, due_date: i.dueDate || null, note: i.note.trim() },
  }));
export const addPayment = async (debtId: number, i: PaymentInput) =>
  void (await request(`/admin/agent-debts/${debtId}/payments`, {
    method: 'POST',
    body: { amount: i.amount, method: i.method, reference: i.reference.trim(), note: i.note.trim() },
  }));
export const voidPayment = async (debtId: number, paymentId: number, reason: string) =>
  void (await request(`/admin/agent-debts/${debtId}/payments/${paymentId}/void`, { method: 'POST', body: { reason: reason.trim() } }));
export const addAdjustment = async (debtId: number, amount: number, reason: string) =>
  void (await request(`/admin/agent-debts/${debtId}/adjustments`, { method: 'POST', body: { amount, reason: reason.trim() } }));
export const cancelDebt = async (debtId: number) => void (await request(`/admin/agent-debts/${debtId}/cancel`, { method: 'POST' }));
