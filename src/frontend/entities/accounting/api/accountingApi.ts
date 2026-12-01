import { asRow, asRows, optNum, optRows, optStr, optTime, reqEnum, reqNum, reqStr, request } from '@/shared/api';
import type { Row } from '@/shared/api';
import { parseMoney } from '../model/validation';
import { REQUEST_STATUSES } from '../model/types';
import type {
  AccountingOptions,
  ApproveResult,
  AssetInput,
  ComplianceInput,
  DebtInput,
  DebtPaymentInput,
  ExpenseGroup,
  ExpenseRequest,
  ExpenseVoucher,
  FixedAsset,
  FuelInput,
  FuelLog,
  PartnerDebt,
  PartnerDebtDetail,
  ProfitLoss,
  ReportPeriod,
  RequestFilters,
  RequestInput,
  RevenueData,
  RevenueFilters,
  VehicleCompliance,
  VoucherFilters,
  VoucherInput,
} from '../model/types';

/**
 * API module Kế toán (Plan/ERD_KeToan, đã chốt 31/10/2026). HỢP ĐỒNG ĐỀ XUẤT cho backend — tên trường JSON theo cột ERD (snake_case).
 * Mọi thao tác ghi đi qua hàm DB theo chức năng: backend lấy người thao tác từ phiên, TỰ KIỂM khóa quyền (K15) và phạm vi trạm (K9)
 * rồi ghi một giao dịch. Frontend không gửi người thao tác, không tự tính tiền, chỉ hiển thị số backend trả về. Tiền là số nguyên đồng,
 * ngày YYYY-MM-DD (Asia/Ho_Chi_Minh). Lỗi: 422 VALIDATION_ERROR, 403 FORBIDDEN, 404 NOT_FOUND, 409 (xem từng API).
 * Danh sách/số liệu CHỈ gồm trạm xem được của người gọi (K9), trừ khi có view_all_stations / admin gốc.
 *
 * DÙNG CHUNG
 *   GET  /accounting/options                 → { stations[{id,name}] (trạm xem được), vehicles[{id,plate}], drivers[{id,name}], default_station_id }
 *
 * DOANH THU (khóa manage_thu_ledger hoặc approve_revenue) — view đọc trip_closing của phơi ĐÃ ĐÓNG BĂNG (K1, K2)
 *   GET  /accounting/revenue?from&to&station_id → { trips[{ trip_id, trip_code, trip_date, departure_time, route_name, direction_name, plate, crew,
 *                                                 ticket_count, total_amount, cash_amount, transfer_amount, unpaid_amount, agent_ticket_count,
 *                                                 agent_amount, approved_at, approved_by_name }],
 *                                                 unfrozen[{ trip_id, trip_code, trip_date }] (khởi hành, chưa đóng băng — K2) }
 *                                                Ngày lọc = COALESCE(trip_manifest.trip_date, trip.trip_date); trạm lọc theo from/to_station_id.
 *   POST /accounting/revenue/approve          { trip_ids[] } (approve_revenue) → [{ trip_id, ok, message }] — MỖI PHƠI MỘT giao dịch (K3), phơi đã duyệt thì bỏ qua.
 *
 * DANH MỤC CHI (đọc: ai có khóa chi; ghi: manage_chi_categories) — K10, không xóa cứng, chỉ tắt is_active
 *   GET   /accounting/expense-groups          → [{ group_id, name, is_active, categories[{ category_id, name, is_active }] }]
 *   POST  /accounting/expense-groups          { name }                    PATCH /accounting/expense-groups/:id { name, is_active }
 *   POST  /accounting/expense-categories      { group_id, name }          PATCH /accounting/expense-categories/:id { name, is_active }
 *                                              409 NAME_TAKEN khi trùng tên trong cùng cấp.
 *
 * YÊU CẦU CHI (K4–K7)
 *   GET   /accounting/expense-requests?scope=mine|all&status&from&to&station_id&category_id
 *                                              scope=mine (create_expense_request): chỉ yêu cầu của chính người gọi; scope=all (approve_expense_request): theo trạm xem được
 *                                              → [{ request_id, request_code, requested_at, requester_name, station_id, station_name, category_id, group_name, category_name,
 *                                                  vehicle_id, plate, payee, amount, reason, status PENDING|APPROVED|REJECTED|CANCELLED, revision, decided_by_name, decided_at,
 *                                                  reject_reason, cancelled_by_name, cancel_reason, voucher_code }]
 *   POST  /accounting/expense-requests        { station_id, category_id, vehicle_id|null, payee, amount, reason } (create_expense_request) — request_code do server cấp (YCC-xxxx).
 *                                              Trạm phải nằm trong trạm xem được; người gọi chưa có trạm → 422.
 *   PATCH /accounting/expense-requests/:id    { …như trên, revision } — chỉ yêu cầu CỦA MÌNH khi PENDING; tăng revision. 409 STALE nếu revision lệch.
 *   POST  /accounting/expense-requests/:id/cancel   { reason } — người nhập (của mình, PENDING) hoặc approve_expense_request (của người khác, PENDING).
 *   POST  /accounting/expense-requests/:id/approve  { revision, payment_method } (approve_expense_request) — fn_approve_expense_request sinh đúng 1 phiếu chi (K7).
 *                                              Người duyệt KHÁC người nhập (kể cả admin gốc) → 403 SELF_APPROVE; revision lệch → 409 STALE; không PENDING → 409.
 *                                              Duyệt hàng loạt = frontend gọi LẦN LƯỢT từng yêu cầu (mỗi yêu cầu một giao dịch), tổng hợp kết quả từng dòng.
 *   POST  /accounting/expense-requests/:id/reject   { revision, reason } (approve_expense_request)
 *
 * PHIẾU CHI (K8) — đọc/ghi: manage_chi_ledger; KHÔNG sửa phiếu, nhập sai thì hủy (VOID) rồi lập lại
 *   GET   /accounting/expense-vouchers?status&from&to&station_id&category_id → [{ voucher_id, voucher_code, source REQUEST|DIRECT, request_code, station_name, group_name,
 *                                                  category_name, plate, payee, amount, voucher_date, payment_method, note, created_by_name, status PAID|VOID, void_by_name, void_reason }]
 *   POST  /accounting/expense-vouchers        { station_id, category_id, vehicle_id|null, payee, amount, voucher_date, payment_method, note } — lập trực tiếp (source DIRECT)
 *   POST  /accounting/expense-vouchers/:id/void { reason } — 409 HAS_DEBT_PAYMENT nếu gắn dòng thanh toán công nợ chưa hủy.
 *
 * BÁO CÁO LÃI / LỖ (view_revenue_overview) — K13, tính SỐNG
 *   GET   /accounting/reports/profit-loss?period=day|week|month|quarter|year&date&station_id
 *                                            → { from, to, ticket_revenue (cash+transfer của phơi đã đóng băng), agent_paid (null khi người xem có phạm vi trạm — O12),
 *                                                expense_lines[{ group_name, category_name, amount }] (phiếu PAID), advance_spent (tiền ứng đã tiêu), depreciation_month (hiển thị riêng, KHÔNG trừ),
 *                                                total_income, total_expense, profit, unfrozen_count, advance_missing_count }
 *
 * CÁC SỔ NGHIỆP VỤ — xem: view_ledgers; nhập: manage_ledgers (K12). Các giá trị suy ra do backend trả (view), KHÔNG lưu, KHÔNG nhập tay.
 *   GET/POST /accounting/fuel-logs           { log_date, vehicle_id, driver_id|null, trip_code, distance_km, fuel_liters, standard_l_per_100km, fuel_cost, fuel_station, note }
 *                                            GET → [{ fuel_log_id, log_date, plate, driver_name, trip_code, distance_km, fuel_liters, standard_l_per_100km, actual_l_per_100km, fuel_cost, fuel_station, note }]
 *   GET/POST /accounting/fixed-assets        { asset_code, name, category, vehicle_id|null, original_value, useful_months, in_service_date, status }
 *                                            GET → [{ fixed_asset_id, asset_code, name, category, original_value, useful_months, in_service_date, status, monthly_dep, months_used, accumulated_dep, remaining_value }]
 *   GET   /accounting/partner-debts?direction&from&to  (from/to lọc theo due_date, YYYY-MM-DD, gồm cả hai đầu) → [{ debt_id, debt_code, direction RECEIVABLE|PAYABLE, partner_name, category, total_amount, paid_amount, remaining_amount, due_date, status OPEN|SETTLED|CANCELLED, note }]
 *                                            (KHÔNG có công nợ đại lý — thuộc agent_debt)
 *   GET   /accounting/partner-debts/:id      → như trên + payments[{ payment_id, paid_at, amount, method, voucher_code, note, voided_at, void_reason }]
 *   POST  /accounting/partner-debts          { direction, partner_name, category, total_amount, due_date, note }
 *   POST  /accounting/partner-debts/:id/payments { paid_at, amount, method, note } — tổng chưa hủy không vượt total_amount
 *   POST  /accounting/partner-debts/:id/payments/:payment_id/void { reason }      POST /accounting/partner-debts/:id/cancel — chỉ khi chưa có dòng thanh toán chưa hủy
 *   GET   /accounting/vehicle-compliance     → [{ vehicle_id, plate, vehicle_type_name, inspection_due_date, compulsory_insurance_due_date, hull_insurance_due_date, badge_due_date,
 *                                                status Safe|Warning|Expired (backend suy từ hạn gần nhất và vehicle_compliance_warn_days), note }]
 *   PUT   /accounting/vehicle-compliance/:vehicle_id { inspection_due_date, compulsory_insurance_due_date, hull_insurance_due_date, badge_due_date, note }
 */

