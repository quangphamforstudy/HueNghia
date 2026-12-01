/** Kế toán (Plan/ERD_KeToan). Tiền là số nguyên đồng; ngày YYYY-MM-DD; thời điểm là epoch ms. */

export interface Option {
  id: number;
  name: string;
}
export interface AccountingOptions {
  stations: Option[];
  vehicles: Array<{ id: number; plate: string }>;
  drivers: Option[];
  /** Trạm chính của người dùng — mặc định ở ô Trạm (K4, K8). */
  defaultStationId: number | null;
}

/* ---------- Doanh thu (K1–K3) ---------- */
export interface RevenueTrip {
  tripId: number;
  tripCode: string;
  tripDate: string;
  departureTime: string;
  routeName: string;
  directionName: string;
  plate: string;
  crew: string;
  ticketCount: number;
  totalAmount: number;
  cashAmount: number;
  transferAmount: number;
  unpaidAmount: number;
  agentTicketCount: number;
  agentAmount: number;
  approvedAt: number | null;
  approvedByName: string;
}
export interface RevenueData {
  trips: RevenueTrip[];
  /** Phơi đã khởi hành nhưng chưa đóng băng — chưa tính vào số (K2). */
  unfrozen: Array<{ tripId: number; tripCode: string; tripDate: string }>;
}
export interface RevenueFilters {
  from: string;
  to: string;
  stationId: string;
  /** Biển số xe (id xe, '' = tất cả) — backend khớp biển số chụp lúc khởi hành. */
  vehicleId: string;
}
export interface ApproveResult {
  id: number;
  ok: boolean;
  message: string;
}

/* ---------- Danh mục chi (K10) ---------- */
export interface ExpenseCategory {
  id: number;
  groupId: number;
  name: string;
  isActive: boolean;
}
export interface ExpenseGroup {
  id: number;
  name: string;
  isActive: boolean;
  categories: ExpenseCategory[];
}

/* ---------- Yêu cầu chi (K4–K7) ---------- */
export const REQUEST_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];
export const REQUEST_STATUS_LABEL: Record<RequestStatus, string> = { PENDING: 'Chờ duyệt', APPROVED: 'Đã duyệt', REJECTED: 'Từ chối', CANCELLED: 'Đã hủy' };

export interface ExpenseRequest {
  id: number;
  code: string;
  requestedAt: number;
  requesterName: string;
  stationId: number;
  stationName: string;
  categoryId: number;
  groupName: string;
  categoryName: string;
  vehicleId: number | null;
  plate: string;
  payee: string;
  amount: number;
  reason: string;
  status: RequestStatus;
  revision: number;
  decidedByName: string;
  decidedAt: number | null;
  rejectReason: string;
  cancelledByName: string;
  cancelReason: string;
  voucherCode: string;
}
export interface RequestFilters {
  status: string;
  from: string;
  to: string;
  stationId: string;
  categoryId: string;
}
/** Giá trị form: tiền và các ô chọn giữ dạng chuỗi để gõ tự do, kiểm tra khi lưu. */
export interface RequestInput {
  stationId: string;
  categoryId: string;
  vehicleId: string;
  payee: string;
  amount: string;
  reason: string;
}

