import { describe, expect, it } from 'vitest';
import { emptyLeg } from '../api/transshipApi';
import { EMPTY_FILTERS, filterRows, inTimeRange, legOfRow, rowInTab, membersOf, mergeGroupRows, latestBatch, pickupInputOf, printTargets, printedAtOf, withInserts, suggestVehicle, tabCounts, ticketSheetOf, vehicleTag } from './lib';
import { validateAssign, validateLabelTime, validateLegUpdate, validatePickup } from './validation';
import type { PrintBatch, TransshipRow } from './types';

const row = (o: Partial<TransshipRow>): TransshipRow => ({
  key: 'P:1',
  ticketId: null,
  ticketNo: '',
  ticketStatus: null,
  groupTicketId: null,
  pickupRequestId: 1,
  customerName: 'Nguyễn Đức',
  phone: '0901234567',
  phoneExtra: [],
  guestCount: 1,
  seatCodes: [],
  tripId: null,
  tripName: '',
  departDate: '',
  departTime: '',
  fromPlace: 'A',
  toPlace: 'B',
  fromStationId: 1,
  toStationId: 2,
  guestType: 'Trung chuyển',
  pickupAddress: '1 Lê Lợi',
  dropoffAddress: '',
  note: '',
  unitPrice: 0,
  isDoubleSeat: false,
  createdAt: 1000,
  soldAt: null,
  pickupDay: '2026-10-28',
  dropoffDay: '',
  pickup: emptyLeg(),
  dropoff: emptyLeg(),
  ...o,
});

describe('tab (TC-18)', () => {
  const walkin = row({});
  // Vé trung chuyển: đã in vé đón + đã bán, có địa chỉ trả → hiện ở cả tab đón lẫn tab trả.
  const ticketTc = row({
    key: 'T:5',
    ticketId: 5,
    ticketStatus: 'sold',
    pickupRequestId: null,
    dropoffAddress: '2 Hai Bà Trưng',
    dropoffDay: '2026-10-28',
    soldAt: 900,
    pickup: { ...emptyLeg(), ticketPrintedAt: 800 },
  });
  const unprinted = row({ key: 'T:6', ticketId: 6, ticketStatus: 'sold', pickupRequestId: null });
  const all = [walkin, ticketTc, unprinted];

  it('mỗi tab chỉ hiện đúng chặng của nó; khách trung chuyển chưa in vé thì ẩn', () => {
    expect(filterRows(all, 'walkin', EMPTY_FILTERS, '').map((r) => r.key)).toEqual(['P:1']);
    expect(filterRows(all, 'dropoff', EMPTY_FILTERS, '').map((r) => r.key)).toEqual(['T:5']);
    expect(filterRows(all, 'pickup', EMPTY_FILTERS, '').map((r) => r.key)).toEqual(['T:5']); // T:6 chưa in vé; P:1 Rước liền không lặp ở tab đón
    expect(filterRows(all, 'all', EMPTY_FILTERS, '')[0].key).toBe('P:1'); // Rước liền còn chờ lên đầu tab Tất cả
    expect(tabCounts(all, '')).toEqual({ all: 2, pickup: 1, walkin: 1, dropoff: 1 });
  });
  it('tab đón: in lại vẫn hiện, chưa in thì ẩn; tab trả: chỉ vé đã bán', () => {
    const reprinted = { ...ticketTc, pickup: { ...emptyLeg(), ticketPrintedAt: 999 } };
    expect(rowInTab(reprinted, 'pickup')).toBe(true);
    expect(rowInTab({ ...ticketTc, pickup: emptyLeg() }, 'pickup')).toBe(false);
    expect(rowInTab({ ...ticketTc, soldAt: null }, 'dropoff')).toBe(false);
  });
  it('tab Tất cả gồm cả vé chỉ có chặng trả (đã bán, chưa in vé đón), chặng của dòng là chặng trả', () => {
    const dropOnly = row({
      key: 'T:8',
      ticketId: 8,
      ticketStatus: 'sold',
      pickupRequestId: null,
      guestType: 'Rước đường',
      dropoffAddress: '3 Trần Phú',
      dropoffDay: '2026-10-28',
      pickupDay: '',
      soldAt: 700,
    });
    expect(filterRows([dropOnly], 'dropoff', EMPTY_FILTERS, '')).toHaveLength(1);
    expect(filterRows([dropOnly], 'pickup', EMPTY_FILTERS, '')).toHaveLength(0);
    expect(filterRows([dropOnly], 'all', EMPTY_FILTERS, '2026-10-28')).toHaveLength(1); // lọc ngày theo chặng trả
    expect(legOfRow(dropOnly, 'all')).toBe('dropoff');
    expect(legOfRow(ticketTc, 'all')).toBe('pickup');
    expect(printedAtOf(dropOnly, 'all')).toBe(700);
  });
  it('lọc ngày theo chặng của tab; đang gõ tìm kiếm thì bỏ qua ngày (TC-13)', () => {
    expect(filterRows(all, 'dropoff', EMPTY_FILTERS, '2026-10-29')).toHaveLength(0);
    expect(filterRows(all, 'all', EMPTY_FILTERS, '2026-10-29')).toHaveLength(0);
    expect(filterRows(all, 'all', { ...EMPTY_FILTERS, search: 'nguyen duc' }, '2026-10-29')).toHaveLength(2);
  });
  it('lọc chưa / đã chỉ định, vé hủy không tính là đã chỉ định', () => {
    const cancelled = row({ key: 'T:7', ticketId: 7, ticketStatus: 'cancelled', pickupRequestId: 3 });
    expect(filterRows([walkin, ticketTc, cancelled], 'all', { ...EMPTY_FILTERS, assigned: 'assigned' }, '').map((r) => r.key)).toEqual(['T:5']);
    expect(filterRows([walkin, ticketTc, cancelled], 'all', { ...EMPTY_FILTERS, assigned: 'pending' }, '')).toHaveLength(2);
  });
});