const qs = (params: Record<string, string>) => {
  const s = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
  return s ? `?${s}` : '';
};
const day = (r: Row, key: string) => optStr(r, key).slice(0, 10);
const post = async (path: string, body?: unknown, method: 'POST' | 'PATCH' | 'PUT' = 'POST') => void (await request(path, { method, body }));
const idOrNull = (s: string) => (s ? Number(s) : null);
const money = (s: string) => parseMoney(s);

/* ---------- dùng chung ---------- */
export async function getOptions(signal?: AbortSignal): Promise<AccountingOptions> {
  const r = asRow(await request('/accounting/options', { signal }));
  return {
    stations: optRows(r, 'stations').map((x) => ({ id: reqNum(x, 'id'), name: reqStr(x, 'name') })),
    vehicles: optRows(r, 'vehicles').map((x) => ({ id: reqNum(x, 'id'), plate: reqStr(x, 'plate') })),
    drivers: optRows(r, 'drivers').map((x) => ({ id: reqNum(x, 'id'), name: reqStr(x, 'name') })),
    defaultStationId: optNum(r, 'default_station_id'),
  };
}

/* ---------- doanh thu ---------- */
export async function getRevenue(f: RevenueFilters, signal?: AbortSignal): Promise<RevenueData> {
  const r = asRow(await request(`/accounting/revenue${qs({ from: f.from, to: f.to, station_id: f.stationId, vehicle_id: f.vehicleId })}`, { signal }));
  return {
    trips: optRows(r, 'trips').map((x) => ({
      tripId: reqNum(x, 'trip_id'),
      tripCode: reqStr(x, 'trip_code'),
      tripDate: day(x, 'trip_date'),
      departureTime: optStr(x, 'departure_time').slice(0, 5),
      routeName: optStr(x, 'route_name'),
      directionName: optStr(x, 'direction_name'),
      plate: optStr(x, 'plate'),
      crew: optStr(x, 'crew'),
      ticketCount: optNum(x, 'ticket_count') ?? 0,
      totalAmount: reqNum(x, 'total_amount'),
      cashAmount: reqNum(x, 'cash_amount'),
      transferAmount: reqNum(x, 'transfer_amount'),
      unpaidAmount: optNum(x, 'unpaid_amount') ?? 0,
      agentTicketCount: optNum(x, 'agent_ticket_count') ?? 0,
      agentAmount: optNum(x, 'agent_amount') ?? 0,
      approvedAt: optTime(x, 'approved_at'),
      approvedByName: optStr(x, 'approved_by_name'),
    })),
    unfrozen: optRows(r, 'unfrozen').map((x) => ({ tripId: reqNum(x, 'trip_id'), tripCode: reqStr(x, 'trip_code'), tripDate: day(x, 'trip_date') })),
  };
}
export const approveRevenue = async (tripIds: number[]): Promise<ApproveResult[]> =>
  asRows(await request('/accounting/revenue/approve', { method: 'POST', body: { trip_ids: tripIds } })).map((x) => ({
    id: reqNum(x, 'trip_id'),
    ok: x.ok === true,
    message: optStr(x, 'message'),
  }));

