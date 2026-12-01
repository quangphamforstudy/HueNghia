import { describe, expect, it } from 'vitest';
import { CANCEL_REASONS, dateList, fmtTime, packCancelReason, parseTime, directionChangeError, stationRegionError, templateCode, tripCode, tripStatus, tripWindow, unpackCancelReason, sortTripKeys, tripSinks } from './trip-rules';

describe('tripWindow', () => {
  const today = '2026-10-28';
  it('mặc định 30 ngày trước đến 90 ngày sau hôm nay', () => {
    expect(tripWindow(undefined, undefined, today, 366)).toEqual({ from: '2026-09-28', to: '2027-01-26' });
  });
  it('chỉ có một đầu: lấy tối đa max ngày', () => {
    expect(tripWindow('2027-03-01', undefined, today, 366)).toEqual({ from: '2027-03-01', to: '2028-02-29' });
    expect(tripWindow(undefined, '2026-12-31', today, 366)).toEqual({ from: '2025-12-31', to: '2026-12-31' });
  });
  it('truyền cả hai đầu thì giữ nguyên, gồm hai đầu', () => {
    expect(tripWindow('2026-11-01', '2026-11-01', today, 366)).toEqual({ from: '2026-11-01', to: '2026-11-01' });
  });
  it('sai định dạng, đảo ngược hoặc quá max → null', () => {
    expect(tripWindow('2026-02-30', undefined, today, 366)).toBeNull();
    expect(tripWindow(undefined, 'abc', today, 366)).toBeNull();
    expect(tripWindow('2026-11-02', '2026-11-01', today, 366)).toBeNull();
    expect(tripWindow('2026-01-01', '2027-12-31', today, 366)).toBeNull();
  });
});

describe('mã phơi', () => {
  it('suy từ id', () => {
    expect(tripCode(12)).toBe('PX00012');
    expect(templateCode(1)).toBe('PM001');
    expect(templateCode(1234)).toBe('PM1234');
  });
});

describe('lý do hủy', () => {
  it('đóng gói rồi tách lại được', () => {
    const l = CANCEL_REASONS[1].label;
    expect(unpackCancelReason(packCancelReason(l, null))).toEqual({ reasonId: 2, note: null });
    expect(unpackCancelReason(packCancelReason(l, 'khách đổi ngày: gộp'))).toEqual({ reasonId: 2, note: 'khách đổi ngày: gộp' });
    expect(unpackCancelReason('văn bản cũ')).toEqual({ reasonId: null, note: 'văn bản cũ' });
    expect(unpackCancelReason(null)).toEqual({ reasonId: null, note: null });
  });
});

describe('trạng thái', () => {
  it('suy từ phơi + manifest', () => {
    expect(tripStatus('open', null)).toBe('open');
    expect(tripStatus('open', 'DEPARTED')).toBe('departed');
    expect(tripStatus('open', 'REOPEN_CLOSED')).toBe('departed');
    expect(tripStatus('open', 'REOPEN')).toBe('reopened');
    expect(tripStatus('cancelled', null)).toBe('cancelled');
  });
});

describe('giờ và ngày', () => {
  it('giờ HH:MM', () => {
    expect(fmtTime(parseTime('07:30') as Date)).toBe('07:30:00');
    expect(parseTime('24:00')).toBeNull();
    expect(parseTime('7:30')).toBeNull();
  });
  it('dateList', () => {
    expect(dateList('2026-10-30', '2026-11-01', 10)).toEqual(['2026-10-30', '2026-10-31', '2026-11-01']);
    expect(dateList('2026-11-01', '2026-10-30', 10)).toBeNull();
    expect(dateList('2026-10-01', '2026-10-30', 10)).toBeNull();
    expect(dateList('x', '2026-10-30', 10)).toBeNull();
  });
});

describe('trạm theo tỉnh của hướng', () => {
  const ok = { dirFrom: 1, dirTo: 2, from: 1, to: 2, pickups: [1, 2] };
  it('hợp lệ / sai', () => {
    expect(stationRegionError(ok)).toBeNull();
    expect(stationRegionError({ ...ok, from: 2 })).toMatch(/Trạm đi/);
    expect(stationRegionError({ ...ok, to: 1 })).toMatch(/Trạm đến/);
    expect(stationRegionError({ ...ok, pickups: [3] })).toMatch(/nhận thêm/);
  });
});