describe('khung giờ tự chọn', () => {
  const at = (h: number, m: number) => new Date(2026, 9, 28, h, m).getTime();
  it('để trống cả hai = không lọc; một đầu = từ / tới giờ đó, tính cả hai đầu', () => {
    expect(inTimeRange(null, '', '')).toBe(true);
    expect(inTimeRange(null, '08:00', '')).toBe(false);
    expect(inTimeRange(at(8, 0), '08:00', '')).toBe(true);
    expect(inTimeRange(at(7, 59), '08:00', '')).toBe(false);
    expect(inTimeRange(at(9, 30), '', '09:30')).toBe(true);
    expect(inTimeRange(at(9, 31), '', '09:30')).toBe(false);
  });
  it('Từ ≤ Đến là khung trong ngày; Từ > Đến là khung qua đêm', () => {
    expect(inTimeRange(at(10, 15), '09:00', '11:00')).toBe(true);
    expect(inTimeRange(at(12, 0), '09:00', '11:00')).toBe(false);
    expect(inTimeRange(at(23, 0), '22:00', '05:00')).toBe(true);
    expect(inTimeRange(at(3, 0), '22:00', '05:00')).toBe(true);
    expect(inTimeRange(at(12, 0), '22:00', '05:00')).toBe(false);
  });
  it('lọc danh sách theo giờ nhập', () => {
    const a = row({ key: 'P:1', createdAt: at(9, 0) });
    const b = row({ key: 'P:2', pickupRequestId: 2, createdAt: at(15, 0) });
    expect(filterRows([a, b], 'all', { ...EMPTY_FILTERS, timeFrom: '12:00', timeTo: '18:00' }, '').map((r) => r.key)).toEqual(['P:2']);
  });
});

describe('thứ tự và tìm kiếm', () => {
  it('khách Rước liền còn chờ lên đầu, mới nhập trên cùng; còn lại mới nhất trước (TC-20)', () => {
    const old = row({ key: 'P:1', createdAt: 100 });
    const fresh = row({ key: 'P:2', pickupRequestId: 2, createdAt: 200 });
    const ticket = row({ key: 'T:9', ticketId: 9, ticketStatus: 'sold', pickupRequestId: null, createdAt: 900, pickup: { ...emptyLeg(), ticketPrintedAt: 950 } });
    expect(filterRows([ticket, old, fresh], 'all', EMPTY_FILTERS, '').map((r) => r.key)).toEqual(['P:2', 'P:1', 'T:9']);
  });
  it('tìm theo SĐT phụ (TC-21)', () => {
    const r = row({ phoneExtra: ['0909888777'] });
    expect(filterRows([r], 'all', { ...EMPTY_FILTERS, search: '0909888777' }, '2030-01-01')).toHaveLength(1);
  });
});