/* ---------- danh mục chi ---------- */
export const listGroups = async (signal?: AbortSignal): Promise<ExpenseGroup[]> =>
  asRows(await request('/accounting/expense-groups', { signal })).map((g) => ({
    id: reqNum(g, 'group_id'),
    name: reqStr(g, 'name'),
    isActive: g.is_active !== false,
    categories: optRows(g, 'categories').map((c) => ({
      id: reqNum(c, 'category_id'),
      groupId: reqNum(g, 'group_id'),
      name: reqStr(c, 'name'),
      isActive: c.is_active !== false,
    })),
  }));
export const createGroup = (name: string) => post('/accounting/expense-groups', { name: name.trim() });
export const updateGroup = (id: number, name: string, isActive: boolean) =>
  post(`/accounting/expense-groups/${id}`, { name: name.trim(), is_active: isActive }, 'PATCH');
export const createCategory = (groupId: number, name: string) => post('/accounting/expense-categories', { group_id: groupId, name: name.trim() });
export const updateCategory = (id: number, name: string, isActive: boolean) =>
  post(`/accounting/expense-categories/${id}`, { name: name.trim(), is_active: isActive }, 'PATCH');

/* ---------- yêu cầu chi ---------- */
const toRequest = (x: Row): ExpenseRequest => ({
  id: reqNum(x, 'request_id'),
  code: reqStr(x, 'request_code'),
  requestedAt: optTime(x, 'requested_at') ?? 0,
  requesterName: optStr(x, 'requester_name'),
  stationId: reqNum(x, 'station_id'),
  stationName: optStr(x, 'station_name'),
  categoryId: reqNum(x, 'category_id'),
  groupName: optStr(x, 'group_name'),
  categoryName: optStr(x, 'category_name'),
  vehicleId: optNum(x, 'vehicle_id'),
  plate: optStr(x, 'plate'),
  payee: reqStr(x, 'payee'),
  amount: reqNum(x, 'amount'),
  reason: optStr(x, 'reason'),
  status: reqEnum(x, 'status', REQUEST_STATUSES),
  revision: optNum(x, 'revision') ?? 1,
  decidedByName: optStr(x, 'decided_by_name'),
  decidedAt: optTime(x, 'decided_at'),
  rejectReason: optStr(x, 'reject_reason'),
  cancelledByName: optStr(x, 'cancelled_by_name'),
  cancelReason: optStr(x, 'cancel_reason'),
  voucherCode: optStr(x, 'voucher_code'),
});
export const listRequests = async (scope: 'mine' | 'all', f: RequestFilters, signal?: AbortSignal): Promise<ExpenseRequest[]> =>
  asRows(
    await request(
      `/accounting/expense-requests${qs({ scope, status: f.status, from: f.from, to: f.to, station_id: f.stationId, category_id: f.categoryId })}`,
      { signal },
    ),
  ).map(toRequest);