describe('đổi hướng chỉ được chèn thêm tỉnh (hướng mới chứa hướng cũ)', () => {
  it('hợp lệ / sai', () => {
    expect(directionChangeError([1, 3], [1, 2, 3])).toBeNull(); // chen thêm tỉnh qua
    expect(directionChangeError([1, 3], [1, 3, 4])).toBeNull(); // nối dài điểm đến
    expect(directionChangeError([1, 2, 4], [1, 2, 3, 4])).toBeNull();
    expect(directionChangeError([1, 2, 4], [1, 2, 3])).toMatch(/chứa/); // đổi điểm đến
    expect(directionChangeError([1, 2, 4], [1, 4])).toMatch(/chứa/); // bỏ tỉnh qua
    expect(directionChangeError([1, 2, 4], [1, 5, 6])).toMatch(/chứa/); // đổi toàn bộ
    expect(directionChangeError([1, 3], [2, 3])).toMatch(/chứa/); // đổi tỉnh đi
    expect(directionChangeError([1, 3], [0, 1, 3])).toBeNull(); // chèn thêm tỉnh đi (BD-SG-AG chứa SG-AG)
    expect(directionChangeError([1, 3], [0, 1, 2, 3, 4])).toBeNull(); // chèn đầu + giữa + cuối
    expect(directionChangeError([1, 3], [3, 1])).toMatch(/chứa/); // đảo chiều
  });
});

describe('sortTripKeys (cùng thứ tự frontend sortTripsByDay)', () => {
  it('ngày mới nhất trước; trong ngày: còn bán theo giờ, rồi đã chạy / hủy / quá giờ 2 tiếng', () => {
    const now = new Date('2026-11-09T10:31:00+07:00').getTime();
    const t = (id: number, date: string, time: string, status: 'open' | 'departed' | 'reopened' | 'cancelled' = 'open') => ({ id, date, time, status });
    const list = [
      t(1, '2026-11-08', '21:00'), t(2, '2026-11-09', '08:30'), t(3, '2026-11-09', '07:00', 'departed'), t(4, '2026-11-09', '11:00'),
      t(5, '2026-11-10', '06:00'), t(6, '2026-11-09', '09:00', 'reopened'), t(7, '2026-11-09', '06:00', 'cancelled'), t(8, '2026-11-08', '05:00'),
    ];
    expect(sortTripKeys(list, now).map((x) => x.id)).toEqual([5, 6, 4, 7, 3, 2, 8, 1]);
  });
});

describe('tripSinks (Zone 1: phơi xuống cuối)', () => {
  const at = (hhmm: string) => new Date(`2026-11-09T${hhmm}:00+07:00`).getTime();
  const t = (time: string, status: 'open' | 'departed' | 'reopened' | 'cancelled' = 'open', date = '2026-11-09') => ({ id: 1, date, time, status });
  it('mốc 2 tiếng: đúng 2h chưa chìm, quá 2h 1 phút thì chìm', () => {
    expect(tripSinks(t('08:00'), at('09:59'))).toBe(false);
    expect(tripSinks(t('08:00'), at('10:00'))).toBe(false); // đúng 2h
    expect(tripSinks(t('08:00'), at('10:01'))).toBe(true);
  });
  it('phơi chưa tới giờ không chìm, kể cả khác ngày', () => {
    expect(tripSinks(t('23:59'), at('10:00'))).toBe(false);
    expect(tripSinks(t('06:00', 'open', '2026-11-10'), at('10:00'))).toBe(false);
    expect(tripSinks(t('06:00', 'open', '2026-11-08'), at('10:00'))).toBe(true); // hôm qua chưa chạy
  });
  it('đã khởi hành / đã hủy chìm bất kể giờ; Re-open không chìm', () => {
    expect(tripSinks(t('23:59', 'departed'), at('01:00'))).toBe(true);
    expect(tripSinks(t('23:59', 'cancelled'), at('01:00'))).toBe(true);
    expect(tripSinks(t('00:00', 'reopened'), at('20:00'))).toBe(false);
  });
});
