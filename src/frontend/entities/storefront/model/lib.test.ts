import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MAX_SEATS_PER_BOOKING,
  arriveAt,
  filterTrips,
  formatCutoff,
  bookingTotal,
  isOrderCode,
  PAYMENT_STATUS_INFO,
  PAYMENT_STATUS_LABEL,
  formatCountdown,
  holdRemainingMs,
  isSafeCheckoutUrl,
  orderCodeFromParams,
  shuttleDelta,
  shuttleDeltaTotal,
  formatDuration,
  groupByFloor,
  isBookableDate,
  isOnlineBookable,
  isValidPhone,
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
    const full = Array.from({ length: DEFAULT_MAX_SEATS_PER_BOOKING }, (_, i) => `A${i + 1}`);
    expect(toggleSeat(full, 'B1')).toEqual(full);
    expect(toggleSeat(['A1', 'A2'], 'A3', 2)).toEqual(['A1', 'A2']); // giới hạn lấy từ cài đặt backend
    expect(toggleSeat(['A1', 'A2'], 'A3', 3)).toEqual(['A1', 'A2', 'A3']);
    expect(toggleSeat(['A1', 'A2'], 'A1', 2)).toEqual(['A2']); // đã đủ giới hạn vẫn bỏ chọn được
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

describe('isOnlineBookable (đóng bán online trước giờ khởi hành, ERD_ThanhToanOnline R1 / R3)', () => {
  const at = (hhmm: string) => new Date(`2026-12-10T${hhmm}:00`).getTime();
  it('còn nhiều hơn 1 giờ 5 phút thì đặt được; đúng 1 giờ 5 phút vẫn được', () => {
    expect(isOnlineBookable('2026-12-10', '12:00', at('08:00'))).toBe(true); // còn 4 giờ
    expect(isOnlineBookable('2026-12-10', '12:00', at('10:55'))).toBe(true); // còn 1 giờ 5 phút: hạn giữ đúng 5 phút
  });
  it('còn dưới 1 giờ 5 phút thì đã đóng (hạn giữ tính ra dưới 5 phút)', () => {
    expect(isOnlineBookable('2026-12-10', '12:00', at('10:56'))).toBe(false); // 1 giờ 4 phút
    expect(isOnlineBookable('2026-12-10', '12:00', at('11:00'))).toBe(false); // đúng mốc 1 giờ
    expect(isOnlineBookable('2026-12-10', '12:00', at('11:59'))).toBe(false);
  });
  it('chuyến đã qua giờ thì đóng', () => {
    expect(isOnlineBookable('2026-12-10', '12:00', at('13:00'))).toBe(false);
    expect(isOnlineBookable('2026-12-09', '12:00', at('08:00'))).toBe(false);
  });
  it('đổi mốc cutoff theo cài đặt', () => {
    expect(isOnlineBookable('2026-12-10', '12:00', at('10:30'), 60)).toBe(true); // còn 1 giờ 30, cutoff 1 giờ
    expect(isOnlineBookable('2026-12-10', '12:00', at('10:56'), 60)).toBe(false);
    expect(isOnlineBookable('2026-12-10', '12:00', at('11:50'), 0)).toBe(true);
  });
  it('chấp nhận giờ có giây (HH:mm:ss); ngày giờ sai thì coi như đóng', () => {
    expect(isOnlineBookable('2026-12-10', '12:00:00', at('08:00'))).toBe(true);
    expect(isOnlineBookable('abc', '12:00', at('08:00'))).toBe(false);
    expect(isOnlineBookable('2026-12-10', '', at('08:00'))).toBe(false);
  });
});

describe('formatCutoff', () => {
  it('đổi phút sang chữ', () => {
    expect(formatCutoff(60)).toBe('1 giờ');
    expect(formatCutoff(90)).toBe('1 giờ 30 phút');
    expect(formatCutoff(45)).toBe('45 phút');
    expect(formatCutoff(0)).toBe('0 phút');
    expect(formatCutoff(-5)).toBe('0 phút');
  });
});

