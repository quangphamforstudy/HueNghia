import { describe, expect, it } from 'vitest';
import { commissionOf, isRealDate, departAt, doubleSeatError, infoError, moveShare, msUntilNextRun, normalizePhone, planCancel, priceError, routeOrderError, segOf, segOverlap, tripLockError } from './booking-rules';
import type { PlanTicket } from './booking-rules';

const base = { guest_type: 'Khách trạm', first_stop: 'A', last_stop: 'B' };
const on = { requirePhone: true, requireName: false };

describe('SĐT (B14, B29)', () => {
  it('chuẩn hoá số đầu, +84 → 0', () => {
    expect(normalizePhone('+84 912.345-678, 0901')).toBe('0912345678');
    expect(normalizePhone('')).toBe('');
  });
  it('bắt buộc SĐT khi tạo; sửa vé cũ không SĐT thì không đòi', () => {
    expect(infoError({ ...base, phone: '' }, on)).toBe('Vui lòng nhập số điện thoại.');
    expect(infoError({ ...base, phone: '' }, on, { phone: null, customer_name: null })).toBeNull();
    expect(infoError({ ...base, phone: '' }, on, { phone: '0912345678', customer_name: null })).toBe('Vui lòng nhập số điện thoại.');
    expect(infoError({ ...base, phone: '123' }, on)).toBe('Số điện thoại không hợp lệ.');
  });
  it('trung chuyển / rước đường cần điểm đón', () => {
    expect(infoError({ ...base, phone: '0912345678', guest_type: 'Trung chuyển' }, on)).toMatch(/trung chuyển/);
    expect(infoError({ ...base, phone: '0912345678', guest_type: 'Rước đường', pickup_address: 'x', first_stop: '' }, on)).toMatch(/trạm đi/);
  });
});

describe('giá và khóa phơi', () => {
  it('giá 0đ cần lý do', () => {
    expect(priceError(0, ' ')).toBe('Giá vé 0đ phải nhập lý do.');
    expect(priceError(0, 'Vé mời')).toBeNull();
    expect(priceError(-1, null)).not.toBeNull();
    expect(priceError(280, null)).toBe('Giá vé phải là bội số của 1.000đ.');
    expect(priceError(280000, null)).toBeNull();
  });
  it('B12: khởi hành chưa Re-open không ai ghi được; đóng băng khóa hẳn; phơi hủy không ai', () => {
    const t = { tripStatus: 'open' as const, hasManifest: true, hasOpenReopen: false };
    expect(tripLockError(t)).not.toBeNull();
    expect(tripLockError({ ...t, hasOpenReopen: true })).toBeNull();
    expect(tripLockError({ ...t, hasOpenReopen: true, frozen: true })).not.toBeNull();
    expect(tripLockError({ ...t, hasManifest: false })).toBeNull();
    expect(tripLockError({ ...t, tripStatus: 'cancelled', hasOpenReopen: true })).not.toBeNull();
  });
  it('giờ khởi hành theo giờ VN', () => {
    expect(departAt(new Date('2026-10-28T00:00:00Z'), new Date('1970-01-01T07:30:00Z')).toISOString()).toBe('2026-10-28T00:30:00.000Z');
  });
});

describe('bộ hẹn giờ dọn lịch sử (B33)', () => {
  const at = (iso: string) => Date.parse(iso);
  it('02:00 VN → chạy sau 1 giờ; 03:00 VN đúng → chạy ngày hôm sau; 23:59 VN → 3 giờ 1 phút sau', () => {
    expect(msUntilNextRun(at('2026-10-28T19:00:00Z'))).toBe(3_600_000); // 02:00 VN 29/10
    expect(msUntilNextRun(at('2026-10-28T20:00:00Z'))).toBe(86_400_000); // đúng 03:00 VN
    expect(msUntilNextRun(at('2026-10-29T16:59:00Z'))).toBe(3 * 3_600_000 + 60_000); // 23:59 VN
  });
});

