import { describe, expect, it } from 'vitest';
import { eventSummary, formatDuration } from './lib';
import type { AuthEvent } from './types';

const ev = (o: Partial<AuthEvent>): AuthEvent => ({
  id: '1',
  occurredAt: 0,
  username: 'a',
  eventType: 'login_failed',
  deviceLabel: '',
  ip: '',
  userAgent: '',
  reason: '',
  failedCount: null,
  locked: false,
  byName: '',
  ...o,
});

describe('formatDuration', () => {
  it('dưới 1 phút, phút, giờ, ngày', () => {
    expect(formatDuration(0, 30_000)).toBe('dưới 1 phút');
    expect(formatDuration(0, 12 * 60_000)).toBe('12 phút');
    expect(formatDuration(0, 125 * 60_000)).toBe('2 giờ 5 phút');
    expect(formatDuration(0, 1500 * 60_000)).toBe('1 ngày 1 giờ');
  });
  it('không âm khi giờ kết thúc lệch', () => expect(formatDuration(5000, 0)).toBe('dưới 1 phút'));
});

describe('eventSummary', () => {
  it('đăng nhập sai kèm số lần và trạng thái khóa', () => {
    expect(eventSummary(ev({ failedCount: 3 }))).toContain('lần 3');
    expect(eventSummary(ev({ failedCount: 5, locked: true }))).toContain('bị khóa');
  });
  it('bị chặn dịch lý do đã biết, giữ nguyên lý do lạ', () => {
    expect(eventSummary(ev({ eventType: 'login_blocked', reason: 'session_active_other_device' }))).toContain('thiết bị khác');
    expect(eventSummary(ev({ eventType: 'login_blocked', reason: 'khac_la' }))).toBe('khac_la');
  });
  it('mở khóa / mở chặn nêu người thao tác', () => {
    expect(eventSummary(ev({ eventType: 'account_unlocked', byName: 'Admin' }))).toBe('Admin mở khóa');
    expect(eventSummary(ev({ eventType: 'account_unlocked', reason: 'root_auto_unlock' }))).toContain('Admin gốc');
    expect(eventSummary(ev({ eventType: 'device_unblocked', byName: 'Admin' }))).toBe('Admin mở chặn thiết bị');
  });
});
