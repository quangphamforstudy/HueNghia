import { describe, expect, it } from 'vitest';
import { splitByMethod } from './booking-rules';
import {
  actualError, advanceDelta, advanceGivenError, advanceReturnError, categoryOf, combineTotals, diffOf, emptyTotals, expensesError, isZeroTotals, payableOf, pendingReason, sumTotals, tripLabelOf,
} from './closing-rules';

describe('Kết phơi: số liệu', () => {
  it('phần chênh = tổng hiện tại − tổng các phần; các phần cộng lại luôn ra tổng (P3)', () => {
    const a = { ...emptyTotals(), ticket_count: 10, total_amount: 2_000_000, paid_amount: 1_600_000, unpaid_amount: 400_000, cash_amount: 1_600_000 };
    const now = { ...emptyTotals(), ticket_count: 10, total_amount: 2_000_000, paid_amount: 2_000_000, cash_amount: 2_000_000 };
    const delta = combineTotals(now, a, -1);
    expect(delta).toMatchObject({ ticket_count: 0, paid_amount: 400_000, unpaid_amount: -400_000, cash_amount: 400_000 });
    expect(sumTotals([a, delta])).toEqual(now);
    expect(isZeroTotals(combineTotals(now, now, -1))).toBe(true);
  });
  it('mỗi vé vào đúng một nhóm: đại lý → rước đường → miễn phí → mệnh giá', () => {
    expect(categoryOf({ agent: true, guest_type: 'Rước đường', unit_price: 0 })).toBe('AGENT');
    expect(categoryOf({ agent: false, guest_type: 'Rước đường', unit_price: 0 })).toBe('ROADSIDE');
    expect(categoryOf({ agent: false, guest_type: 'Khách trạm', unit_price: 0 })).toBe('FREE');
    expect(categoryOf({ agent: false, guest_type: 'Khách trạm', unit_price: 280_000 })).toBe('FARE');
  });
  it('nhãn phơi', () => expect(tripLabelOf('09:00:00', 'Sài Gòn - Long Xuyên')).toBe('09:00 - Sài Gòn - Long Xuyên'));
});

describe('Tiền ứng (P4, O3)', () => {
  it('tiền ứng đã đưa: số nguyên ≥ 0, bội số 1.000đ', () => {
    expect(advanceGivenError(0)).toBeNull();
    expect(advanceGivenError(500_000)).toBeNull();
    expect(advanceGivenError(-1000)).not.toBeNull();
    expect(advanceGivenError(1500)).not.toBeNull();
    expect(advanceGivenError(1.5)).not.toBeNull();
  });
  it('nhận lại: 0..đã ứng, trả thiếu bắt buộc lý do', () => {
    expect(advanceReturnError(500_000, 500_000, '')).toBeNull();
    expect(advanceReturnError(300_000, 500_000, 'Xăng')).toBeNull();
    expect(advanceReturnError(300_000, 500_000, '  ')).toMatch(/lý do/);
    expect(advanceReturnError(600_000, 500_000, 'x')).toMatch(/0 đến/);
    expect(advanceReturnError(-1, 500_000, 'x')).not.toBeNull();
    expect(advanceReturnError(0, 500_000, 'Tài xế tiêu hết')).toBeNull();
  });
  it('phần chênh tiền ứng: trừ nền revision 1 (trước mốc) và số đã đếm; có thể âm', () => {
    expect(advanceDelta(500_000, 0, 0)).toBe(500_000);
    expect(advanceDelta(300_000, 0, 500_000)).toBe(-200_000);
    expect(advanceDelta(500_000, 500_000, 0)).toBe(0);
    expect(advanceDelta(700_000, 500_000, 0)).toBe(200_000);
    expect(advanceDelta(0, 0, 500_000)).toBe(-500_000);
  });
});

describe('Kết ca: đối soát (S6, S8)', () => {
  it('payable và diff', () => {
    const payable = payableOf({ cash: 2_000_000, transfer: 500_000, expense: 100_000, given: 500_000, returned: 300_000 });
    expect(payable).toBe(2_200_000);
    expect(diffOf(1_700_000, 500_000, payable)).toBe(0);
    expect(diffOf(1_700_000, 400_000, payable)).toBe(-100_000);
    expect(payableOf({ cash: -100_000, transfer: 0, expense: 0, given: 0, returned: 0 })).toBe(-100_000);
    // Ứng xe tính thành dòng chi: expense đã gồm 500k, cộng lại advanceExpense để số phải nộp không đổi.
    expect(payableOf({ cash: 2_000_000, transfer: 0, expense: 600_000, given: 500_000, returned: 0, advanceExpense: 500_000 })).toBe(payableOf({ cash: 2_000_000, transfer: 0, expense: 100_000, given: 500_000, returned: 0 }));
  });
  it('tiền thực tế: bội số 1.000đ, được âm', () => {
    expect(actualError(0)).toBeNull();
    expect(actualError(-250_000)).toBeNull();
    expect(actualError(1500)).not.toBeNull();
    expect(actualError('1000')).not.toBeNull();
  });
  it('dòng chi: lý do + số tiền > 0 bội số 1.000đ', () => {
    expect(expensesError([{ reason: 'Xăng', amount: 50_000 }])).toBeNull();
    expect(expensesError([{ reason: ' ', amount: 50_000 }])).toMatch(/Dòng chi 1/);
    expect(expensesError([{ reason: 'a', amount: 50_000 }, { reason: 'b', amount: 0 }])).toMatch(/Dòng chi 2/);
    expect(expensesError([{ reason: 'a', amount: 1500 }])).not.toBeNull();
  });
  it('kết thay chỉ cho tài khoản khóa / nhân viên nghỉ việc (S13)', () => {
    expect(pendingReason({ is_active: true, status_code: 'working', locks_account: false })).toBeNull();
    expect(pendingReason({ is_active: false, status_code: 'working', locks_account: false })).toBe('locked');
    expect(pendingReason({ is_active: true, status_code: 'suspended', locks_account: true })).toBe('locked');
    expect(pendingReason({ is_active: true, status_code: 'left', locks_account: true })).toBe('resigned');
  });
});