describe('tiền (B6, B9, quyết định 19)', () => {
  it('chia cọc theo tỷ lệ ghế, làm tròn xuống; chuyển cả vé thì hết', () => {
    const rows = [{ kind: 'deposit', amount: 100_001 }];
    expect(moveShare('hold', rows, 1, 3)).toBe(33_333);
    expect(moveShare('hold', rows, 3, 3)).toBe(100_001);
    expect(moveShare('sold', [{ kind: 'payment', amount: 600_000 }], 1, 2)).toBe(300_000);
  });
  it('hoa hồng làm tròn từng vé; tỷ lệ NULL = 0', () => {
    expect(commissionOf(560_000, 7.5)).toBe(42_000);
    expect(commissionOf(560_000, null)).toBe(0);
  });
  const t = (id: number, status: 'hold' | 'sold', group: number | null, seats: string[], price: number, paid: number): PlanTicket => ({ id, status, group_ticket_id: group, unit_price: price, seatCodes: seats, paid, created_ms: id });
  it('hủy hẳn vé trong nhóm: cọc chuyển sang vé còn nợ, phần dư mới hoàn', () => {
    const all = [t(1, 'hold', 1, ['A1'], 100, 80), t(2, 'hold', 1, ['A2'], 100, 20), t(3, 'sold', 1, ['A3'], 100, 100)];
    const owner = new Map([['A1', 1], ['A2', 2], ['A3', 3]]);
    const p = planCancel(all, owner, ['A1']);
    expect(p.moves).toEqual([{ from: 1, to: 2, amount: 80 }]); // vé 2 còn nợ 80; vé 3 đã sold không nhận
    expect(p.refundMax).toBe(0);
    const sold = planCancel(all, owner, ['A3']); // vé sold hủy hẳn: số đã thu cũng dồn sang vé còn nợ (B9 mục 4)
    expect(sold.moves).toEqual([{ from: 3, to: 1, amount: 20 }, { from: 3, to: 2, amount: 80 }]);
    expect(sold.refundMax).toBe(0);
    expect(planCancel([t(1, 'sold', null, ['A1'], 100, 100)], new Map([['A1', 1]]), ['A1']).refundMax).toBe(100);
  });
  it('hủy một phần: hoàn phần đã thu vượt tiền vé còn lại', () => {
    const all = [t(1, 'hold', null, ['A1', 'A2'], 100, 150)];
    expect(planCancel(all, new Map([['A1', 1], ['A2', 1]]), ['A1']).refundMax).toBe(50);
  });
});

it('ghế đôi chỉ bán khi bảng giá có giá ghế đôi (không có thì từ chối, kể cả khi chưa có giá nào)', () => {
  expect(doubleSeatError({ double_seat_price: 450_000 }, true)).toBeNull();
  expect(doubleSeatError({ double_seat_price: 0 }, true)).toMatch(/chưa có giá ghế đôi/);
  expect(doubleSeatError(null, true)).toMatch(/chưa có giá ghế đôi/);
  expect(doubleSeatError({ double_seat_price: 0 }, false)).toBeNull();
  expect(doubleSeatError(null, false)).toBeNull();
});

describe('nối tuyến: chặng của vé', () => {
  const stops = [10, 20, 30, 40]; // A B C D
  it('segOf theo chỉ số trạm; thiếu / lạ trạm = cả tuyến', () => {
    expect(segOf(stops, 10, 20)).toEqual({ from: 0, to: 1 });
    expect(segOf(stops, 20, 40)).toEqual({ from: 1, to: 3 });
    expect(segOf(stops, null, 20)).toBeNull();
    expect(segOf(stops, 10, 99)).toBeNull();
    expect(segOf(stops, 30, 20)).toBeNull(); // ngược chiều → coi như cả tuyến (an toàn)
  });
  it('segOverlap: liền kề không chồng, giao nhau thì chồng, null chồng tất cả', () => {
    const ab = segOf(stops, 10, 20), bd = segOf(stops, 20, 40), ac = segOf(stops, 10, 30), cd = segOf(stops, 30, 40);
    expect(segOverlap(ab, bd)).toBe(false); // A→B và B→D
    expect(segOverlap(ab, cd)).toBe(false); // chừa trống B→C
    expect(segOverlap(ac, bd)).toBe(true);
    expect(segOverlap(ab, ab)).toBe(true);
    expect(segOverlap(null, cd)).toBe(true);
    expect(segOverlap(ab, null)).toBe(true);
  });
  it('routeOrderError (C15): sai chiều → lỗi; đúng chiều / ngoài lộ trình / thiếu mã → null', () => {
    const route = [10, 20, 30, 40];
    expect(routeOrderError(route, 10, 20)).toBeNull();
    expect(routeOrderError(route, 20, 40)).toBeNull();
    expect(routeOrderError(route, 20, 10)).not.toBeNull();
    expect(routeOrderError(route, 30, 30)).not.toBeNull();
    expect(routeOrderError(route, 99, 10)).toBeNull();
    expect(routeOrderError(route, null, 10)).toBeNull();
  });
});

describe('isRealDate', () => {
  it('chặn 31/02, tháng 13, sai dạng', () => {
    expect(isRealDate('2026-12-25')).toBe(true);
    expect(isRealDate('2028-02-29')).toBe(true);
    expect(isRealDate('2026-02-31')).toBe(false);
    expect(isRealDate('2026-13-45')).toBe(false);
    expect(isRealDate('26-1-1')).toBe(false);
  });
});
