import { describe, expect, it } from 'vitest';
import { isParkingCode, parkingBarcodeSvg } from './barcode';
import { chargedDays, DAY_MS, normalizePlate, quote } from './pricing';
import type { BandInput, RateBand } from './types';
import { fromDayOf, hasBandErrors, toBands, validateBands, validateReceive } from './validation';

const bands: RateBand[] = [
  { fromDay: 1, throughDay: 15, dailyRate: 20_000, discount: 0 },
  { fromDay: 15, throughDay: 30, dailyRate: 15_000, discount: 50_000 },
];

describe('chargedDays', () => {
  it('tối thiểu 1 ngày, mỗi 24 giờ bắt đầu tính thêm một ngày', () => {
    expect(chargedDays(1000, 1000)).toBe(1);
    expect(chargedDays(0, DAY_MS)).toBe(1);
    expect(chargedDays(0, DAY_MS + 1)).toBe(2);
    expect(chargedDays(5000, 0)).toBe(1);
  });
});

describe('quote', () => {
  it('giá ngày áp cho toàn bộ số ngày của khoảng được chọn', () => {
    expect(quote(bands, 3)).toEqual({ days: 3, dailyRate: 20_000, subtotal: 60_000, discount: 0, total: 60_000 });
    expect(quote(bands, 20)).toEqual({ days: 20, dailyRate: 15_000, subtotal: 300_000, discount: 50_000, total: 250_000 });
  });
  it('trùng mốc: khoảng đứng trước thắng', () => {
    expect(quote(bands, 15)?.dailyRate).toBe(20_000);
  });
  it('mức giảm không vượt tổng tiền', () => {
    const q = quote([{ fromDay: 1, throughDay: 5, dailyRate: 10_000, discount: 999_000 }], 2);
    expect(q).toMatchObject({ subtotal: 20_000, discount: 20_000, total: 0 });
  });
  it('không có khoảng phủ số ngày → null', () => {
    expect(quote(bands, 31)).toBeNull();
    expect(quote([], 1)).toBeNull();
  });
});

describe('normalizePlate', () => {
  it('bỏ ký tự phân cách và viết hoa', () => {
    expect(normalizePlate('51f-123.45')).toBe('51F12345');
  });
});

const row = (throughDay: string, dailyRate = '20000', discount = '0'): BandInput => ({ throughDay, dailyRate, discount });

describe('validateBands', () => {
  it('bảng rỗng → lỗi chung', () => {
    expect(validateBands([]).general).toBeTruthy();
  });
  it('bảng hợp lệ: các khoảng nối nhau từ ngày 1', () => {
    const rows = [row('15'), row('30', '15000', '50000')];
    expect(hasBandErrors(validateBands(rows))).toBe(false);
    expect(toBands(rows)).toEqual(bands);
  });
  it('khoảng sau phải kết thúc sau mốc bắt đầu', () => {
    const v = validateBands([row('15'), row('15')]);
    expect(v.rows[1].throughDay).toMatch(/lớn hơn 15/);
  });
  it('ngày kết thúc / giá sai định dạng', () => {
    const v = validateBands([row('0', ''), row('abc', '-1')]);
    expect(v.rows[0].throughDay).toBeTruthy();
    expect(v.rows[0].dailyRate).toBe('Nhập giá.');
    expect(v.rows[1].throughDay).toBeTruthy();
    expect(v.rows[1].dailyRate).toBeTruthy();
  });
  it('mức giảm để trống = 0', () => {
    expect(toBands([row('5', '1000', '')])[0].discount).toBe(0);
  });
  it('fromDayOf: dòng đầu = 1, dòng sau = mốc dòng trước, dòng trước lỗi → null', () => {
    expect(fromDayOf([row('7'), row('9')], 0)).toBe(1);
    expect(fromDayOf([row('7'), row('9')], 1)).toBe(7);
    expect(fromDayOf([row(''), row('9')], 1)).toBeNull();
  });
});

describe('validateReceive', () => {
  const base = { vehicleType: 'Xe máy', licensePlate: '', customerName: '', phone: '', note: '' };
  it('xe máy / ô tô bắt buộc biển số', () => {
    expect(validateReceive(base).licensePlate).toBeTruthy();
    expect(validateReceive({ ...base, vehicleType: 'Ô tô', licensePlate: ' - ' }).licensePlate).toBeTruthy();
    expect(validateReceive({ ...base, licensePlate: '59-A1 123.45' })).toEqual({});
  });
  it('loại khác để trống được nhưng đã nhập thì phải hợp lệ', () => {
    expect(validateReceive({ ...base, vehicleType: 'Xe đạp' })).toEqual({});
    expect(validateReceive({ ...base, vehicleType: 'Xe đạp', licensePlate: '---' }).licensePlate).toBeTruthy();
  });
});

describe('mã vạch', () => {
  it('chỉ nhận mã GX- + 8 hex viết hoa', () => {
    expect(isParkingCode('GX-0A1B2C3D')).toBe(true);
    expect(isParkingCode('gx-0a1b2c3d')).toBe(false);
    expect(parkingBarcodeSvg('abc')).toBe('');
  });
  it('mã hợp lệ cho ra SVG có thanh vạch', () => {
    const svg = parkingBarcodeSvg('GX-0A1B2C3D');
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('<rect');
  });
});
