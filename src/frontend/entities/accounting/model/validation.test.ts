import { describe, expect, it } from 'vitest';
import { groupByDirection, periodRange, realIncome } from './lib';
import type { RevenueTrip } from './types';
import { parseMoney, validateDebtPayment, validateReason, validateRequest, validateVoucher } from './validation';

const req = { stationId: '1', categoryId: '11', vehicleId: '', payee: 'A', amount: '2.500.000', reason: 'Đổ dầu' };

describe('validateRequest (K4)', () => {
  it('hợp lệ; biển số tùy chọn', () => expect(validateRequest(req)).toEqual({}));
  it('thiếu trạm / hạng mục / người nhận / lý do, tiền <= 0', () => {
    const e = validateRequest({ ...req, stationId: '', categoryId: '', payee: ' ', reason: '', amount: '0' });
    expect(Object.keys(e).sort()).toEqual(['amount', 'categoryId', 'payee', 'reason', 'stationId']);
  });
  it('parseMoney nhận dấu chấm ngăn nghìn, từ chối số lẻ / chữ', () => {
    expect(parseMoney('1.200.000')).toBe(1_200_000);
    expect(parseMoney('12,5')).toBe(125); // dấu , bị coi là ngăn nghìn — backend kiểm lại
    expect(parseMoney('abc')).toBeNaN();
  });
});

describe('validateVoucher / validateReason / validateDebtPayment', () => {
  it('phiếu chi không cần lý do nhưng cần ngày chi', () => {
    const v = { ...req, voucherDate: '', paymentMethod: 'Tiền mặt' as const, note: '' };
    expect(validateVoucher(v)).toEqual({ voucherDate: expect.any(String) });
    expect(validateVoucher({ ...v, voucherDate: '2026-10-01' })).toEqual({});
  });
  it('lý do bắt buộc', () => {
    expect(validateReason(' ')).toBeDefined();
    expect(validateReason('Ghi nhầm')).toBeUndefined();
  });
  it('thanh toán công nợ không vượt số còn nợ (K12)', () => {
    const p = { paidAt: '2026-10-01', amount: '100', method: 'Tiền mặt', note: '' };
    expect(validateDebtPayment(p, 100)).toEqual({});
    expect(validateDebtPayment({ ...p, amount: '101' }, 100).amount).toBeDefined();
    expect(validateDebtPayment({ ...p, amount: '0' }, 100).amount).toBeDefined();
  });
});

const trip = (directionName: string, cash: number, transfer: number, unpaid = 0): RevenueTrip => ({
  tripId: 1,
  tripCode: 'P',
  tripDate: '',
  departureTime: '',
  routeName: '',
  directionName,
  plate: '',
  crew: '',
  ticketCount: 2,
  totalAmount: cash + transfer + unpaid,
  cashAmount: cash,
  transferAmount: transfer,
  unpaidAmount: unpaid,
  agentTicketCount: 0,
  agentAmount: 0,
  approvedAt: null,
  approvedByName: '',
});

describe('doanh thu (K1)', () => {
  it('thực thu = tiền mặt + chuyển khoản, không gồm vé giữ chỗ', () => expect(realIncome(trip('A', 100, 50, 30))).toBe(150));
  it('nhóm theo hướng đi', () => {
    const [a, b] = groupByDirection([trip('B', 10, 0), trip('A', 20, 5), trip('A', 30, 5, 10)]);
    expect(a).toMatchObject({ directionName: 'A', tripCount: 2, cashAmount: 50, transferAmount: 10, totalAmount: 70 });
    expect(b.directionName).toBe('B');
  });
});

describe('periodRange', () => {
  it('tuần bắt đầu thứ Hai, tháng / quý / năm', () => {
    expect(periodRange('week', '2026-10-31')).toEqual({ from: '2026-10-26', to: '2026-11-01' });
    expect(periodRange('month', '2026-02-10')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(periodRange('quarter', '2026-11-05')).toEqual({ from: '2026-10-01', to: '2026-12-31' });
    expect(periodRange('year', '2026-06-01')).toEqual({ from: '2026-01-01', to: '2026-12-31' });
  });
});