describe('shuttleDelta / bookingTotal (đón bằng trung chuyển, giá theo cặp trạm thật)', () => {
  const seat = (code: string, price: number) => ({ code, floor: 'down' as const, taken: false, price });
  const opt = (price: number) => ({ id: 3, name: 'Ngã tư Bình Phú', address: '', price });
  it('không chọn trung chuyển thì không đổi giá', () => {
    expect(shuttleDelta(280_000, null)).toBe(0);
  });
  it('chênh giá mỗi ghế = giá điểm trung chuyển − giá chuyến (có thể âm)', () => {
    expect(shuttleDelta(280_000, opt(270_000))).toBe(-10_000);
    expect(shuttleDelta(280_000, opt(300_000))).toBe(20_000);
    expect(shuttleDelta(280_000, opt(280_000))).toBe(0);
  });
  it('dùng cả trung chuyển đón và trả thì cộng hai chênh lệch', () => {
    expect(shuttleDeltaTotal(280_000, opt(270_000), opt(290_000))).toBe(0);
    expect(shuttleDeltaTotal(280_000, opt(270_000), null)).toBe(-10_000);
    expect(shuttleDeltaTotal(280_000, null, null)).toBe(0);
  });
  it('tổng tiền cộng chênh giá cho từng ghế', () => {
    const seats = [seat('A1', 280_000), seat('A2', 280_000)];
    expect(bookingTotal(seats, 0)).toBe(560_000);
    expect(bookingTotal(seats, -10_000)).toBe(540_000);
    expect(bookingTotal([], 20_000)).toBe(0);
  });
});

describe('isOrderCode (phân biệt mã đơn với mã vé khi tra cứu)', () => {
  it('mã đơn 12 ký tự chữ / số, không 0 1 I O', () => {
    expect(isOrderCode('ABCDEFGH2345')).toBe(true);
    expect(isOrderCode('ABCDEFGH234')).toBe(false);
    expect(isOrderCode('ABCDEFGH2340')).toBe(false);
    expect(isOrderCode('ABCDEFGHI234')).toBe(false);
  });
  it('mã vé có gạch ngang hoặc ngắn hơn không phải mã đơn', () => {
    expect(isOrderCode('SGCD-0001')).toBe(false);
    expect(isOrderCode('HN100102')).toBe(false);
  });
});

describe('thanh toán online', () => {
  it('formatCountdown: mm:ss, từ 1 giờ có giờ, làm tròn lên', () => {
    expect(formatCountdown(249_000)).toBe('04:09');
    expect(formatCountdown(500)).toBe('00:01');
    expect(formatCountdown(0)).toBe('00:00');
    expect(formatCountdown(-5)).toBe('00:00');
    expect(formatCountdown(3_725_000)).toBe('1:02:05');
  });
  it('holdRemainingMs: không có hạn → null, quá hạn → 0', () => {
    expect(holdRemainingMs(null, 1000)).toBeNull();
    expect(holdRemainingMs(5000, 1000)).toBe(4000);
    expect(holdRemainingMs(500, 1000)).toBe(0);
  });
  it('isSafeCheckoutUrl chỉ nhận http(s)', () => {
    expect(isSafeCheckoutUrl('https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?x=1')).toBe(true);
    expect(isSafeCheckoutUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeCheckoutUrl('data:text/html,hi')).toBe(false);
  });
  it('orderCodeFromParams đọc ma hoặc code, bỏ mã sai', () => {
    expect(orderCodeFromParams(new URLSearchParams('ma=abcdefgh2345'))).toBe('ABCDEFGH2345');
    expect(orderCodeFromParams(new URLSearchParams('code=ABCDEFGH2345'))).toBe('ABCDEFGH2345');
    expect(orderCodeFromParams(new URLSearchParams('ma=SGCD-0001'))).toBe('');
    expect(orderCodeFromParams(new URLSearchParams(''))).toBe('');
  });
  it('mọi trạng thái đơn đều có nội dung hiển thị', () => {
    for (const info of Object.values(PAYMENT_STATUS_INFO)) {
      expect(info.title).not.toBe('');
      expect(info.message).not.toBe('');
    }
    expect(Object.keys(PAYMENT_STATUS_INFO)).toHaveLength(6);
    expect(Object.keys(PAYMENT_STATUS_LABEL).sort()).toEqual(Object.keys(PAYMENT_STATUS_INFO).sort());
  });
});
