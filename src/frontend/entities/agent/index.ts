// Public API của entity "agent" (Đại lý: thiết lập, thống kê doanh thu, chốt kỳ, công nợ) — các layer trên chỉ import từ đây.
export type {
  Agent,
  AgentDebt,
  AgentFilters,
  AgentInput,
  AgentPeriod,
  AgentSummary,
  AgentTripStat,
  DebtAdjustment,
  DebtDetail,
  DebtPayment,
  DebtStatus,
  ManualDebtInput,
  PayMethod,
  PaymentInput,
  PeriodInput,
  PeriodSummary,
  PeriodTripStat,
} from './model/types';
export { PAY_METHODS } from './model/types';
export { amountOwed, sumStats, summarizeByAgent, todayVN } from './model/lib';
export { cleanRate, debtStatusLabel, validateAdjustment, validateAgent, validatePayment, validatePeriod } from './model/validation';
export type { AgentField, AmountField, Errors, PeriodField } from './model/validation';
export * as agentApi from './api/agentApi';
export { agentQueries } from './api/agentQueries';
/** Dữ liệu giả cho dev (VITE_DEV_MOCK_DATA) — nạp động để KHÔNG vào bản build production; tầng app gọi và đăng ký. */
export const loadAgentMock = () => import('./api/mock/agentMock');
