import { describe, expect, it } from 'vitest';
import { ACCOUNT_STATUS_LABEL, MAX_REASON_LENGTH, reasonError } from './lib';
import { ACCOUNT_STATUSES } from './types';

describe('tài khoản khách (admin)', () => {
  it('mọi trạng thái đều có nhãn', () => {
    for (const s of ACCOUNT_STATUSES) expect(ACCOUNT_STATUS_LABEL[s]).not.toBe('');
  });
  it('reasonError: bắt buộc, giới hạn độ dài', () => {
    expect(reasonError('  ')).toBe('Nhập lý do.');
    expect(reasonError('Khách báo mất số')).toBe('');
    expect(reasonError('x'.repeat(MAX_REASON_LENGTH + 1))).toMatch(/tối đa/);
  });
});