describe('Tiền đi theo vé: chia theo phương thức (P3)', () => {
  const pay = (kind: string, amount: number, method: string | null) => ({ kind, amount, method });
  it('một phương thức → cả số tiền', () => {
    expect(splitByMethod([pay('payment', 200_000, 'Chuyển khoản')], 100_000)).toEqual([{ method: 'Chuyển khoản', amount: 100_000 }]);
  });
  it('thu cả hai phương thức → chia theo tỷ lệ, tổng giữ nguyên, dư ở phương thức lớn', () => {
    const parts = splitByMethod([pay('deposit', 100_000, 'Tiền mặt'), pay('payment', 300_000, 'Chuyển khoản')], 100_000);
    expect(parts.reduce((s, p) => s + p.amount, 0)).toBe(100_000);
    expect(parts.find((p) => p.method === 'Chuyển khoản')?.amount).toBe(75_000);
    expect(parts.find((p) => p.method === 'Tiền mặt')?.amount).toBe(25_000);
  });
  it('trừ hoàn / chuyển ra khi tính tỷ lệ; không có dữ liệu → Tiền mặt', () => {
    expect(splitByMethod([pay('payment', 200_000, 'Tiền mặt'), pay('refund', 200_000, 'Tiền mặt'), pay('payment', 100_000, 'Chuyển khoản')], 50_000)).toEqual([{ method: 'Chuyển khoản', amount: 50_000 }]);
    expect(splitByMethod([], 50_000)).toEqual([{ method: 'Tiền mặt', amount: 50_000 }]);
    expect(splitByMethod([pay('transfer_in', 90_000, null)], 30_000)).toEqual([{ method: 'Tiền mặt', amount: 30_000 }]);
  });
  it('số lẻ: không mất đồng nào', () => {
    const parts = splitByMethod([pay('deposit', 1000, 'Tiền mặt'), pay('payment', 2000, 'Chuyển khoản')], 1000);
    expect(parts.reduce((s, p) => s + p.amount, 0)).toBe(1000);
  });
});

import { normalizeLegacyShift, shiftVisibility } from './closing-rules';

describe('S1: mục hiện theo khóa', () => {
  const has = (...k: string[]) => ({ all: false, has: (x: string) => k.includes(x) });
  const none = { money: 0, sold: 0, booked: 0, advance: 0 };
  it('sell_ticket gồm đặt vé; book_ticket chỉ đặt + cọc mặt; assign_depart_reopen chỉ tiền ứng', () => {
    expect(shiftVisibility(has('sell_ticket'), none).visible).toEqual({ money: true, sold: true, booked: true, advance: false, expense: true });
    expect(shiftVisibility(has('book_ticket'), none).visible).toEqual({ money: true, sold: false, booked: true, advance: false, expense: true });
    expect(shiftVisibility(has('assign_depart_reopen'), none).visible).toEqual({ money: false, sold: false, booked: false, advance: true, expense: true });
  });
  it('không khóa: chỉ Chi; có dòng chưa đếm thì mục đó vẫn hiện + được kết', () => {
    const r0 = shiftVisibility(has(), none);
    expect(r0.canClose).toBe(false);
    expect(r0.visible).toEqual({ money: false, sold: false, booked: false, advance: false, expense: true });
    const r1 = shiftVisibility(has(), { ...none, money: 2, sold: 1 });
    expect(r1.canClose).toBe(true);
    expect(r1.visible.sold && r1.visible.money && !r1.visible.advance).toBe(true);
    expect(shiftVisibility(has('freeze_trip'), none).canClose).toBe(false);
    expect(shiftVisibility({ all: true, has: () => false }, none).visible.advance).toBe(true);
  });
});

describe('S12: migrate bản ghi kết ca cũ', () => {
  it('lấy nguyên số cũ, chi chỉ amount > 0, thiếu lý do → mặc định', () => {
    const r = normalizeLegacyShift({
      staffId: 'NV001', time: '2026-10-20T10:00:00Z', cashAmount: 1_000_000, transferAmount: 500000, actualCash: 990000, actualTransfer: 500000, diffAmount: -10000,
      chiItems: [{ reason: '', amount: 50000, approver: 'A' }, { reason: 'x', amount: 0 }, { reason: 'Nước', amount: '30000' }], note: ' ghi ',
    });
    expect(r).toMatchObject({ staffId: 'NV001', cash: 1_000_000, transfer: 500000, actualCash: 990000, diff: -10000, note: 'ghi' });
    expect((r as { expenses: unknown[] }).expenses).toEqual([{ reason: 'Không ghi lý do', amount: 50000, approver: 'A' }, { reason: 'Nước', amount: 30000, approver: null }]);
  });
  it('time là mili giây; thiếu staffId / time sai → chuỗi lỗi', () => {
    expect((normalizeLegacyShift({ staffId: 'a', time: 1_760_000_000_000 }) as { closedAt: Date }).closedAt.getTime()).toBe(1_760_000_000_000);
    expect(typeof normalizeLegacyShift({ time: '2026-01-01' })).toBe('string');
    expect(typeof normalizeLegacyShift({ staffId: 'a', time: 'xx' })).toBe('string');
    expect(typeof normalizeLegacyShift(null)).toBe('string');
  });
});