const requestBody = (i: RequestInput) => ({
  station_id: Number(i.stationId),
  category_id: Number(i.categoryId),
  vehicle_id: idOrNull(i.vehicleId),
  payee: i.payee.trim(),
  amount: money(i.amount),
  reason: i.reason.trim(),
});
export const createRequest = (i: RequestInput) => post('/accounting/expense-requests', requestBody(i));
export const updateRequest = (id: number, i: RequestInput, revision: number) =>
  post(`/accounting/expense-requests/${id}`, { ...requestBody(i), revision }, 'PATCH');
export const cancelRequest = (id: number, reason: string) => post(`/accounting/expense-requests/${id}/cancel`, { reason: reason.trim() });
export const approveRequest = (id: number, revision: number, paymentMethod: string) =>
  post(`/accounting/expense-requests/${id}/approve`, { revision, payment_method: paymentMethod });
export const rejectRequest = (id: number, revision: number, reason: string) =>
  post(`/accounting/expense-requests/${id}/reject`, { revision, reason: reason.trim() });

/* ---------- phiếu chi ---------- */
export const listVouchers = async (f: VoucherFilters, signal?: AbortSignal): Promise<ExpenseVoucher[]> =>
  asRows(
    await request(`/accounting/expense-vouchers${qs({ status: f.status, from: f.from, to: f.to, station_id: f.stationId, category_id: f.categoryId })}`, {
      signal,
    }),
  ).map((x) => ({
    id: reqNum(x, 'voucher_id'),
    code: reqStr(x, 'voucher_code'),
    source: reqEnum(x, 'source', ['REQUEST', 'DIRECT'] as const),
    requestCode: optStr(x, 'request_code'),
    stationName: optStr(x, 'station_name'),
    groupName: optStr(x, 'group_name'),
    categoryName: optStr(x, 'category_name'),
    plate: optStr(x, 'plate'),
    payee: reqStr(x, 'payee'),
    amount: reqNum(x, 'amount'),
    voucherDate: day(x, 'voucher_date'),
    paymentMethod: optStr(x, 'payment_method'),
    note: optStr(x, 'note'),
    createdByName: optStr(x, 'created_by_name'),
    status: reqEnum(x, 'status', ['PAID', 'VOID'] as const),
    voidByName: optStr(x, 'void_by_name'),
    voidReason: optStr(x, 'void_reason'),
  }));