describe('giờ In rước ở đầu trang (TC-20 dạng 3)', () => {
  const batch = (id: number, printedAt: number): PrintBatch => ({ id, printedAt, labelTime: '10:00' });
  it('chỉ lấy đợt mới nhất theo printed_at', () => {
    expect(latestBatch([batch(1, 100), batch(2, 300), batch(3, 200)])?.id).toBe(2);
    expect(latestBatch([])).toBeNull();
  });
});

describe('gán tài xế (TC-21)', () => {
  const base = { driverId: null, vehicleId: null, clearDriver: false };
  it('phải đổi ít nhất một thứ', () => {
    expect(validateLegUpdate(base, false).driverId).toBeTruthy();
    expect(validateLegUpdate({ ...base, driverId: 5 }, false)).toEqual({});
    expect(validateLegUpdate({ ...base, vehicleId: 3 }, false)).toEqual({});
  });
  it('chặng đã done chỉ đổi sang tài xế khác, không bỏ được tài xế', () => {
    expect(validateLegUpdate({ ...base, clearDriver: true }, true).driverId).toBeTruthy();
    expect(validateLegUpdate({ ...base, clearDriver: true }, false)).toEqual({});
    expect(validateLegUpdate({ ...base, driverId: 5 }, true)).toEqual({});
  });
});

describe('thông báo và giờ In rước xen theo thời gian (TC-20)', () => {
  const notice = (id: number, createdAt: number) => ({ id, rowKey: 'T:1', leg: 'pickup' as const, phone: '', noteSnapshot: 'x', createdAt });
  const stamp = (printedAt: number) => ({ id: 9, printedAt, labelTime: '10:00' });
  // danh sách đã sắp: khách chờ lên đầu, rồi mới nhất trước
  const list = [
    row({ key: 'W', createdAt: 50 }),
    row({ key: 'A', ticketId: 1, ticketStatus: 'sold', createdAt: 300 }),
    row({ key: 'B', ticketId: 2, ticketStatus: 'sold', createdAt: 100 }),
  ];
  const keys = (items: ReturnType<typeof withInserts>) => items.map((i) => (i.type === 'row' ? i.row.key : i.type === 'stamp' ? 's' : `n${i.notice.id}`));
  it('xen theo giờ tạo / giờ in HỆ THỐNG: mục mới hơn khách chờ nằm trên cùng, trên cả khối khách chờ', () => {
    expect(keys(withInserts(list, [notice(1, 200), notice(2, 400)], stamp(250), 0, 3))).toEqual(['n2', 's', 'n1', 'W', 'A', 'B']);
  });
  it('mục cũ hơn mọi dòng xuống cuối; không có đợt in thì không có dòng giờ', () => {
    expect(keys(withInserts(list, [notice(1, 10)], stamp(20), 0, 3))).toEqual(['W', 'A', 'B', 's', 'n1']);
    expect(keys(withInserts(list, [], null, 0, 3))).toEqual(['W', 'A', 'B']);
  });
  it('đợt in vừa bấm (mới nhất) nằm trên cùng, trên cả khách Rước liền chờ', () => {
    expect(keys(withInserts(list, [], stamp(9999), 0, 3))).toEqual(['s', 'W', 'A', 'B']);
  });
  it('mục cũ hơn khách chờ thì xen giữa các khách theo giờ nhập', () => {
    const timed = [row({ key: 'A', ticketId: 1, ticketStatus: 'sold', createdAt: 300 }), row({ key: 'B', ticketId: 2, ticketStatus: 'sold', createdAt: 100 })];
    expect(keys(withInserts(timed, [notice(1, 200)], stamp(150), 0, 2))).toEqual(['A', 'n1', 's', 'B']);
  });
  it('phân trang: mục xen chỉ nằm ở trang chứa vị trí của nó', () => {
    const timed = [
      row({ key: 'A', ticketId: 1, ticketStatus: 'sold', createdAt: 300 }),
      row({ key: 'B', ticketId: 2, ticketStatus: 'sold', createdAt: 100 }),
      row({ key: 'C', ticketId: 3, ticketStatus: 'sold', createdAt: 50 }),
    ];
    expect(keys(withInserts(timed, [notice(1, 200)], null, 0, 1))).toEqual(['A']);
    expect(keys(withInserts(timed, [notice(1, 200)], null, 1, 3))).toEqual(['n1', 'B', 'C']);
  });
});