/* ---------- Phiếu chi (K8) ---------- */
export const PAYMENT_METHODS = ['Tiền mặt', 'Chuyển khoản', 'VETC'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export interface ExpenseVoucher {
  id: number;
  code: string;
  source: 'REQUEST' | 'DIRECT';
  requestCode: string;
  stationName: string;
  groupName: string;
  categoryName: string;
  plate: string;
  payee: string;
  amount: number;
  voucherDate: string;
  paymentMethod: string;
  note: string;
  createdByName: string;
  status: 'PAID' | 'VOID';
  voidByName: string;
  voidReason: string;
}
export interface VoucherFilters {
  status: string;
  from: string;
  to: string;
  stationId: string;
  categoryId: string;
}
export interface VoucherInput {
  stationId: string;
  categoryId: string;
  vehicleId: string;
  payee: string;
  amount: string;
  voucherDate: string;
  paymentMethod: PaymentMethod;
  note: string;
}

/* ---------- Báo cáo lãi / lỗ (K13) ---------- */
export const REPORT_PERIODS = ['day', 'week', 'month', 'quarter', 'year'] as const;
export type ReportPeriod = (typeof REPORT_PERIODS)[number];
export const REPORT_PERIOD_LABEL: Record<ReportPeriod, string> = { day: 'Ngày', week: 'Tuần', month: 'Tháng', quarter: 'Quý', year: 'Năm' };

export interface ProfitLoss {
  from: string;
  to: string;
  ticketRevenue: number;
  /** null = người xem có phạm vi trạm nên báo cáo chưa gồm tiền đại lý nộp (O12). */
  agentPaid: number | null;
  expenseLines: Array<{ groupName: string; categoryName: string; amount: number }>;
  advanceSpent: number;
  depreciationMonth: number;
  totalIncome: number;
  totalExpense: number;
  profit: number;
  unfrozenCount: number;
  advanceMissingCount: number;
}

/* ---------- Các sổ nghiệp vụ (K12) ---------- */
export interface FuelLog {
  id: number;
  logDate: string;
  plate: string;
  driverName: string;
  tripCode: string;
  distanceKm: number;
  fuelLiters: number;
  standardPer100: number;
  actualPer100: number;
  fuelCost: number;
  fuelStation: string;
  note: string;
}
export interface FuelInput {
  logDate: string;
  vehicleId: string;
  driverId: string;
  tripCode: string;
  distanceKm: string;
  fuelLiters: string;
  standardPer100: string;
  fuelCost: string;
  fuelStation: string;
  note: string;
}

export interface FixedAsset {
  id: number;
  code: string;
  name: string;
  category: string;
  originalValue: number;
  usefulMonths: number;
  inServiceDate: string;
  status: string;
  monthlyDep: number;
  monthsUsed: number;
  accumulatedDep: number;
  remainingValue: number;
}
export interface AssetInput {
  code: string;
  name: string;
  category: string;
  vehicleId: string;
  originalValue: string;
  usefulMonths: string;
  inServiceDate: string;
  status: string;
}

export type Direction = 'RECEIVABLE' | 'PAYABLE';
export const DIRECTION_LABEL: Record<Direction, string> = { RECEIVABLE: 'Phải thu', PAYABLE: 'Phải trả' };
export interface PartnerPayment {
  id: number;
  paidAt: string;
  amount: number;
  method: string;
  voucherCode: string;
  note: string;
  voidedAt: number | null;
  voidReason: string;
}
export interface PartnerDebt {
  id: number;
  code: string;
  direction: Direction;
  partnerName: string;
  category: string;
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  dueDate: string;
  status: 'OPEN' | 'SETTLED' | 'CANCELLED';
  note: string;
}
export interface PartnerDebtDetail extends PartnerDebt {
  payments: PartnerPayment[];
}
export interface DebtInput {
  direction: Direction;
  partnerName: string;
  category: string;
  totalAmount: string;
  dueDate: string;
  note: string;
}
export interface DebtPaymentInput {
  paidAt: string;
  amount: string;
  method: string;
  note: string;
}

export type ComplianceStatus = 'Safe' | 'Warning' | 'Expired';
export interface VehicleCompliance {
  vehicleId: number;
  plate: string;
  vehicleTypeName: string;
  inspectionDue: string;
  compulsoryDue: string;
  hullDue: string;
  badgeDue: string;
  status: ComplianceStatus;
  note: string;
}
export interface ComplianceInput {
  inspectionDue: string;
  compulsoryDue: string;
  hullDue: string;
  badgeDue: string;
  note: string;
}
