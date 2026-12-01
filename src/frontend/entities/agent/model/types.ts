/** Đại lý (Plan/ERD_DaiLy). Tiền là số nguyên đồng; ngày dạng YYYY-MM-DD; thời điểm là epoch ms. */
export interface Agent {
  id: number;
  code: string;
  name: string;
  phone: string;
  note: string;
  /** % hoa hồng 0..100 (2 số lẻ). */
  commissionRate: number;
  /** FALSE = đã ngừng hoạt động (xoá mềm, A1). */
  isActive: boolean;
  deactivatedAt: number | null;
}

/** Giá trị form: tỷ lệ giữ dạng chuỗi để người dùng gõ tự do, kiểm tra khi lưu. */
export interface AgentInput {
  name: string;
  phone: string;
  note: string;
  commissionRate: string;
}

/** Một dòng thống kê (đại lý × phơi) — v_agent_trip_stats, chỉ vé đã bán (A5). */
export interface AgentTripStat {
  agentId: number;
  agentName: string;
  tripId: number;
  tripDate: string;
  departureTime: string;
  routeName: string;
  plate: string;
  seatCount: number;
  revenueAmount: number;
  commissionAmount: number;
}

/** Tổng hợp theo đại lý — v_agent_stats / agent_revenue_summary. */
export interface AgentSummary {
  agentId: number;
  agentName: string;
  tripCount: number;
  seatCount: number;
  revenueAmount: number;
  commissionAmount: number;
}

export interface AgentFilters {
  agentId: string;
  from: string;
  to: string;
}

export type PeriodStatus = 'open' | 'closed';
export const PERIOD_STATUSES = ['open', 'closed'] as const;

export interface AgentPeriod {
  id: number;
  name: string;
  dateFrom: string;
  dateTo: string;
  status: PeriodStatus;
  closedAt: number | null;
  closedByName: string;
  note: string;
  /** Có dòng nộp tiền chưa hủy trong công nợ của kỳ → không mở lại được (C12). */
  hasPayment: boolean;
}

export interface PeriodInput {
  name: string;
  dateFrom: string;
  dateTo: string;
  note: string;
}

/** Dòng tổng hợp của kỳ đã chốt (kèm khoản nợ đã tạo, nếu có). */
export interface PeriodSummary extends AgentSummary {
  summaryId: number;
  debtId: number | null;
}

export interface PeriodTripStat extends AgentTripStat {
  summaryId: number;
}

export const PAY_METHODS = ['Tiền mặt', 'Chuyển khoản'] as const;
export type PayMethod = (typeof PAY_METHODS)[number];

export const DEBT_STATUSES = ['open', 'settled', 'cancelled'] as const;
export type DebtStatus = (typeof DEBT_STATUSES)[number];

export interface AgentDebt {
  id: number;
  agentId: number;
  agentName: string;
  category: string;
  /** Tên kỳ sinh ra khoản nợ; rỗng = khoản nhập tay. */
  periodName: string;
  /** Số gốc (không đổi). */
  amountDue: number;
  adjustedAmount: number;
  /** Số phải nộp hiện hành = amountDue + adjustedAmount. */
  dueNow: number;
  paidAmount: number;
  remainingAmount: number;
  dueDate: string;
  status: DebtStatus;
  note: string;
}

export interface DebtPayment {
  id: number;
  amount: number;
  method: PayMethod;
  reference: string;
  note: string;
  paidAt: number;
  createdByName: string;
  voidedAt: number | null;
  voidedByName: string;
  voidReason: string;
}

export interface DebtAdjustment {
  id: number;
  amount: number;
  reason: string;
  createdAt: number;
  createdByName: string;
}

export interface DebtDetail extends AgentDebt {
  payments: DebtPayment[];
  adjustments: DebtAdjustment[];
}

export interface ManualDebtInput {
  agentId: number;
  category: string;
  amountDue: number;
  dueDate: string;
  note: string;
}

export interface PaymentInput {
  amount: number;
  method: PayMethod;
  reference: string;
  note: string;
}
