import { describe, expect, it } from 'vitest';
import { idleTimeoutMs, isBackgroundPoll } from './auth';

describe('isBackgroundPoll', () => {
  it('request nền của trang không tính là thao tác', () => {
    expect(isBackgroundPoll('GET', '/api/booking/trips?date=2026-12-25')).toBe(true);
    expect(isBackgroundPoll('GET', '/api/booking/trips/12/seat-map')).toBe(true);
    expect(isBackgroundPoll('GET', '/api/events')).toBe(true);
    expect(isBackgroundPoll('GET', '/api/transship/notices')).toBe(true);
    expect(isBackgroundPoll('POST', '/api/booking/trips/12/holds')).toBe(true);
  });
  it('thao tác thật của người dùng vẫn làm mới phiên', () => {
    expect(isBackgroundPoll('POST', '/api/booking/tickets/sell')).toBe(false);
    expect(isBackgroundPoll('GET', '/api/booking/history')).toBe(false);
    expect(isBackgroundPoll('GET', '/api/auth/session')).toBe(false);
    expect(isBackgroundPoll('DELETE', '/api/booking/trips/12/holds')).toBe(false);
    expect(isBackgroundPoll('GET', '/api/booking/trips/12/tickets/3')).toBe(false);
  });
  it('mặc định 30 phút không thao tác (ERD idle_timeout_minutes)', () => {
    delete process.env.IDLE_TIMEOUT_MINUTES;
    expect(idleTimeoutMs()).toBe(30 * 60_000);
  });
});