export const createVoucher = (i: VoucherInput) =>
  post('/accounting/expense-vouchers', {
    station_id: Number(i.stationId),
    category_id: Number(i.categoryId),
    vehicle_id: idOrNull(i.vehicleId),
    payee: i.payee.trim(),
    amount: money(i.amount),
    voucher_date: i.voucherDate,
    payment_method: i.paymentMethod,
    note: i.note.trim(),
  });
export const voidVoucher = (id: number, reason: string) => post(`/accounting/expense-vouchers/${id}/void`, { reason: reason.trim() });

/* ---------- báo cáo ---------- */
export async function getProfitLoss(period: ReportPeriod, date: string, stationId: string, signal?: AbortSignal): Promise<ProfitLoss> {
  const r = asRow(await request(`/accounting/reports/profit-loss${qs({ period, date, station_id: stationId })}`, { signal }));
  return {
    from: day(r, 'from'),
    to: day(r, 'to'),
    ticketRevenue: reqNum(r, 'ticket_revenue'),
    agentPaid: optNum(r, 'agent_paid'),
    expenseLines: optRows(r, 'expense_lines').map((x) => ({
      groupName: optStr(x, 'group_name'),
      categoryName: optStr(x, 'category_name'),
      amount: reqNum(x, 'amount'),
    })),
    advanceSpent: optNum(r, 'advance_spent') ?? 0,
    depreciationMonth: optNum(r, 'depreciation_month') ?? 0,
    totalIncome: reqNum(r, 'total_income'),
    totalExpense: reqNum(r, 'total_expense'),
    profit: reqNum(r, 'profit'),
    unfrozenCount: optNum(r, 'unfrozen_count') ?? 0,
    advanceMissingCount: optNum(r, 'advance_missing_count') ?? 0,
  };
}

/* ---------- sổ nghiệp vụ ---------- */
export const listFuel = async (signal?: AbortSignal): Promise<FuelLog[]> =>
  asRows(await request('/accounting/fuel-logs', { signal })).map((x) => ({
    id: reqNum(x, 'fuel_log_id'),
    logDate: day(x, 'log_date'),
    plate: optStr(x, 'plate'),
    driverName: optStr(x, 'driver_name'),
    tripCode: optStr(x, 'trip_code'),
    distanceKm: reqNum(x, 'distance_km'),
    fuelLiters: reqNum(x, 'fuel_liters'),
    standardPer100: reqNum(x, 'standard_l_per_100km'),
    actualPer100: reqNum(x, 'actual_l_per_100km'),
    fuelCost: reqNum(x, 'fuel_cost'),
    fuelStation: optStr(x, 'fuel_station'),
    note: optStr(x, 'note'),
  }));
export const createFuel = (i: FuelInput) =>
  post('/accounting/fuel-logs', {
    log_date: i.logDate,
    vehicle_id: Number(i.vehicleId),
    driver_id: idOrNull(i.driverId),
    trip_code: i.tripCode.trim(),
    distance_km: money(i.distanceKm),
    fuel_liters: Number(i.fuelLiters.replace(',', '.')),
    standard_l_per_100km: Number(i.standardPer100.replace(',', '.')),
    fuel_cost: money(i.fuelCost),
    fuel_station: i.fuelStation.trim(),
    note: i.note.trim(),
  });

export const listAssets = async (signal?: AbortSignal): Promise<FixedAsset[]> =>
  asRows(await request('/accounting/fixed-assets', { signal })).map((x) => ({
    id: reqNum(x, 'fixed_asset_id'),
    code: reqStr(x, 'asset_code'),
    name: reqStr(x, 'name'),
    category: optStr(x, 'category'),
    originalValue: reqNum(x, 'original_value'),
    usefulMonths: reqNum(x, 'useful_months'),
    inServiceDate: day(x, 'in_service_date'),
    status: optStr(x, 'status'),
    monthlyDep: reqNum(x, 'monthly_dep'),
    monthsUsed: reqNum(x, 'months_used'),
    accumulatedDep: reqNum(x, 'accumulated_dep'),
    remainingValue: reqNum(x, 'remaining_value'),
  }));
