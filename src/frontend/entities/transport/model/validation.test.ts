import { describe, expect, it } from 'vitest';
import type { SeatLayoutInput, VehicleInput, VehicleTypeInput } from './types';
import { amenitiesToText, bookableSeatCount, buildLayoutSeats, colsFor, normalizePlate, naturalCompare, parseAmenities, readSeatNaming, typeSeatCount, usableLayout } from './lib';
import { validateSeatLayout, validateSeatNaming, validateVehicle, validateVehicleType } from './validation';

const type: VehicleTypeInput = {
  name: 'Limousine 11 chỗ',
  description: 'Xe 11 chỗ',
  scope: 'line',
  isPassenger: true,
  isCargo: false,
  seatCount: 11,
  defaultLayoutId: 6,
  amenities: [],
  isActive: true,
};

describe('validateVehicleType', () => {
  it('hợp lệ → không lỗi', () => expect(validateVehicleType(type)).toEqual({}));
  it('phải chở khách hoặc chở hàng (CHECK is_passenger OR is_cargo)', () => {
    expect(validateVehicleType({ ...type, isPassenger: false, isCargo: false }).kind).toBeDefined();
    expect(validateVehicleType({ ...type, isPassenger: false, isCargo: true })).toEqual({});
  });
  it('xe tuyến chở khách bắt buộc chọn sơ đồ ghế; trung chuyển và chở hàng thì không', () => {
    expect(validateVehicleType({ ...type, defaultLayoutId: null }).defaultLayoutId).toBeDefined();
    expect(validateVehicleType({ ...type, scope: 'shuttle', defaultLayoutId: null })).toEqual({});
    expect(validateVehicleType({ ...type, isPassenger: false, isCargo: true, defaultLayoutId: null })).toEqual({});
  });
  it('tên bắt buộc; số chỗ nhập tay phải từ 1 trở lên khi chở khách mà không dùng sơ đồ', () => {
    expect(validateVehicleType({ ...type, name: '  ' }).name).toBeDefined();
    expect(validateVehicleType({ ...type, description: '' })).toEqual({}); // mô tả không bắt buộc
    // số chỗ nhập tay chỉ có ý nghĩa khi không dùng sơ đồ (xe trung chuyển)
    const shuttle = { ...type, scope: 'shuttle' as const, defaultLayoutId: null };
    expect(validateVehicleType({ ...shuttle, seatCount: -1 }).seatCount).toBeDefined();
    expect(validateVehicleType({ ...shuttle, seatCount: 0 }).seatCount).toBeDefined(); // không cho lưu 0 ghế
    expect(validateVehicleType({ ...shuttle, seatCount: 1.5 }).seatCount).toBeDefined();
    expect(validateVehicleType({ ...shuttle, seatCount: 7 })).toEqual({});
    expect(validateVehicleType({ ...type, seatCount: -1 })).toEqual({});
  });
});

describe('validateSeatLayout', () => {
  const layout: SeatLayoutInput = {
    name: 'Sơ đồ 34 giường',
    description: '',
    isDoubleDeck: true,
    colsPerRow: 2,
    driverSeatLabel: '',
    isActive: true,
    seats: [{ seatCode: 'A1', floor: 1, sortOrder: 0, label: '', isHidden: false }],
  };
  it('hợp lệ → không lỗi', () => expect(validateSeatLayout(layout)).toEqual({}));
  it('hai ô trùng tên hiển thị (label hoặc mã, không phân biệt hoa/thường) → chặn; ô ẩn không tính', () => {
    const seat = (seatCode: string, label = '', isHidden = false) => ({ seatCode, floor: 1 as const, sortOrder: 0, label, isHidden });
    expect(validateSeatLayout({ ...layout, seats: [seat('A1'), seat('A2', 'a1')] }).seats).toContain('a1');
    expect(validateSeatLayout({ ...layout, seats: [seat('A1'), seat('A2', 'B2'), seat('B2')] }).seats).toContain('B2');
    expect(validateSeatLayout({ ...layout, seats: [seat('A1'), seat('A2', 'A1', true)] })).toEqual({});
  });
  it('thiếu tên hoặc chưa có ghế → lỗi', () => {
    expect(validateSeatLayout({ ...layout, name: '' }).name).toBeDefined();
    expect(validateSeatLayout({ ...layout, seats: [] }).seats).toBeDefined();
  });
  it('sơ đồ 1 tầng không có ghế tầng 2 (trigger ERD)', () => {
    const floor2 = { ...layout.seats[0], seatCode: 'B1', floor: 2 as const };
    expect(validateSeatLayout({ ...layout, isDoubleDeck: false, seats: [floor2] }).seats).toBeDefined();
    expect(validateSeatLayout({ ...layout, isDoubleDeck: true, seats: [floor2] })).toEqual({});
  });
});

