import { describe, expect, it } from 'vitest';
import {
  canCancelTrip,
  canChangeCrew,
  canEditTrip,
  canSwitchDirection,
  dateRange,
  pickRoute,
  sortTripsByDay,
  suggestTripName,
  tripDisplayKey,
  tripNotDeparted,
  tripHasTickets,
} from './lib';
import { validateTrip } from './validation';

const route = (
  id: number,
  from: number[],
  to: number[],
  pickups: number[] = [],
  opts: { directionId?: number; active?: boolean; sortOrder?: number } = {},
) => ({
  id,
  directionId: opts.directionId ?? 1,
  fromStationIds: from,
  toStationIds: to,
  pickupStationIds: pickups,
  active: opts.active ?? true,
  sortOrder: opts.sortOrder ?? id,
});

describe('trạng thái phơi', () => {
  it('open chưa có xe = Chưa chỉ định, có xe = Đang bán; còn lại theo status', () => {
    expect(tripDisplayKey({ status: 'open', vehicleId: null })).toBe('unassigned');
    expect(tripDisplayKey({ status: 'open', vehicleId: 3 })).toBe('selling');
    const now = new Date('2026-11-09T10:31:00').getTime();
    const open = { status: 'open' as const, vehicleId: 3, departDate: '2026-11-09' };
    expect(tripDisplayKey({ ...open, departTime: '08:30' }, now)).toBe('notDeparted');
    expect(tripDisplayKey({ ...open, departTime: '08:31' }, now)).toBe('selling');
    expect(tripDisplayKey({ ...open, vehicleId: null, departTime: '08:30' }, now)).toBe('unassigned');
    expect(tripDisplayKey({ ...open, status: 'reopened', departTime: '08:30' }, now)).toBe('reopened');
    expect(tripDisplayKey({ status: 'reopened', vehicleId: 3 })).toBe('reopened');
    expect(tripDisplayKey({ status: 'cancelled', vehicleId: null })).toBe('cancelled');
  });

  it('sửa / hủy chỉ khi open; đổi xe, tài xế được cả khi re-open', () => {
    expect([canEditTrip({ status: 'open' }), canCancelTrip({ status: 'open' }), canChangeCrew({ status: 'open' })]).toEqual([true, true, true]);
    expect([canEditTrip({ status: 'reopened' }), canCancelTrip({ status: 'reopened' }), canChangeCrew({ status: 'reopened' })]).toEqual([false, false, true]);
    expect(canChangeCrew({ status: 'departed' })).toBe(false);
  });
});

describe('pickRoute', () => {
  const routes = [
    route(1, [2], [5], [1, 4]),
    route(2, [2], [6]),
    route(3, [3], [6], [], { directionId: 2 }),
    route(4, [9], [9], [], { active: false, sortOrder: 0 }),
  ];

  it('khớp trạm đi + trạm đến (tính cả trạm có thể nhận) > khớp trạm đến > tuyến đầu của hướng; bỏ tuyến tắt', () => {
    expect(pickRoute(routes, 1, 1, 5)?.id).toBe(1);
    expect(pickRoute(routes, 1, 7, 6)?.id).toBe(2);
    expect(pickRoute(routes, 1, null, null)?.id).toBe(1);
    expect(pickRoute(routes, 3, 1, 5)).toBeNull();
  });
});

describe('tiện ích', () => {
  it('tên gợi ý và khoảng ngày', () => {
    expect(suggestTripName('A', 'B')).toBe('A - B');
    expect(suggestTripName('A', '')).toBe('');
    expect(dateRange('2026-10-30', '2026-11-02')).toEqual(['2026-10-30', '2026-10-31', '2026-11-01', '2026-11-02']);
    expect(dateRange('2026-11-02', '2026-10-30')).toEqual([]);
  });

  it('validateTrip: bắt buộc theo ERD, trạm đến khác trạm đi', () => {
    const base = {
      directionId: 1,
      routeId: 1,
      fromStationId: 2,
      toStationId: 2,
      departDate: '2026-10-30',
      departTime: '07:30',
      vehicleTypeId: 1,
      name: 'X',
      note: '',
      durationMin: null,
      pickupStationIds: [],
      vehicleId: null,
      driverId: null,
      helperId: null,
    };
    expect(validateTrip(base)).toEqual({ toStationId: 'Trạm đến phải khác trạm đi.' });
    expect(Object.keys(validateTrip({ ...base, toStationId: 5, departTime: '', name: ' ' })).sort()).toEqual(['departTime', 'name']);
  });
  it('thời lượng: để trống hoặc số phút nguyên 1–7200', () => {
    const ok = { directionId: 1, routeId: 1, fromStationId: 2, toStationId: 5, departDate: '2026-10-30', departTime: '07:30', vehicleTypeId: 1, name: 'X', note: '', pickupStationIds: [], vehicleId: null, driverId: null, helperId: null };
    expect(validateTrip({ ...ok, durationMin: null })).toEqual({});
    expect(validateTrip({ ...ok, durationMin: 360 })).toEqual({});
    expect(validateTrip({ ...ok, durationMin: 7200 })).toEqual({});
    for (const bad of [0, -5, 7201, 1.5]) expect(validateTrip({ ...ok, durationMin: bad }).durationMin).toBeDefined();
  });
});

