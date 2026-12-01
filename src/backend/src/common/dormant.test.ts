import { describe, expect, it } from 'vitest';
import { dormantSince, isDormant } from './dormant';

const DAY = 86_400_000;
const now = Date.parse('2026-12-01T00:00:00Z');
const u = (o: Partial<Parameters<typeof isDormant>[0]> = {}) => ({ is_root: false, last_login_at: null, reactivated_at: null, created_at: new Date(now - 100 * DAY), ...o });

describe('isDormant', () => {
  it('quá hạn tính từ lần đăng nhập gần nhất', () => {
    expect(isDormant(u({ last_login_at: new Date(now - 31 * DAY) }), 30, now)).toBe(true);
    expect(isDormant(u({ last_login_at: new Date(now - 29 * DAY) }), 30, now)).toBe(false);
  });
  it('chưa đăng nhập lần nào: tính từ ngày tạo', () => {
    expect(isDormant(u({ created_at: new Date(now - 31 * DAY) }), 30, now)).toBe(true);
    expect(isDormant(u({ created_at: new Date(now - 5 * DAY) }), 30, now)).toBe(false);
  });
  it('mở khóa gần đây thì tính lại từ lúc mở khóa', () => {
    const x = u({ last_login_at: new Date(now - 90 * DAY), reactivated_at: new Date(now - 2 * DAY) });
    expect(dormantSince(x).getTime()).toBe(now - 2 * DAY);
    expect(isDormant(x, 30, now)).toBe(false);
  });
  it('admin gốc và days = 0 không bao giờ bị khóa', () => {
    expect(isDormant(u({ is_root: true, last_login_at: new Date(now - 999 * DAY) }), 30, now)).toBe(false);
    expect(isDormant(u({ last_login_at: new Date(now - 999 * DAY) }), 0, now)).toBe(false);
  });
});
