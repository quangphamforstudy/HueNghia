// Public API của entity "accounting" (Kế toán: doanh thu phơi đã đóng băng, yêu cầu chi / phiếu chi, báo cáo, các sổ nghiệp vụ) — các layer trên chỉ import từ đây.
export * from './model/types';
export { COMPLIANCE_LABEL, daysUntil, groupByDirection, periodRange, realIncome, sumRevenue } from './model/lib';
export type { DirectionRow } from './model/lib';
export {
  parseMoney,
  validateAsset,
  validateDebt,
  validateDebtPayment,
  validateFuel,
  validateReason,
  validateRequest,
  validateVoucher,
} from './model/validation';
export type { AssetField, DebtField, Errors, FuelField, RequestField, VoucherField } from './model/validation';
export * as accountingApi from './api/accountingApi';
export { accountingQueries } from './api/accountingQueries';
/** Dữ liệu giả cho dev (VITE_DEV_MOCK_DATA) — nạp động để KHÔNG vào bản build production; tầng app gọi và đăng ký. */
export const loadAccountingMock = () => import('./api/mock/accountingMock');
export { ExpenseFields } from './ui/ExpenseFields';
export type { ExpenseFieldValues } from './ui/ExpenseFields';
export { RequestStatusBadge } from './ui/RequestStatusBadge';
export const EMPTY_OPTIONS: import('./model/types').AccountingOptions = { stations: [], vehicles: [], drivers: [], defaultStationId: null };