describe('validateVehicle', () => {
  const v: VehicleInput = {
    plate: '51B-123.45',
    vehicleTypeId: 1,
    isActive: true,
    note: '',
    defaultDriverId: null,
    defaultHelperId: null,
  };
  it('xe: biển số và loại xe bắt buộc', () => {
    expect(validateVehicle(v)).toEqual({});
    expect(validateVehicle({ ...v, plate: ' ' }).plate).toBeDefined();
    expect(validateVehicle({ ...v, vehicleTypeId: null }).vehicleTypeId).toBeDefined();
  });
});

describe('lib', () => {
  it('biển số: viết hoa, bỏ khoảng trắng', () => expect(normalizePlate(' 51b 123.45 ')).toBe('51B123.45'));
  it('xếp mã ghế theo số: A2 < A10', () => expect(['A10', 'A2', 'A1'].sort(naturalCompare)).toEqual(['A1', 'A2', 'A10']));
  it('số chỗ bán = số ô không ẩn', () => {
    const seat = (isHidden: boolean) => ({ seatCode: 'A1', floor: 1 as const, sortOrder: 0, label: '', isHidden });
    expect(bookableSeatCount({ seats: [seat(false), seat(true), seat(false)] })).toBe(2);
  });
});

describe('cột mỗi hàng gợi ý', () => {
  it('cột mỗi hàng: > 24 ghế → 3, còn lại 2', () => {
    expect([colsFor(24), colsFor(25)]).toEqual([2, 3]);
  });
});

describe('số ghế tính từ sơ đồ (một nguồn duy nhất)', () => {
  const mk = (id: number, hiddenCount: number) => ({
    id,
    name: 'S' + id,
    description: '',
    isDoubleDeck: false,
    colsPerRow: 2 as const,
    driverSeatLabel: '',
    isActive: true,
    deletedAt: null,
    seats: Array.from({ length: 10 }, (_, i) => ({ seatCode: `A${i + 1}`, floor: 1 as const, sortOrder: i, label: '', isHidden: i < hiddenCount })),
  });
  const layouts = [mk(1, 2), mk(2, 0)];
  it('loại xe có sơ đồ mặc định → số chỗ = số ô không ẩn, bỏ qua số nhập tay', () => {
    expect(typeSeatCount({ defaultLayoutId: 1, seatCount: 99 }, layouts)).toBe(8);
    expect(typeSeatCount({ defaultLayoutId: null, seatCount: 12 }, layouts)).toBe(12);
  });
  it('xe không lưu số ghế: lấy theo loại xe (sơ đồ mặc định, không có thì số chỗ của loại xe)', () => {
    expect(typeSeatCount({ defaultLayoutId: 2, seatCount: 99 }, layouts)).toBe(10);
    expect(typeSeatCount({ defaultLayoutId: null, seatCount: 7 }, layouts)).toBe(7);
    expect(typeSeatCount(undefined, layouts)).toBe(0); // chưa chọn loại xe
    // sơ đồ đã xóa không còn quyết định số ghế; sơ đồ chỉ bị tắt thì vẫn tính
    expect(typeSeatCount({ defaultLayoutId: 1, seatCount: 0 }, [{ ...layouts[0], deletedAt: 1 }])).toBe(0);
    expect(typeSeatCount({ defaultLayoutId: 1, seatCount: 0 }, [{ ...layouts[0], isActive: false }])).toBe(8);
    expect(usableLayout(1, [{ ...layouts[0], deletedAt: 1 }])).toBeUndefined();
  });
});

