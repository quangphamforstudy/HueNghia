import { describe, expect, it } from 'vitest';
import { formatCountdown, idleState, SAFETY_MS, WARN_BEFORE_MS } from './idle';

const MIN = 60_000;

describe('idleState', () => {
  it('vừa thao tác → chưa báo, còn gần đủ thời gian (trừ mốc an toàn)', () => {
    const s = idleState(1_000_000, 1_000_000, 30);
    expect(s.warn).toBe(false);
    expect(s.remainingMs).toBe(30 * MIN - SAFETY_MS);
  });
  it('báo khi còn ≤ 5 phút (tính cả mốc an toàn)', () => {
    const last = 0;
    const atWarn = 30 * MIN - SAFETY_MS - WARN_BEFORE_MS;
    expect(idleState(atWarn - 1, last, 30).warn).toBe(false);
    expect(idleState(atWarn, last, 30).warn).toBe(true);
  });
  it('quá hạn → remaining âm, vẫn báo', () => {
    const s = idleState(40 * MIN, 0, 30);
    expect(s.remainingMs).toBeLessThan(0);
    expect(s.warn).toBe(true);
  });
  it('theo số phút cấu hình', () => {
    expect(idleState(10 * MIN, 0, 15).warn).toBe(true);
    expect(idleState(10 * MIN, 0, 60).warn).toBe(false);
  });
});

describe('formatCountdown', () => {
  it('định dạng phút:giây, không âm', () => {
    expect(formatCountdown(4 * MIN + 5_000)).toBe('4:05');
    expect(formatCountdown(9_000)).toBe('0:09');
    expect(formatCountdown(-5_000)).toBe('0:00');
    expect(formatCountdown(500)).toBe('0:01');
  });
});
