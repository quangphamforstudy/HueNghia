import { describe, expect, it } from 'vitest';
import {
  arriveAt,
  filterTrips,
  formatDuration,
  groupByFloor,
  isBookableDate,
  isValidPhone,
  MAX_SEATS_PER_BOOKING,
  normalizePhone,
  NO_TRIP_FILTER,
  paramsToSearch,
  searchToParams,
  toggleSeat,
  validatePassenger,
  vehicleTypesOf,
} from './lib';
import type { SeatCell, TripOffer } from './types';

const trip = (id: number, departTime: string, price: number, vehicleType: string): TripOffer => ({
  id,
  departTime,
  durationMin: 360,
  vehicleType,
  amenities: [],
  price,
  seatsEmpty: 10,
  seatsTotal: 24,
  fromStation: 'A',
  toStation: 'B',
});

describe('thời lượng / giờ đến', () => {
  it('định dạng thời lượng', () => {
    expect(formatDuration(360)).toBe('6h');
    expect(formatDuration(330)).toBe('5h30');
    expect(formatDuration(45)).toBe('45 phút');
    expect(formatDuration(null)).toBe('');
  });
  it('giờ đến, sang ngày hôm sau', () => {
    expect(arriveAt('07:00', 360)).toEqual({ time: '13:00', nextDay: false });
    expect(arriveAt('21:00', 390)).toEqual({ time: '03:30', nextDay: true });
    expect(arriveAt('21:00', null)).toBeNull();
  });
});

describe('lọc chuyến', () => {
  const list = [trip(1, '05:30', 180_000, 'Ghế ngồi'), trip(2, '07:00', 250_000, 'Giường nằm'), trip(3, '19:00', 300_000, 'Limousine')];
  it('không lọc thì giữ nguyên', () => expect(filterTrips(list, NO_TRIP_FILTER)).toHaveLength(3));
  it('theo giá', () => {
    expect(filterTrips(list, { ...NO_TRIP_FILTER, price: 'p1' }).map((t) => t.id)).toEqual([1]);
    expect(filterTrips(list, { ...NO_TRIP_FILTER, price: 'p2' }).map((t) => t.id)).toEqual([2]);
    expect(filterTrips(list, { ...NO_TRIP_FILTER, price: 'p3' }).map((t) => t.id)).toEqual([3]);
  });
  it('theo khung giờ [từ, đến)', () => {
    expect(filterTrips(list, { ...NO_TRIP_FILTER, hour: 'h1' }).map((t) => t.id)).toEqual([1]);
    expect(filterTrips(list, { ...NO_TRIP_FILTER, hour: 'h2' }).map((t) => t.id)).toEqual([2]);
    expect(filterTrips(list, { ...NO_TRIP_FILTER, hour: 'h4' }).map((t) => t.id)).toEqual([3]);
  });
  it('theo loại xe, kết hợp nhiều bộ lọc', () => {
    expect(filterTrips(list, { ...NO_TRIP_FILTER, vehicleType: 'Limousine' }).map((t) => t.id)).toEqual([3]);
    expect(filterTrips(list, { price: 'p1', vehicleType: 'Limousine', hour: '' })).toEqual([]);
    expect(vehicleTypesOf(list)).toEqual(['Ghế ngồi', 'Giường nằm', 'Limousine']);
  });
});

describe('sơ đồ ghế', () => {
  const seat = (code: string, floor: SeatCell['floor']): SeatCell => ({ code, floor, taken: false, price: 1 });
  it('gom theo tầng, gộp ghế phụ', () => {
    const g = groupByFloor([seat('B1', 'up'), seat('A1', 'down'), seat('E1', 'extra'), seat('S1', 'sub')]);
    expect(g.map((x) => x.label)).toEqual(['Tầng dưới', 'Tầng trên', 'Ghế phụ']);
    expect(g[2].seats.map((s) => s.code)).toEqual(['E1', 'S1']);
  });
  it('chọn / bỏ ghế và chặn quá giới hạn', () => {
    expect(toggleSeat(['A1'], 'A2')).toEqual(['A1', 'A2']);
    expect(toggleSeat(['A1', 'A2'], 'A1')).toEqual(['A2']);
    const full = Array.from({ length: MAX_SEATS_PER_BOOKING }, (_, i) => `A${i + 1}`);
    expect(toggleSeat(full, 'B1')).toEqual(full);
  });
});

describe('điều kiện tìm <-> URL', () => {
  it('đi và về nguyên vẹn', () => {
    const s = { fromRegionId: 1, toRegionId: 2, date: '2026-12-05' };
    expect(paramsToSearch(searchToParams(s))).toEqual(s);
  });
  it('thiếu / sai / cùng tỉnh → null', () => {
    expect(paramsToSearch(new URLSearchParams(''))).toBeNull();
    expect(paramsToSearch(new URLSearchParams('di=1&den=1&ngay=2026-12-05'))).toBeNull();
    expect(paramsToSearch(new URLSearchParams('di=1&den=2&ngay=05/12/2026'))).toBeNull();
  });
});

describe('thông tin hành khách', () => {
  it('chuẩn hoá SĐT', () => {
    expect(normalizePhone('0912 345 678')).toBe('0912345678');
    expect(normalizePhone('+84 912 345 678')).toBe('0912345678');
    expect(normalizePhone('84912345678')).toBe('0912345678');
    expect(isValidPhone('0912345678')).toBe(true);
    expect(isValidPhone('12345')).toBe(false);
  });
  it('kiểm tên / SĐT / email', () => {
    expect(validatePassenger({ name: '', phone: '', email: '', note: '' })).toEqual({ name: 'Vui lòng nhập họ và tên.', phone: 'Vui lòng nhập số điện thoại.' });
    expect(validatePassenger({ name: 'A', phone: '0912345678', email: 'sai', note: '' }).email).toBeTruthy();
    expect(validatePassenger({ name: 'A', phone: '0912345678', email: '', note: '' })).toEqual({});
  });
  it('ngày đi không ở quá khứ', () => {
    expect(isBookableDate('2026-12-01', '2026-12-01')).toBe(true);
    expect(isBookableDate('2026-11-30', '2026-12-01')).toBe(false);
    expect(isBookableDate('', '2026-12-01')).toBe(false);
  });
});