describe('sinh mã ghế của sơ đồ: chữ cái + số theo tầng (thay màn Ghế xe)', () => {
  const codesOf = (seats: { seatCode: string; floor: number }[]) => seats.map((x) => `${x.seatCode}:${x.floor}`);
  const n = (down: number, up: number, prefixDown = 'A', prefixUp = 'B') => ({ down, up, prefixDown, prefixUp });

  it('2 tầng: số ghế mỗi tầng do người dùng đặt, không có số 0 đằng trước', () => {
    const s = buildLayoutSeats(n(3, 2), true, []);
    expect(codesOf(s)).toEqual(['A1:1', 'A2:1', 'A3:1', 'B1:2', 'B2:2']);
    expect(s.map((x) => x.sortOrder)).toEqual([0, 1, 2, 3, 4]);
  });
  it('1 tầng: bỏ qua tầng trên; chữ cái để trống → A (dưới) / B (trên); chữ thường tự viết hoa', () => {
    expect(codesOf(buildLayoutSeats(n(2, 5, '', ''), false, []))).toEqual(['A1:1', 'A2:1']);
    expect(codesOf(buildLayoutSeats(n(1, 1, '', ''), true, []))).toEqual(['A1:1', 'B1:2']);
    expect(codesOf(buildLayoutSeats(n(2, 0, 'l'), false, []))).toEqual(['L1:1', 'L2:1']);
  });
  it('giữ tên tuỳ chỉnh và ô ẩn theo mã khi thêm / bớt ghế; ô ẩn vẫn giữ số theo vị trí', () => {
    const prev = buildLayoutSeats(n(4, 0), false, []).map((x) => ({ ...x, isHidden: x.seatCode === 'A3', label: x.seatCode === 'A1' ? 'VIP' : '' }));
    const next = buildLayoutSeats(n(6, 0), false, prev);
    expect(next.map((x) => x.seatCode)).toEqual(['A1', 'A2', 'A3', 'A4', 'A5', 'A6']);
    expect(next.find((x) => x.seatCode === 'A3')?.isHidden).toBe(true);
    expect(next[0].label).toBe('VIP');
    expect(buildLayoutSeats(n(0, 0), true, [])).toEqual([]);
  });
  it('đọc lại chữ cái + số ghế từ sơ đồ đã lưu; mã tự đặt → custom', () => {
    expect(readSeatNaming({ isDoubleDeck: true, seats: buildLayoutSeats(n(3, 2, 'C', 'D'), true, []) })).toEqual({ naming: n(3, 2, 'C', 'D'), custom: false });
    const odd = [{ seatCode: 'A01', floor: 1 as const, sortOrder: 0, label: '', isHidden: false }];
    expect(readSeatNaming({ isDoubleDeck: false, seats: odd })).toEqual({ naming: n(1, 0), custom: true });
  });
  it('kiểm tra ô số ghế / chữ cái', () => {
    expect(validateSeatNaming(n(17, 17), true)).toBeNull();
    expect(validateSeatNaming(n(17, 0), false)).toBeNull();
    expect(validateSeatNaming(n(0, 5), true)).toMatch(/tầng dưới/);
    expect(validateSeatNaming(n(5, 0), true)).toMatch(/tầng trên/);
    expect(validateSeatNaming(n(5, 5, 'A', 'A'), true)).toMatch(/khác nhau/);
    expect(validateSeatNaming(n(5, 5, '', 'A'), true)).toMatch(/khác nhau/); // trống = A
    expect(validateSeatNaming(n(101, 0), false)).toMatch(/tối đa/);
  });
});

describe('tiện nghi loại xe (amenities)', () => {
  it('parseAmenities bỏ dòng trống, khoảng trắng thừa và mục trùng', () => {
    expect(parseAmenities(' Wifi \n\n  Sạc   USB\nwifi\nNước uống\n')).toEqual(['Wifi', 'Sạc USB', 'Nước uống']);
    expect(parseAmenities('')).toEqual([]);
  });
  it('amenitiesToText ghép mỗi mục một dòng', () => expect(amenitiesToText(['Wifi', 'Chăn'])).toBe('Wifi\nChăn'));
  it('tối đa 20 mục × 50 ký tự (khớp backend)', () => {
    expect(validateVehicleType({ ...type, amenities: Array.from({ length: 20 }, (_, i) => `m${i}`) })).toEqual({});
    expect(validateVehicleType({ ...type, amenities: Array.from({ length: 21 }, (_, i) => `m${i}`) }).amenities).toBeDefined();
    expect(validateVehicleType({ ...type, amenities: ['x'.repeat(51)] }).amenities).toBeDefined();
    expect(validateVehicleType({ ...type, amenities: ['x'.repeat(50)] })).toEqual({});
  });
});