describe('cột In lúc (TC-24)', () => {
  const r = row({ soldAt: 500, pickup: { ...emptyLeg(), ticketPrintedAt: 300 } });
  it('tab trả = giờ bán vé, tab còn lại = giờ bấm In vé trung chuyển chặng đón', () => {
    expect(printedAtOf(r, 'dropoff')).toBe(500);
    expect(printedAtOf(r, 'pickup')).toBe(300);
    expect(printedAtOf(r, 'all')).toBe(300);
    expect(printedAtOf(row({}), 'pickup')).toBeNull();
  });
});

describe('tờ vé trung chuyển', () => {
  const sold = row({
    key: 'T:5',
    ticketId: 5,
    ticketNo: 'SGCD-5',
    ticketStatus: 'sold',
    pickupRequestId: null,
    seatCodes: ['A1'],
    pickupAddress: '1 Lê Lợi',
    dropoffAddress: '2 Hai Bà Trưng',
    tripName: 'Sài Gòn - An Giang',
    departTime: '07:00',
  });
  it('đúng địa chỉ theo chặng', () => {
    expect(ticketSheetOf(sold, 'pickup')?.address).toBe('1 Lê Lợi');
    expect(ticketSheetOf(sold, 'dropoff')?.address).toBe('2 Hai Bà Trưng');
    expect(ticketSheetOf(sold, 'pickup')).toMatchObject({ ticketNo: 'SGCD-5', route: 'Sài Gòn - An Giang', time: '07:00' });
  });
  it('khách chờ chưa có vé vẫn in tờ ĐÓN với mã vé, tuyến, giờ, ghế để trống, nhưng không có tờ TRẢ', () => {
    expect(ticketSheetOf(row({}), 'pickup')).toMatchObject({
      ticketNo: '',
      route: '',
      time: '',
      guestCount: 1,
      address: '1 Lê Lợi',
      customerName: 'Nguyễn Đức',
    });
    expect(ticketSheetOf(row({}), 'dropoff')).toBeNull();
  });
  it('vé đã hủy không có tờ', () => {
    expect(ticketSheetOf({ ...sold, ticketStatus: 'cancelled' }, 'pickup')).toBeNull();
  });
});

describe('xe gợi ý theo tài xế', () => {
  const veh = (id: number, defaultDriverId: number | null) => ({ id, plate: `P${id}`, vehicleTypeId: 1, vehicleTypeName: 'T', defaultDriverId });
  const vehicles = [veh(1, 10), veh(2, 20), veh(3, 20)];
  it('xe đã Gán thắng xe mặc định', () => {
    expect(suggestVehicle({ vehicles, driverVehicles: [{ driverId: 10, vehicleId: 2 }] }, 10)?.id).toBe(2);
  });
  it('không Gán: lấy xe mặc định nếu đúng 1 xe, nhiều xe thì để trống', () => {
    expect(suggestVehicle({ vehicles, driverVehicles: [] }, 10)?.id).toBe(1);
    expect(suggestVehicle({ vehicles, driverVehicles: [] }, 20)).toBeNull();
    expect(suggestVehicle({ vehicles, driverVehicles: [] }, 99)).toBeNull();
  });
  it('xe đã Gán nhưng không còn trong danh sách (đã tắt) thì quay về xe mặc định', () => {
    expect(suggestVehicle({ vehicles, driverVehicles: [{ driverId: 10, vehicleId: 77 }] }, 10)?.id).toBe(1);
  });
  it('nhãn phụ: đã gán / mặc định', () => {
    const o = { driverVehicles: [{ driverId: 10, vehicleId: 2 }] };
    expect(vehicleTag(o, 10, vehicles[1])).toBe('đã gán');
    expect(vehicleTag(o, 10, vehicles[0])).toBe('mặc định');
    expect(vehicleTag(o, 10, vehicles[2])).toBe('');
    expect(vehicleTag(o, null, vehicles[0])).toBe('');
  });
});

