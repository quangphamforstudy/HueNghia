import { describe, expect, it } from 'vitest';
import { countsAsActivity, isBackgroundPoll } from './activity';

describe('isBackgroundPoll — khớp backend common/auth.test.ts', () => {
  it('request nền của trang', () => {
    expect(isBackgroundPoll('GET', '/booking/trips?date=2026-12-25')).toBe(true);
    expect(isBackgroundPoll('GET', '/booking/trips/12/seat-map')).toBe(true);
    expect(isBackgroundPoll('GET', '/events')).toBe(true);
    expect(isBackgroundPoll('GET', '/trips/5/events')).toBe(true);
    expect(isBackgroundPoll('GET', '/transship/notices')).toBe(true);
    expect(isBackgroundPoll('POST', '/booking/trips/12/holds')).toBe(true);
  });
  it('thao tác thật không phải nền', () => {
    expect(isBackgroundPoll('POST', '/booking/tickets/sell')).toBe(false);
    expect(isBackgroundPoll('GET', '/booking/history')).toBe(false);
    expect(isBackgroundPoll('GET', '/auth/session')).toBe(false);
    expect(isBackgroundPoll('DELETE', '/booking/trips/12/holds')).toBe(false);
    expect(isBackgroundPoll('GET', '/booking/trips/12/tickets/3')).toBe(false);
  });
});

describe('countsAsActivity', () => {
  it('request công khai / kiểm tra máy chủ không làm mới phiên', () => {
    expect(countsAsActivity('GET', '/health')).toBe(false);
    expect(countsAsActivity('GET', '/public/site')).toBe(false);
    expect(countsAsActivity('POST', '/public/bookings')).toBe(false);
    expect(countsAsActivity('POST', '/auth/login')).toBe(false);
  });
  it('request đã đăng nhập thì có, trừ request nền', () => {
    expect(countsAsActivity('GET', '/auth/session')).toBe(true);
    expect(countsAsActivity('GET', '/admin/employees?limit=15')).toBe(true);
    expect(countsAsActivity('PATCH', '/admin/employees/3')).toBe(true);
    expect(countsAsActivity('GET', '/events')).toBe(false);
  });
});