export const createAsset = (i: AssetInput) =>
  post('/accounting/fixed-assets', {
    asset_code: i.code.trim(),
    name: i.name.trim(),
    category: i.category.trim(),
    vehicle_id: idOrNull(i.vehicleId),
    original_value: money(i.originalValue),
    useful_months: money(i.usefulMonths),
    in_service_date: i.inServiceDate,
    status: i.status.trim(),
  });

const toDebt = (x: Row): PartnerDebt => ({
  id: reqNum(x, 'debt_id'),
  code: reqStr(x, 'debt_code'),
  direction: reqEnum(x, 'direction', ['RECEIVABLE', 'PAYABLE'] as const),
  partnerName: reqStr(x, 'partner_name'),
  category: optStr(x, 'category'),
  totalAmount: reqNum(x, 'total_amount'),
  paidAmount: optNum(x, 'paid_amount') ?? 0,
  remainingAmount: reqNum(x, 'remaining_amount'),
  dueDate: day(x, 'due_date'),
  status: reqEnum(x, 'status', ['OPEN', 'SETTLED', 'CANCELLED'] as const),
  note: optStr(x, 'note'),
});
export const listDebts = async (f: { direction: string; from: string; to: string }, signal?: AbortSignal): Promise<PartnerDebt[]> =>
  asRows(await request(`/accounting/partner-debts${qs({ direction: f.direction, from: f.from, to: f.to })}`, { signal })).map(toDebt);
export async function getDebt(id: number, signal?: AbortSignal): Promise<PartnerDebtDetail> {
  const r = asRow(await request(`/accounting/partner-debts/${id}`, { signal }));
  return {
    ...toDebt(r),
    payments: optRows(r, 'payments').map((p) => ({
      id: reqNum(p, 'payment_id'),
      paidAt: day(p, 'paid_at'),
      amount: reqNum(p, 'amount'),
      method: optStr(p, 'method'),
      voucherCode: optStr(p, 'voucher_code'),
      note: optStr(p, 'note'),
      voidedAt: optTime(p, 'voided_at'),
      voidReason: optStr(p, 'void_reason'),
    })),
  };
}
export const createDebt = (i: DebtInput) =>
  post('/accounting/partner-debts', {
    direction: i.direction,
    partner_name: i.partnerName.trim(),
    category: i.category.trim(),
    total_amount: money(i.totalAmount),
    due_date: i.dueDate || null,
    note: i.note.trim(),
  });
export const addDebtPayment = (id: number, i: DebtPaymentInput) =>
  post(`/accounting/partner-debts/${id}/payments`, { paid_at: i.paidAt, amount: money(i.amount), method: i.method, note: i.note.trim() });
export const voidDebtPayment = (id: number, paymentId: number, reason: string) =>
  post(`/accounting/partner-debts/${id}/payments/${paymentId}/void`, { reason: reason.trim() });
export const cancelDebt = (id: number) => post(`/accounting/partner-debts/${id}/cancel`);

export const listCompliance = async (signal?: AbortSignal): Promise<VehicleCompliance[]> =>
  asRows(await request('/accounting/vehicle-compliance', { signal })).map((x) => ({
    vehicleId: reqNum(x, 'vehicle_id'),
    plate: reqStr(x, 'plate'),
    vehicleTypeName: optStr(x, 'vehicle_type_name'),
    inspectionDue: day(x, 'inspection_due_date'),
    compulsoryDue: day(x, 'compulsory_insurance_due_date'),
    hullDue: day(x, 'hull_insurance_due_date'),
    badgeDue: day(x, 'badge_due_date'),
    status: reqEnum(x, 'status', ['Safe', 'Warning', 'Expired'] as const),
    note: optStr(x, 'note'),
  }));
export const saveCompliance = (vehicleId: number, i: ComplianceInput) =>
  post(
    `/accounting/vehicle-compliance/${vehicleId}`,
    {
      inspection_due_date: i.inspectionDue || null,
      compulsory_insurance_due_date: i.compulsoryDue || null,
      hull_insurance_due_date: i.hullDue || null,
      badge_due_date: i.badgeDue || null,
      note: i.note.trim(),
    },
    'PUT',
  );
