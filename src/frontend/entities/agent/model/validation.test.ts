import { describe, expect, it } from 'vitest';
import { amountOwed, summarizeByAgent } from './lib';
import { cleanRate, debtStatusLabel, validateAdjustment, validateAgent, validatePayment, validatePeriod } from './validation';

describe('cleanRate (A3)', () => {
  it('rỗng = 0, làm tròn 2 số lẻ, nhận dấu phẩy', () => {
    expect(cleanRate('')).toBe(0);
    expect(cleanRate('8,555')).toBe(8.56);
    expect(cleanRate('100')).toBe(100);
  });
  it('ngoài 0..100 hoặc không phải số → null', () => {
    expect(cleanRate('-1')).toBeNull();
    expect(cleanRate('100.5')).toBeNull();
    expect(cleanRate('abc')).toBeNull();
  });
});

describe('validateAgent', () => {
  it('tên bắt buộc, hoa hồng hợp lệ', () => {
    expect(validateAgent({ name: ' ', phone: '', note: '', commissionRate: '' }).name).toBeDefined();
    expect(validateAgent({ name: 'A', phone: '', note: '', commissionRate: '101' }).commissionRate).toBeDefined();
    expect(validateAgent({ name: 'A', phone: '', note: '', commissionRate: '10' })).toEqual({});
  });
});

describe('validatePeriod (C13)', () => {
  const p = { name: 'T10', dateFrom: '2026-10-01', dateTo: '2026-10-15', note: '' };
  it('chỉ chốt kỳ đã qua', () => {
    expect(validatePeriod(p, '2026-10-31')).toEqual({});
    expect(validatePeriod(p, '2026-10-15').dateTo).toBeDefined();
    expect(validatePeriod({ ...p, dateTo: '2026-09-30' }, '2026-10-31').dateTo).toBeDefined();
  });
});

describe('công nợ (A7)', () => {
  it('nộp tiền: số nguyên dương, không vượt số còn lại', () => {
    expect(validatePayment(0, 100)).toHaveProperty('amount');
    expect(validatePayment(101, 100)).toHaveProperty('amount');
    expect(validatePayment(100, 100)).toEqual({});
  });
  it('điều chỉnh: khác 0, lý do bắt buộc, không thấp hơn số đã nộp', () => {
    expect(validateAdjustment(0, 'x', 100, 0).amount).toBeDefined();
    expect(validateAdjustment(-50, '', 100, 0).reason).toBeDefined();
    expect(validateAdjustment(-80, 'x', 100, 30).amount).toBeDefined();
    expect(validateAdjustment(-70, 'x', 100, 30)).toEqual({});
  });
  it('nhãn trạng thái suy từ số đã nộp', () => {
    expect(debtStatusLabel({ status: 'open', paidAmount: 0, remainingAmount: 10 })).toBe('Còn nợ');
    expect(debtStatusLabel({ status: 'open', paidAmount: 5, remainingAmount: 5 })).toBe('Đã nộp một phần');
    expect(debtStatusLabel({ status: 'settled', paidAmount: 10, remainingAmount: 0 })).toBe('Đã hoàn tất');
    expect(debtStatusLabel({ status: 'cancelled', paidAmount: 0, remainingAmount: 0 })).toBe('Đã hủy');
  });
});

describe('summarizeByAgent', () => {
  it('gộp theo đại lý; phải nộp = doanh thu − hoa hồng', () => {
    const row = (agentId: number, seatCount: number, revenueAmount: number, commissionAmount: number) => ({
      agentId,
      agentName: `A${agentId}`,
      tripId: seatCount,
      tripDate: '',
      departureTime: '',
      routeName: '',
      plate: '',
      seatCount,
      revenueAmount,
      commissionAmount,
    });
    const [a1, a2] = summarizeByAgent([row(1, 2, 400, 40), row(2, 1, 100, 0), row(1, 3, 600, 60)]);
    expect(a1).toMatchObject({ agentId: 1, tripCount: 2, seatCount: 5, revenueAmount: 1000, commissionAmount: 100 });
    expect(amountOwed(a1)).toBe(900);
    expect(a2.agentId).toBe(2);
  });
});
