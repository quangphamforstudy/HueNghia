import { describe, expect, it } from 'vitest';
import { inUseMessage, layoutSeatsError, normalizePlate, normalizeSeatCode, storedSeatCount, vehicleTypeError } from './transport-rules';

const seat = (seat_code: string, floor = 1, o: object = {}) => ({ seat_code, floor, label: null, is_hidden: false, ...o });
const type = { name: 'T', scope: 'line', is_passenger: true, is_cargo: false, seat_count: null, default_layout_id: 1 };

describe('chuẩn hoá', () => {
  it('biển số và mã ghế', () => {
    expect(normalizePlate(' 51b 123.45 ')).toBe('51B123.45');
    expect(normalizeSeatCode('  a  1 ')).toBe('a 1');
  });
});

describe('inUseMessage', () => {
  it('cắt còn 3 tên và thêm …', () => {
    expect(inUseMessage('ghế "A1"', 'đang nằm trong 4 sơ đồ', ['a', 'b', 'c', 'd'])).toBe('Không thể xóa ghế "A1": đang nằm trong 4 sơ đồ (a, b, c, …).');
    expect(inUseMessage('x', 'y', ['a'])).toBe('Không thể xóa x: y (a).');
  });
});

describe('layoutSeatsError', () => {
  it('rỗng / trùng mã / tầng 2 trong sơ đồ 1 tầng', () => {
    expect(layoutSeatsError([], false)).toMatch(/lớn hơn 0/);
    expect(layoutSeatsError([seat('A1'), seat('A1')], true)).toMatch(/hai lần/);
    expect(layoutSeatsError([seat('B1', 2)], false)).toMatch(/1 tầng/);
    expect(layoutSeatsError([seat('B1', 2)], true)).toBeNull();
  });
  it('trùng tên hiển thị: label thắng mã, không phân biệt hoa thường, ô ẩn bị bỏ qua', () => {
    expect(layoutSeatsError([seat('A1', 1, { label: 'Q' }), seat('A2', 1, { label: 'q' })], false)).toMatch(/trùng tên: q/);
    expect(layoutSeatsError([seat('A1'), seat('A2', 1, { label: 'A1' })], false)).toMatch(/trùng tên/);
    expect(layoutSeatsError([seat('A1'), seat('A2', 1, { label: 'A1', is_hidden: true })], false)).toBeNull();
  });
});

describe('vehicleTypeError / storedSeatCount', () => {
  it('các CHECK của ERD', () => {
    expect(vehicleTypeError(type)).toBeNull();
    expect(vehicleTypeError({ ...type, name: ' ' })).toMatch(/Tên/);
    expect(vehicleTypeError({ ...type, is_passenger: false })).toMatch(/phải chở/);
    expect(vehicleTypeError({ ...type, is_passenger: false, is_cargo: true })).toMatch(/không chở khách/);
    expect(vehicleTypeError({ ...type, is_passenger: false, is_cargo: true, default_layout_id: null })).toBeNull();
    expect(vehicleTypeError({ ...type, default_layout_id: null, seat_count: 20 })).toMatch(/sơ đồ/);
    expect(vehicleTypeError({ ...type, scope: 'shuttle', default_layout_id: null, seat_count: 0 })).toMatch(/từ 1/);
    expect(vehicleTypeError({ ...type, scope: 'shuttle', default_layout_id: null, seat_count: 16 })).toBeNull();
  });
  it('seat_count lưu xuống DB', () => {
    expect(storedSeatCount({ is_passenger: true, default_layout_id: 1, seat_count: 34 })).toBeNull();
    expect(storedSeatCount({ is_passenger: true, default_layout_id: null, seat_count: 16 })).toBe(16);
    expect(storedSeatCount({ is_passenger: false, default_layout_id: null, seat_count: 5 })).toBe(0);
  });
});
