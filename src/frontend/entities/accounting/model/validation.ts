import type { AssetInput, DebtInput, DebtPaymentInput, FuelInput, RequestInput, VoucherInput } from './types';

/** Chỉ các quy tắc có căn cứ ERD_KeToan (CHECK/NOT NULL). Quyền, phạm vi trạm, người duyệt khác người nhập do backend kiểm. */
export type Errors<F extends string> = Partial<Record<F, string>>;

/** Số nguyên dương từ ô nhập (cho phép dấu chấm ngăn nghìn). NaN khi không hợp lệ. */
export const parseMoney = (raw: string): number => {
  const s = raw.trim().replace(/[.,\s]/g, '');
  return /^\d+$/.test(s) ? Number(s) : NaN;
};
const positiveInt = (raw: string) => {
  const n = parseMoney(raw);
  return Number.isInteger(n) && n > 0;
};

export type RequestField = 'stationId' | 'categoryId' | 'payee' | 'amount' | 'reason';
/** K4: trạm, hạng mục, số tiền > 0, người nhận, lý do bắt buộc; biển số tùy chọn. */
export function validateRequest(f: RequestInput): Errors<RequestField> {
  const e: Errors<RequestField> = {};
  if (!f.stationId) e.stationId = 'Chọn trạm xe.';
  if (!f.categoryId) e.categoryId = 'Chọn hạng mục chi.';
  if (!f.payee.trim()) e.payee = 'Nhập người nhận.';
  if (!positiveInt(f.amount)) e.amount = 'Số tiền phải là số nguyên lớn hơn 0.';
  if (!f.reason.trim()) e.reason = 'Nhập lý do đề nghị.';
  return e;
}

export type VoucherField = RequestField | 'voucherDate';
export function validateVoucher(f: VoucherInput): Errors<VoucherField> {
  const e: Errors<VoucherField> = validateRequest({ ...f, reason: 'x' });
  delete e.reason;
  if (!f.voucherDate) e.voucherDate = 'Chọn ngày chi.';
  return e;
}

/** Lý do bắt buộc khi từ chối / hủy yêu cầu / hủy phiếu / hủy dòng thanh toán (K5, K8, K12). */
export const validateReason = (reason: string): string | undefined => (reason.trim() ? undefined : 'Vui lòng nhập lý do.');

export type FuelField = 'logDate' | 'vehicleId' | 'distanceKm' | 'fuelLiters' | 'standardPer100' | 'fuelCost';
export function validateFuel(f: FuelInput): Errors<FuelField> {
  const e: Errors<FuelField> = {};
  if (!f.logDate) e.logDate = 'Chọn ngày.';
  if (!f.vehicleId) e.vehicleId = 'Chọn xe.';
  if (!positiveInt(f.distanceKm)) e.distanceKm = 'Quãng đường phải lớn hơn 0.';
  if (!(Number(f.fuelLiters.replace(',', '.')) > 0)) e.fuelLiters = 'Số lít phải lớn hơn 0.';
  if (!(Number(f.standardPer100.replace(',', '.')) > 0)) e.standardPer100 = 'Nhập định mức L/100km.';
  if (!Number.isInteger(parseMoney(f.fuelCost))) e.fuelCost = 'Nhập thành tiền (đồng).';
  return e;
}

export type AssetField = 'code' | 'name' | 'category' | 'originalValue' | 'usefulMonths' | 'inServiceDate';
export function validateAsset(f: AssetInput): Errors<AssetField> {
  const e: Errors<AssetField> = {};
  if (!f.code.trim()) e.code = 'Nhập mã tài sản.';
  if (!f.name.trim()) e.name = 'Nhập tên tài sản.';
  if (!f.category.trim()) e.category = 'Nhập loại tài sản.';
  if (!positiveInt(f.originalValue)) e.originalValue = 'Nguyên giá phải lớn hơn 0.';
  if (!positiveInt(f.usefulMonths)) e.usefulMonths = 'Số tháng khấu hao phải lớn hơn 0.';
  if (!f.inServiceDate) e.inServiceDate = 'Chọn ngày bắt đầu khấu hao.';
  return e;
}

export type DebtField = 'partnerName' | 'category' | 'totalAmount';
export function validateDebt(f: DebtInput): Errors<DebtField> {
  const e: Errors<DebtField> = {};
  if (!f.partnerName.trim()) e.partnerName = 'Nhập đối tác.';
  if (!f.category.trim()) e.category = 'Nhập hạng mục công nợ.';
  if (!positiveInt(f.totalAmount)) e.totalAmount = 'Tổng nợ phải lớn hơn 0.';
  return e;
}

/** Thanh toán công nợ: > 0 và không vượt số còn nợ (K12). */
export function validateDebtPayment(f: DebtPaymentInput, remaining: number): Errors<'paidAt' | 'amount'> {
  const e: Errors<'paidAt' | 'amount'> = {};
  if (!f.paidAt) e.paidAt = 'Chọn ngày.';
  const n = parseMoney(f.amount);
  if (!Number.isInteger(n) || n <= 0) e.amount = 'Số tiền phải lớn hơn 0.';
  else if (n > remaining) e.amount = 'Số tiền vượt quá số còn nợ.';
  return e;
}