describe('kiểm tra form', () => {
  const ok = {
    customerName: 'A',
    phone: '0901234567',
    phoneExtra: '',
    ticketCount: 1,
    pickupDate: '2026-10-28',
    fromStationId: 1,
    pickupAddress: 'x',
    pickupStopId: null,
    toStationId: 2,
    dropoffAddress: '',
    dropoffStopId: null,
    note: '',
  };
  it('Rước liền: trạm đi / đến và địa chỉ đón bắt buộc (TC-8, TC-12), địa chỉ trả tùy chọn', () => {
    expect(validatePickup(ok)).toEqual({});
    const e = validatePickup({ ...ok, fromStationId: null, toStationId: null, pickupAddress: ' ', phone: '12' });
    expect(Object.keys(e).sort()).toEqual(['fromStationId', 'phone', 'pickupAddress', 'toStationId']);
    expect(validatePickup({ ...ok, toStationId: 1 }).toStationId).toBeTruthy();
  });
  it('Chỉ định: số khách = số ghế, ghế đôi ×2 (TC-15); giá 0đ cần lý do; phơi khóa thì từ chối', () => {
    const c = {
      tripId: 1,
      tripLocked: false,
      currentTripLocked: false,
      needsEditAfterDeparture: false,
      canEditAfterDeparture: false,
      canChangePrice: true,
      seatCount: 2,
      isDoubleSeat: false,
      guestCount: 2,
      unitPrice: 100,
      zeroPriceReason: '',
    };
    expect(validateAssign(c)).toEqual({});
    expect(validateAssign({ ...c, seatCount: 1 }).seats).toBeTruthy();
    expect(validateAssign({ ...c, seatCount: 1, isDoubleSeat: true })).toEqual({});
    expect(validateAssign({ ...c, unitPrice: 0 }).zeroPriceReason).toBeTruthy();
    expect(validateAssign({ ...c, tripLocked: true }).trip).toBeTruthy();
  });
  it('Chỉ định: kiểm quyền trước — giá 0đ cần change_price; đổi chỉ định vé đã bán trong Re-open cần edit_after_departure; phơi vé cũ khóa thì từ chối', () => {
    const c = {
      tripId: 1,
      tripLocked: false,
      currentTripLocked: false,
      needsEditAfterDeparture: false,
      canEditAfterDeparture: false,
      canChangePrice: false,
      seatCount: 1,
      isDoubleSeat: false,
      guestCount: 1,
      unitPrice: 100,
      zeroPriceReason: '',
    };
    expect(validateAssign(c)).toEqual({});
    expect(validateAssign({ ...c, unitPrice: 0, zeroPriceReason: 'khách quen' }).unitPrice).toMatch(/change_price/);
    expect(validateAssign({ ...c, unitPrice: 0, canChangePrice: true, zeroPriceReason: 'khách quen' })).toEqual({});
    expect(validateAssign({ ...c, needsEditAfterDeparture: true }).trip).toMatch(/edit_after_departure/);
    expect(validateAssign({ ...c, needsEditAfterDeparture: true, canEditAfterDeparture: true })).toEqual({});
    expect(validateAssign({ ...c, currentTripLocked: true, canEditAfterDeparture: true }).trip).toMatch(/vé hiện tại/);
  });
  it('Giờ in rước HH:MM', () => {
    expect(validateLabelTime('14:30')).toBeUndefined();
    expect(validateLabelTime('7:05')).toBeUndefined();
    expect(validateLabelTime('25:00')).toBeTruthy();
    expect(validateLabelTime('')).toBeTruthy();
  });
});

describe('pickupInputOf (nút Chi tiết)', () => {
  it('điền form Rước liền từ dòng: SĐT phụ nối bằng dấu phẩy, số khách = guestCount, ngày rước = pickupDay, mã điểm dừng để form tự khớp', () => {
    const r = row({ phoneExtra: ['0911111111', '0922222222'], guestCount: 3, dropoffAddress: '2 Hai Bà Trưng', note: 'gọi trước' });
    expect(pickupInputOf(r)).toEqual({
      customerName: 'Nguyễn Đức',
      phone: '0901234567',
      phoneExtra: '0911111111, 0922222222',
      ticketCount: 3,
      pickupDate: '2026-10-28',
      fromStationId: 1,
      pickupAddress: '1 Lê Lợi',
      pickupStopId: null,
      toStationId: 2,
      dropoffAddress: '2 Hai Bà Trưng',
      dropoffStopId: null,
      note: 'gọi trước',
    });
    expect(validatePickup(pickupInputOf(r))).toEqual({});
  });
});

