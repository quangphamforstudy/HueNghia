import { describe, expect, it } from 'vitest';
import { dispositionLabel, needsAttention, orderStatusLabel, ORDER_STATUS, refundStatusLabel } from './lib';
import { ORDER_STATUSES } from './types';

describe('trạng thái đơn thanh toán online', () => {
  it('mọi trạng thái backend có nhãn và màu', () => {
    for (const s of ORDER_STATUSES) {
      expect(ORDER_STATUS[s].label).not.toBe('');
      expect(orderStatusLabel(s)).toBe(ORDER_STATUS[s].label);
    }
  });
  it('trạng thái lạ hiện nguyên mã, rỗng hiện gạch', () => {
    expect(orderStatusLabel('abc')).toBe('abc');
    expect(orderStatusLabel('')).toBe('—');
  });
  it('chỉ "cần hoàn tiền" là cần chú ý', () => {
    expect(ORDER_STATUSES.filter(needsAttention)).toEqual(['needs_refund']);
  });
  it('nhãn thu trùng / thu muộn / hoàn tiền', () => {
    expect(dispositionLabel('late_payment')).toContain('muộn');
    expect(dispositionLabel('applied_to_order')).toBe('Đã ghi nhận cho đơn');
    expect(refundStatusLabel('needs_reconciliation')).toContain('đối soát');
  });
});