describe('thứ tự trang Phơi xe', () => {
  const t = (id: number, departDate: string, departTime: string, status: 'open' | 'departed' | 'reopened' | 'cancelled' = 'open') => ({
    id,
    departDate,
    departTime,
    status,
  });
  it('ngày mới nhất trước; trong ngày: còn bán theo giờ, rồi đã chạy / đã hủy / quá giờ 2 tiếng (cũng theo giờ)', () => {
    const now = new Date('2026-11-09T10:31:00').getTime();
    const list = [
      t(1, '2026-11-08', '21:00'),
      t(2, '2026-11-09', '08:30'), // quá 2 tiếng 1 phút → cuối ngày
      t(3, '2026-11-09', '07:00', 'departed'),
      t(4, '2026-11-09', '11:00'),
      t(5, '2026-11-10', '06:00'),
      t(6, '2026-11-09', '09:00', 'reopened'),
      t(7, '2026-11-09', '06:00', 'cancelled'),
      t(8, '2026-11-08', '05:00'),
    ];
    expect(sortTripsByDay(list, now).map((x) => x.id)).toEqual([5, 6, 4, 7, 3, 2, 8, 1]);
  });
  it('nhãn "Chưa chạy": chỉ phơi còn open quá giờ chạy hơn 2 tiếng', () => {
    const now = new Date('2026-11-09T10:31:00').getTime();
    expect(tripNotDeparted(t(1, '2026-11-09', '08:30'), now)).toBe(true);
    expect(tripNotDeparted(t(2, '2026-11-09', '08:31'), now)).toBe(false); // vừa đúng 2 tiếng
    expect(tripNotDeparted(t(3, '2026-11-09', '07:00', 'departed'), now)).toBe(false);
    expect(tripNotDeparted(t(4, '2026-11-09', '07:00', 'reopened'), now)).toBe(false);
    expect(tripNotDeparted(t(5, '2026-11-09', '07:00', 'cancelled'), now)).toBe(false);
  });
});

describe('đổi hướng của phơi đã tạo (cùng quy tắc backend)', () => {
  // Tỉnh: 1 = BD, 2 = SG, 3 = AG, 4 = CT, 5 = TN.
  const dir = (from: number, via: number[], to: number) => ({ fromRegionId: from, viaRegionIds: via, toRegionId: to });
  const bdAg = dir(1, [], 3);
  it('chưa có vé: chen tỉnh qua / nối dài được; bỏ tỉnh cũ hoặc đổi hẳn điểm đến thì không', () => {
    expect(canSwitchDirection(bdAg, dir(1, [2], 3), false)).toBe(true); // BD → SG → AG
    expect(canSwitchDirection(bdAg, dir(1, [3], 4), false)).toBe(true); // BD → AG → CT
    expect(canSwitchDirection(bdAg, dir(3, [], 5), false)).toBe(false); // AG → TN
    expect(canSwitchDirection(bdAg, dir(3, [], 1), false)).toBe(false); // AG → BD
    expect(canSwitchDirection(bdAg, dir(1, [], 4), false)).toBe(false); // BD → CT
    expect(canSwitchDirection(bdAg, dir(1, [2], 4), false)).toBe(false); // BD → SG → CT
  });
  it('chèn thêm tỉnh ĐI ở đầu được (SG-AG → BD-SG-AG), đổi mất tỉnh đi cũ thì không (BD-AG)', () => {
    const sgAg = dir(2, [], 3);
    expect(canSwitchDirection(sgAg, dir(1, [2], 3), false)).toBe(true);
    expect(canSwitchDirection(sgAg, dir(1, [], 3), false)).toBe(false);
    expect(canSwitchDirection(sgAg, dir(1, [2], 3), true)).toBe(true); // có vé: cùng tỉnh đến
  });
  it('hướng mới phải chứa đủ, đúng thứ tự lộ trình cũ (chỉ chèn thêm tỉnh)', () => {
    const abc = dir(1, [2], 3); // A → B → C
    expect(canSwitchDirection(abc, dir(1, [], 3), false)).toBe(false); // A → C: bỏ B
    expect(canSwitchDirection(abc, dir(1, [2, 4], 3), false)).toBe(true); // A → B → D → C: chèn D
    expect(canSwitchDirection(abc, dir(1, [4, 2], 3), false)).toBe(true); // A → D → B → C
    expect(canSwitchDirection(abc, dir(1, [3], 2), false)).toBe(false); // A → C → B: sai thứ tự
    expect(canSwitchDirection(abc, dir(1, [2, 3], 4), false)).toBe(true); // A → B → C → D: nối dài
  });
  it('đã có vé: chỉ hướng giữ nguyên tỉnh đến', () => {
    expect(canSwitchDirection(bdAg, dir(1, [2], 3), true)).toBe(true);
    expect(canSwitchDirection(bdAg, dir(1, [3], 4), true)).toBe(false);
  });
  it('phơi đã có vé = còn ít ghế trống hơn tổng ghế; chưa biết số ghế thì coi như chưa có', () => {
    expect(tripHasTickets({ seatTotal: 34, seatEmpty: 33 })).toBe(true);
    expect(tripHasTickets({ seatTotal: 34, seatEmpty: 34 })).toBe(false);
    expect(tripHasTickets({ seatTotal: null, seatEmpty: null })).toBe(false);
  });
});