describe('printTargets', () => {
  it('giữ cả chặng đón lẫn chặng trả, theo ticket_id, không có yêu cầu rước', () => {
    expect(
      printTargets([
        { leg: 'pickup', ticketId: 5 },
        { leg: 'dropoff', ticketId: 5 },
        { leg: 'dropoff', ticketId: 6 },
      ]),
    ).toEqual([
      { ticketId: 5, pickupRequestId: null, leg: 'pickup' },
      { ticketId: 5, pickupRequestId: null, leg: 'dropoff' },
      { ticketId: 6, pickupRequestId: null, leg: 'dropoff' },
    ]);
  });
  it('không chọn gì → không có gì để ghi', () => expect(printTargets([])).toEqual([]));
});

describe('mergeGroupRows — gộp vé nhóm ở trang Trung chuyển Admin', () => {
  const tk = (id: number, seat: string, o: Partial<TransshipRow> = {}) =>
    row({ key: `T:${id}`, ticketId: id, ticketNo: `SGCD-${id}`, ticketStatus: 'sold', pickupRequestId: null, groupTicketId: 7, tripId: 1, seatCodes: [seat], soldAt: 5000, pickup: { ...emptyLeg(), ticketPrintedAt: 4000 }, ...o });
  const printed = { ...emptyLeg(), ticketPrintedAt: 9000 };
  const driver = { ...emptyLeg(), driverId: 3, driverName: 'Bình', status: 'enroute' as const };

  it('cùng nhóm, giống hệt nhau → một dòng: ghế nối theo thứ tự, số khách cộng, members giữ từng vé', () => {
    const out = mergeGroupRows([tk(1, 'A10', { guestCount: 2 }), tk(2, 'A2'), tk(3, 'A3')]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ key: 'T:1', seatCodes: ['A2', 'A3', 'A10'], guestCount: 4 });
    expect(membersOf(out[0]).map((m) => m.ticketId)).toEqual([1, 2, 3]);
  });
  it('chỉ cần một vé khác trạng thái thao tác (tài xế / đã in / ghi chú) → tách dòng', () => {
    expect(mergeGroupRows([tk(1, 'A1'), tk(2, 'A2', { pickup: driver })])).toHaveLength(2);
    expect(mergeGroupRows([tk(1, 'A1', { pickup: printed }), tk(2, 'A2')])).toHaveLength(2);
    expect(mergeGroupRows([tk(1, 'A1', { pickup: { ...emptyLeg(), officeNote: 'gọi trước' } }), tk(2, 'A2')])).toHaveLength(2);
    expect(mergeGroupRows([tk(1, 'A1'), tk(2, 'A2', { note: 'đón sớm' })])).toHaveLength(2);
  });
  it('không gộp: khác nhóm, không có nhóm, khác phơi, khách Rước liền, chưa có vé', () => {
    expect(mergeGroupRows([tk(1, 'A1'), tk(2, 'A2', { groupTicketId: 8 })])).toHaveLength(2);
    expect(mergeGroupRows([tk(1, 'A1', { groupTicketId: null }), tk(2, 'A2', { groupTicketId: null })])).toHaveLength(2);
    expect(mergeGroupRows([tk(1, 'A1'), tk(2, 'A2', { tripId: 2 })])).toHaveLength(2);
    expect(mergeGroupRows([tk(1, 'A1', { pickupRequestId: 4 }), tk(2, 'A2', { pickupRequestId: 4 })])).toHaveLength(1); // vé của cùng một khách Rước liền gộp (C20)
    expect(mergeGroupRows([tk(1, 'A1', { pickupRequestId: 4 }), tk(2, 'A2', { pickupRequestId: 5 })])).toHaveLength(2);
    expect(mergeGroupRows([row({}), row({})])).toHaveLength(2);
  });
  it('dòng không gộp: membersOf chỉ có chính nó; tìm theo mã vé của vé nằm trong dòng gộp', () => {
    const single = tk(9, 'B1', { groupTicketId: null });
    expect(membersOf(single)).toEqual([single]);
    const merged = mergeGroupRows([tk(1, 'A1'), tk(2, 'A2')]);
    expect(filterRows(merged, 'all', { ...EMPTY_FILTERS, search: 'SGCD-2' }, '')).toHaveLength(1);
  });
});
