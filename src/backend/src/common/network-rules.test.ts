import { describe, expect, it } from 'vitest';
import { copyLabel, directionError, normalizeAbbr, regionCode, routeStationsError, shortList, stationCode, stopCode } from './network-rules';

describe('mã tự sinh', () => {
  it('tỉnh, trạm, điểm dừng', () => {
    expect(regionCode('Sài Gòn', [])).toBe('SG');
    expect(regionCode('Sóc Giang', ['SG'])).toBe('SG2');
    expect(regionCode('Đồng Nai', [])).toBe('DN');
    expect(stationCode('SG', [])).toBe('SG01');
    expect(stationCode('SG', ['SG01', 'SG02', 'SG07'])).toBe('SG08');
    expect(stopCode([])).toBe('D001');
    expect(stopCode(['D001', 'D009'])).toBe('D010');
  });
  it('mã tuyến và tên bản sao', () => {
    expect(normalizeAbbr(' sg-lx ')).toBe('SG-LX');
    expect(normalizeAbbr('Đà Nẵng')).toBe('DANANG');
    expect(normalizeAbbr('  ')).toBeNull();
    expect(copyLabel('A', ['A'])).toBe('A (Copy)');
    expect(copyLabel('A', ['A', 'a (copy)'])).toBe('A (Copy 2)');
    expect(shortList(['a', 'b', 'c', 'd'])).toBe('a, b, c, …');
  });
});

describe('hướng và tuyến', () => {
  it('hướng', () => {
    expect(directionError(1, [2], 3)).toBeNull();
    expect(directionError(1, [], 1)).not.toBeNull();
    expect(directionError(1, [1], 3)).not.toBeNull();
    expect(directionError(1, [2, 2], 3)).not.toBeNull();
  });
  it('trạm của tuyến', () => {
    const region = new Map([[10, 1], [11, 1], [20, 2], [30, 3]]);
    const path = [1, 2, 3];
    expect(routeStationsError({ from: [10, 11], to: [30], pickup: [20] }, path, region)).toBeNull();
    expect(routeStationsError({ from: [], to: [30], pickup: [] }, path, region)).toBe('Chọn trạm đi.');
    expect(routeStationsError({ from: [10], to: [30, 20], pickup: [] }, path, region)).toBe('Chọn đúng 1 trạm đến.');
    expect(routeStationsError({ from: [99], to: [30], pickup: [] }, path, region)).toBe('Trạm không tồn tại.');
    expect(routeStationsError({ from: [20], to: [30], pickup: [] }, path, region)).toBe('Trạm đi phải thuộc tỉnh đi của hướng.');
    expect(routeStationsError({ from: [10], to: [20], pickup: [] }, path, region)).toBe('Trạm đến phải thuộc tỉnh đến của hướng.');
    expect(routeStationsError({ from: [10], to: [30], pickup: [20] }, [1, 3], region)).toBe('Trạm nhận thêm phải nằm trên lộ trình của hướng.');
  });
});
