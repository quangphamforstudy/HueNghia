import { describe, expect, it } from 'vitest';
import {
  canBookSegment,
  doublePrice,
  freeSegments,
  isSegmentedSeat,
  planCancel as planCancelSeg,
  seatFreeFor,
  seatHeldByOther,
  segmentFor,
  stopSeq,
  driversToNotify,
  fareOf,
  hasDoubleSeat,
  mergeSubOrder,
  moveId,
  normalizePhone,
  onlinePendingNote,
  planCancel,
  resolveStopId,
  routeStopCounts,
  savedPaxOrder,
  seatQrText,
  seatView,
  soldByLabel,
  bookedByLabel,
  boardableItems,
  findStationByName,
  hourSlotOf,
  pickableTrips,
  shuttleTicketPrinted,
  sortPaxRows,
  sortTripsForList,
  tripServes,
  shuttleWarnings,
  stationOfStop,
  stopNamesFor,
  mergePaxRows,
  mergeReprints,
  ticketNosText,
  createdTicketOf,
  transferScope,
  tripStats,
  visibleTrips,
} from './lib';
import type { BookingTrip, RouteStop, StopOption, Ticket, TicketReprint, TripSeat } from './types';
import { validateTicket } from './validation';
import type { TicketFormInput } from './types';

const seat = (code: string, ticketId: number | null): TripSeat => ({
  tickets: ticketId == null ? [] : [{ ticketId, fromSeq: null, toSeq: null }],
  seatCode: code,
  label: '',
  floorType: 'down',
  isHidden: false,
  sortOrder: 0,
  price: 100,
  ticketId,
});
const ticket = (id: number, o: Partial<Ticket>): Ticket => ({
  id,
  ticketNo: `SGCD-${id}`,
  status: 'hold',
  groupTicketId: null,
  customerName: '',
  phone: '',
  phoneExtra: [],
  shuttleDrivers: [],
  shuttlePrintedLegs: [],
  guestType: 'Khách trạm',
  firstStop: '',
  lastStop: '',
  fromStationId: null,
  toStationId: null,
  pickupAddress: '',
  pickupStopId: null,
  dropoffStopId: null,
  dropoffAddress: '',
  hasLuggage: false,
  luggageNote: '',
  note: '',
  unitPrice: 100,
  isDoubleSeat: false,
  zeroPriceReason: '',
  agentId: null,
  agentName: '',
  seatCodes: [],
  depositAmount: 0,
  depositMethod: null,
  paidAmount: 0,
  totalAmount: 0,
  remainingAmount: 0,
  bookedByName: '',
  bookedByCode: '',
  soldByName: '',
  soldByCode: '',
  historyCount: 0,
  createdAt: id,
  updatedAt: id,
  paxOrder: null,
  channel: 'counter',
  onlinePending: false,
  holdExpiresAt: null,
  paymentOrderId: null,
  ...o,
});

describe('normalizePhone (B14)', () => {
  it('lấy số đầu, bỏ khoảng trắng . -, +84 → 0', () => {
    expect(normalizePhone('+84 912.345-678, 0988')).toBe('0912345678');
    expect(normalizePhone('')).toBe('');
  });
});

describe('planCancel (B9)', () => {
  it('hủy một phần: chỉ hoàn phần đã thu vượt tiền vé còn lại', () => {
    const t = ticket(1, { seatCodes: ['A1', 'A2'], paidAmount: 150, totalAmount: 200 });
    const p = planCancel([t], [seat('A1', 1), seat('A2', 1)], ['A1']);
    expect(p.tickets[0]).toMatchObject({ whole: false, remainSeats: 1 });
    expect(p.refundMax).toBe(50);
    expect(p.moves).toEqual([]);
  });

  it('hủy hẳn vé trong nhóm: cọc chuyển cho vé hold còn nợ (tối đa số còn nợ), phần dư mới hoàn; vé sold không nhận', () => {
    const a = ticket(1, { groupTicketId: 1, seatCodes: ['A1'], paidAmount: 100, totalAmount: 100 });
    const sold = ticket(2, { groupTicketId: 1, status: 'sold', seatCodes: ['A2'], paidAmount: 100, totalAmount: 100 });
    const b = ticket(3, { groupTicketId: 1, seatCodes: ['A3'], paidAmount: 40, totalAmount: 100 });
    const p = planCancel([a, sold, b], [seat('A1', 1), seat('A2', 2), seat('A3', 3)], ['A1']);
    expect(p.moves).toEqual([{ fromTicketId: 1, toTicketId: 3, toTicketNo: 'SGCD-3', amount: 60 }]);
    expect(p.refundMax).toBe(40);
    expect(p.hasSold).toBe(false);
  });
});

describe('tripStats (B6)', () => {
  it('đã thu chỉ tính tiền thật đã thu, không cộng cả vé hold', () => {
    const t1 = ticket(1, { status: 'sold', seatCodes: ['A1'], paidAmount: 100, totalAmount: 100 });
    const t2 = ticket(2, { seatCodes: ['A2'], paidAmount: 30, totalAmount: 100 });
    const st = tripStats({ seats: [seat('A1', 1), seat('A2', 2), seat('A3', null)], tickets: [t1, t2] });
    expect(st).toMatchObject({ total: 3, booked: 2, sold: 1, totalAmount: 200, paid: 130, unpaid: 70 });
  });
});

describe('validateTicket (B4, B29)', () => {
  const form = (o: Partial<TicketFormInput> = {}): TicketFormInput => ({
    customerName: '',
    phone: '0912345678',
    phoneExtra: [],
    guestType: 'Khách trạm',
    fromStationId: 1,
    toStationId: 2,
    firstStop: 'A',
    lastStop: 'B',
    pickupAddress: '',
    pickupStopId: null,
    dropoffStopId: null,
    dropoffAddress: '',
    hasLuggage: false,
    luggageNote: '',
    note: '',
    agentId: null,
    unitPrice: 100,
    isDoubleSeat: false,
    zeroPriceReason: '',
    ...o,
  });
  const settings = { requirePhone: true, requireName: false };

  it('mặc định: SĐT bắt buộc, tên không', () => {
    expect(validateTicket(form(), { settings, seatCount: 1, depositAmount: 0 })).toEqual({});
    expect(validateTicket(form({ phone: '' }), { settings, seatCount: 1, depositAmount: 0 }).phone).toBeTruthy();
  });

  it('sửa vé cũ không có SĐT thì không đòi SĐT', () => {
    expect(validateTicket(form({ phone: '' }), { settings, seatCount: 1, depositAmount: 0, editing: { phone: '', customerName: '' } })).toEqual({});
  });

  it('Rước đường cần địa điểm rước + trạm đi; giá 0đ cần lý do; cọc ≤ đơn giá × số ghế', () => {
    const e = validateTicket(form({ guestType: 'Rước đường', firstStop: '', unitPrice: 0 }), { settings, seatCount: 2, depositAmount: 1 });
    expect(Object.keys(e).sort()).toEqual(['deposit', 'firstStop', 'pickupAddress', 'zeroPriceReason']);
    expect(validateTicket(form(), { settings, seatCount: 2, depositAmount: 200 })).toEqual({});
  });

  it('trạm phải chọn từ danh sách của phơi, trạm đến khác trạm đi (cùng quy tắc form Rước liền)', () => {
    const ctx = { settings, seatCount: 1, depositAmount: 0 };
    expect(validateTicket(form({ toStationId: null }), ctx).lastStop).toMatch(/không có trong danh sách/);
    expect(validateTicket(form({ fromStationId: null }), ctx).firstStop).toMatch(/không có trong danh sách/);
    expect(validateTicket(form({ firstStop: '', fromStationId: null }), ctx)).toEqual({});
    expect(validateTicket(form({ toStationId: 1 }), ctx).lastStop).toBe('Trạm đến phải khác trạm đi.');
    // Luật 15/11/2026: có lộ trình thì bắt buộc đúng chiều (trạm đến đứng sau trạm đi).
    const routeStops = [{ stationId: 1 }, { stationId: 3 }, { stationId: 2 }];
    expect(validateTicket(form(), { ...ctx, routeStops })).toEqual({});
    expect(validateTicket(form({ fromStationId: 3, toStationId: 2 }), { ...ctx, routeStops })).toEqual({});
    expect(validateTicket(form({ fromStationId: 2, toStationId: 3 }), { ...ctx, routeStops }).lastStop).toMatch(/đi đúng chiều/);
  });
});

describe('cảnh báo tài xế trung chuyển khi hủy / chuyển một phần ghế (TC-16 a)', () => {
  const drv = (leg: 'pickup' | 'dropoff', done: boolean) => ({ leg, name: 'Hải', phone: '0903555111', done });
  it('chặng đón chưa done và chặng trả đều cần báo; chặng đón đã Đã đón thì không', () => {
    expect(driversToNotify({ shuttleDrivers: [drv('pickup', false), drv('dropoff', true)] })).toHaveLength(2);
    expect(driversToNotify({ shuttleDrivers: [drv('pickup', true)] })).toHaveLength(0);
    expect(driversToNotify({ shuttleDrivers: [] })).toHaveLength(0);
  });
  it('hủy hẳn → "khách đã hủy", hủy bớt / chuyển một phần → "đổi số khách"; vé không có tài xế thì không có dòng', () => {
    const t = { ticketNo: 'SGCD-7', shuttleDrivers: [drv('pickup', false)] };
    expect(shuttleWarnings([{ ticket: t, whole: true }])[0]).toMatch(/khách đã hủy/);
    expect(shuttleWarnings([{ ticket: t, whole: false }])[0]).toMatch(/đổi số khách/);
    expect(shuttleWarnings([{ ticket: t, whole: true }])[0]).toContain('Hải – 0903555111');
    expect(shuttleWarnings([{ ticket: { ticketNo: 'SGCD-8', shuttleDrivers: [] }, whole: true }])).toEqual([]);
  });
});

describe('điểm dừng gợi ý (ERD_DatVe C29)', () => {
  const stops: StopOption[] = [
    { id: 1, stationId: 1, name: 'Ngã tư Bảy Hiền' },
    { id: 2, stationId: 1, name: 'Công viên Hoàng Văn Thụ' },
    { id: 3, stationId: 2, name: 'Ngã tư Thủ Đức' },
    { id: 4, stationId: 2, name: 'Ngã tư Bảy Hiền' },
  ];
  it('gợi ý theo trạm; chưa biết trạm thì gợi ý tất cả, không trùng tên', () => {
    expect(stopNamesFor(stops, 1)).toEqual(['Ngã tư Bảy Hiền', 'Công viên Hoàng Văn Thụ']);
    expect(stopNamesFor(stops, null)).toEqual(['Ngã tư Bảy Hiền', 'Công viên Hoàng Văn Thụ', 'Ngã tư Thủ Đức']);
    expect(stopNamesFor(stops, 99)).toEqual([]);
  });
  it('chỉ khớp đúng tên điểm dừng của trạm (không phân biệt hoa thường, bỏ khoảng trắng thừa); gõ tay không khớp thì null', () => {
    expect(resolveStopId(stops, 1, '  ngã tư bảy hiền ')).toBe(1);
    expect(resolveStopId(stops, 2, 'Ngã tư Bảy Hiền')).toBe(4);
    expect(resolveStopId(stops, 1, 'Ngã tư Thủ Đức')).toBeNull();
    expect(resolveStopId(stops, 1, 'gần Bảy Hiền')).toBeNull();
    expect(resolveStopId(stops, 1, '')).toBeNull();
  });
  it('trạm của điểm dừng: ưu tiên trạm đang chọn, không có điểm dừng khớp thì null', () => {
    expect(stationOfStop(stops, 'Ngã tư Bảy Hiền', 2)).toBe(2);
    expect(stationOfStop(stops, 'Ngã tư Bảy Hiền')).toBe(1);
    expect(stationOfStop(stops, 'Chỗ lạ')).toBeNull();
  });
});

describe('seatView boarded', () => {
  const t = ticket(1, { status: 'sold' });
  const map = new Map([[1, t]]);
  it('ghế có vé và boardedAt → boarded; chưa quét → theo trạng thái vé; ghế trống bỏ qua boardedAt', () => {
    expect(seatView({ ...seat('A1', 1), boardedAt: '2026-11-01T07:00:00Z' }, map)).toBe('boarded');
    expect(seatView(seat('A1', 1), map)).toBe('sold');
    expect(seatView({ ...seat('A2', null), boardedAt: '2026-11-01T07:00:00Z' }, map)).toBe('empty');
  });
});

describe('pickableTrips (danh sách phơi để chọn)', () => {
  const trip = (id: number, departTime: string, extra: Record<string, unknown> = {}) =>
    ({
      id,
      departDate: '2026-11-09',
      departTime,
      status: 'open',
      sellLocked: false,
      name: `P${id}`,
      plate: '',
      vehicleTypeName: '',
      routeLabel: '',
      fromStationId: 1,
      toStationId: 3,
      boardStationIds: [],
      alightStationIds: [],
      routeStationIds: [1, 2, 3],
      ...extra,
    }) as never as Parameters<typeof pickableTrips>[0][number];
  const now = new Date('2026-11-09T10:31:00').getTime();
  const list = [
    trip(1, '08:30'), // quá giờ 2 tiếng → xuống cuối
    trip(2, '11:00'),
    trip(3, '14:00', { routeStationIds: [5, 6] }), // không đi qua trạm của khách
    trip(4, '12:00', { status: 'cancelled' }),
    trip(5, '13:00', { sellLocked: true }),
  ];
  const ids = (xs: Array<{ id: number }>) => xs.map((x) => x.id);
  it('bỏ phơi hủy, chỉ giữ phơi đi được, quá giờ xuống cuối', () => {
    const r = pickableTrips(list, { fromId: 1, toId: 3, showAll: false }, now);
    expect(ids(r.base)).toEqual([1, 2, 3, 5]);
    expect(ids(r.fit)).toEqual([1, 2, 5]);
    expect(ids(r.shown)).toEqual([2, 5, 1]);
  });
  it('showAll hiện cả phơi không đi được; onlySellable bỏ phơi khóa bán; khung giờ; từ khóa', () => {
    expect(ids(pickableTrips(list, { fromId: 1, toId: 3, showAll: true }, now).shown)).toEqual([2, 5, 3, 1]);
    expect(ids(pickableTrips(list, { fromId: 1, toId: 3, showAll: false, onlySellable: true }, now).shown)).toEqual([2, 1]);
    expect(ids(pickableTrips(list, { fromId: 1, toId: 3, showAll: true, hour: 'afternoon' }, now).shown)).toEqual([5, 3]);
    expect(ids(pickableTrips(list, { fromId: 1, toId: 3, showAll: true, keyword: ' p2 ' }, now).shown)).toEqual([2]);
  });
  it('hourSlotOf / findStationByName', () => {
    expect(['00:00', '11:59', '12:00', '17:59', '18:00'].map(hourSlotOf)).toEqual(['morning', 'morning', 'afternoon', 'afternoon', 'evening']);
    expect(findStationByName([{ id: 1, name: 'Bến Xe A' } as never], '  bến xe a ')?.id).toBe(1);
    expect(findStationByName([], 'x')).toBeNull();
  });
});

describe('boardableItems (xác nhận lên xe thủ công)', () => {
  const st = (ticketId: number, boardedAt: string | null = null) => ({ ticketId, fromSeq: null, toSeq: null, boardedAt });
  const seats = [
    { ...seat('A1', 1), tickets: [st(1)] },
    { ...seat('A2', 2), tickets: [st(2)], boardedAt: '2026-11-01T07:00:00Z' }, // đã lên xe (vé đầu)
    { ...seat('A3', 3), tickets: [st(3)] }, // vé đặt, chưa bán
    { ...seat('A4', 4), tickets: [st(4, '2026-11-01T07:00:00Z'), st(5)] }, // nối tuyến: vé 4 đã lên, vé 5 chưa
  ];
  const tickets = [
    { id: 1, status: 'sold' as const },
    { id: 2, status: 'sold' as const },
    { id: 3, status: 'hold' as const },
    { id: 4, status: 'sold' as const },
    { id: 5, status: 'sold' as const },
  ];
  it('chỉ vé đã bán và chưa lên xe; ghế nối tuyến xét từng vé', () => {
    expect(boardableItems(seats, tickets, ['A1', 'A2', 'A3', 'A4'])).toEqual([
      { ticketId: 1, seatCode: 'A1' },
      { ticketId: 5, seatCode: 'A4' },
    ]);
  });
  it('chỉ xét vé nằm trong lượt chọn và ghế có trong sơ đồ', () => {
    expect(boardableItems(seats, [tickets[3]], ['A4', 'Z9'])).toEqual([]);
  });
});

describe('shuttleTicketPrinted', () => {
  it('theo chặng hoặc bất kỳ chặng nào', () => {
    expect(shuttleTicketPrinted({ shuttlePrintedLegs: [] })).toBe(false);
    expect(shuttleTicketPrinted({ shuttlePrintedLegs: ['dropoff'] })).toBe(true);
    expect(shuttleTicketPrinted({ shuttlePrintedLegs: ['dropoff'] }, 'pickup')).toBe(false);
    expect(shuttleTicketPrinted({ shuttlePrintedLegs: ['pickup', 'dropoff'] }, 'dropoff')).toBe(true);
  });
});

describe('ghế đôi theo bảng giá của loại xe', () => {
  const fares = [
    { fromStationId: 1, toStationId: 2, price: 230_000, doubleSeatPrice: 0 }, // giường 34 chỗ: chỉ có giá đơn
    { fromStationId: 1, toStationId: 3, price: 230_000, doubleSeatPrice: 400_000 }, // phòng 24 chỗ: có giá đôi
  ];
  it('giá đôi 0 → không có ghế đôi (không nhân đôi giá đơn thành 460.000)', () => {
    const f = fareOf(fares, 1, 2);
    expect(hasDoubleSeat(f)).toBe(false);
    expect(doublePrice(f!)).toBe(0);
  });
  it('có giá đôi → bán ghế đôi theo đúng giá đó', () => {
    const f = fareOf(fares, 1, 3);
    expect(hasDoubleSeat(f)).toBe(true);
    expect(doublePrice(f!)).toBe(400_000);
  });
  it('cặp trạm chưa có giá → không có ghế đôi', () => {
    expect(hasDoubleSeat(fareOf(fares, 2, 3))).toBe(false);
  });
});

describe('lộ trình phơi', () => {
  it('đếm khách lên / xuống theo ghế; khớp theo tên khi thiếu id; vé lạ vào unmatched', () => {
    const stops: RouteStop[] = [
      { stationId: 2, name: 'Miền Đông', kind: 'start' },
      { stationId: 4, name: 'Cần Thơ', kind: 'pickup' },
      { stationId: 5, name: 'Long Xuyên', kind: 'end' },
    ];
    const r = routeStopCounts(stops, [
      ticket(1, { fromStationId: 2, toStationId: 5, seatCodes: ['A10', 'A2'] }),
      ticket(2, { fromStationId: 4, toStationId: 5, seatCodes: ['B1'] }),
      ticket(3, { firstStop: 'cần thơ ', lastStop: 'Long Xuyên', seatCodes: ['B2'] }),
      ticket(4, { fromStationId: 9, toStationId: 4, seatCodes: ['B3'] }),
    ]);
    expect(r.rows.map((x) => [x.up, x.down])).toEqual([
      [2, 0],
      [2, 1],
      [0, 4],
    ]);
    expect(r.rows[0].upSeats).toEqual(['A2', 'A10']);
    expect(r.unmatched).toEqual({ up: 1, down: 0 });
  });
});

describe('tripServes — phơi phù hợp với trạm của khách (luật 15/11/2026: mọi trạm trên lộ trình lên / xuống được, đúng chiều)', () => {
  // Lộ trình 2 (Miền Đông) → 1 (508) → 4 (Cần Thơ) → 5 (Long Xuyên).
  const withRoute = { fromStationId: 2, toStationId: 5, boardStationIds: [2, 1, 4], alightStationIds: [1, 4, 5], routeStationIds: [2, 1, 4, 5] };
  // Backend cũ: chưa có lộ trình, trạm nhận thêm 508 chỉ nằm ở danh sách lên.
  const legacy = { fromStationId: 2, toStationId: 5, boardStationIds: [2, 1, 4], alightStationIds: [4, 5], routeStationIds: null };

  it('có lộ trình: mọi trạm lên / xuống được, kể cả trạm nhận thêm; bắt buộc đúng chiều', () => {
    expect(tripServes(withRoute, 2, 1)).toBe(true); // Miền Đông → 508 (trạm nhận thêm trả khách được)
    expect(tripServes(withRoute, 1, 4)).toBe(true);
    expect(tripServes(withRoute, 2, 5)).toBe(true);
    expect(tripServes(withRoute, 1, 2)).toBe(false); // ngược chiều
    expect(tripServes(withRoute, 5, 4)).toBe(false); // trạm cuối không lên
    expect(tripServes(withRoute, 4, 4)).toBe(false);
    expect(tripServes(withRoute, 3, 5)).toBe(false); // không trên lộ trình
    expect(tripServes(withRoute, null, 2)).toBe(false); // trạm đầu không xuống
    expect(tripServes(withRoute, 5, null)).toBe(false);
    expect(tripServes(withRoute, null, 1)).toBe(true);
    expect(tripServes(withRoute, null, null)).toBe(true);
  });

  it('backend chưa trả lộ trình: trạm của phơi = lên ∪ xuống ∪ hai đầu; chặn được hai đầu, chưa kiểm chiều giữa các trạm giữa', () => {
    expect(tripServes(legacy, 2, 1)).toBe(true); // 508 chỉ có ở danh sách lên nhưng vẫn là trạm phơi đi qua
    expect(tripServes(legacy, 2, 5)).toBe(true);
    expect(tripServes(legacy, 5, 2)).toBe(false);
    expect(tripServes(legacy, 3, 5)).toBe(false);
    expect(tripServes(legacy, null, 6)).toBe(false);
    expect(tripServes(legacy, 1, null)).toBe(true);
  });
});

describe('sắp xếp danh sách hành khách', () => {
  const row = (id: number, o: Partial<Ticket> = {}) => ({ ticket: ticket(id, o), seatCodes: [`A${id}`] });
  const ids = (rows: { ticket: Ticket }[]) => rows.map((r) => r.ticket.id);
  const stops: RouteStop[] = [
    { stationId: 10, name: 'Huế', kind: 'start' },
    { stationId: 20, name: 'Đà Nẵng', kind: 'pickup' },
    { stationId: 30, name: 'Sài Gòn', kind: 'end' },
  ];
  const rows = [
    row(1, { fromStationId: 20, toStationId: 30, createdAt: 300, customerName: 'Bình', remainingAmount: 0 }),
    row(2, { fromStationId: 10, toStationId: 30, createdAt: 100, customerName: 'An', remainingAmount: 50 }),
    row(3, { firstStop: 'Huế', lastStop: 'Đà Nẵng', createdAt: null, customerName: 'Chi', remainingAmount: 200 }),
  ];

  it('theo ghế giữ nguyên; theo lộ trình: trạm đi rồi trạm đến (khớp tên khi thiếu id)', () => {
    expect(ids(sortPaxRows(rows, 'seat', stops))).toEqual([1, 2, 3]);
    expect(ids(sortPaxRows(rows, 'route', stops))).toEqual([3, 2, 1]);
  });
  it('theo thời gian đặt (thiếu giờ xuống cuối), tên, còn nợ', () => {
    expect(ids(sortPaxRows(rows, 'booked', stops))).toEqual([2, 1, 3]);
    expect(ids(sortPaxRows(rows, 'name', stops))).toEqual([2, 1, 3]);
    expect(ids(sortPaxRows(rows, 'debt', stops))).toEqual([3, 2, 1]);
  });
  it('thủ công: theo mảng id, vé chưa có thứ tự xuống cuối', () => {
    expect(ids(sortPaxRows(rows, 'manual', stops, [3, 1]))).toEqual([3, 1, 2]);
  });
  it('thứ tự đã lưu: null khi chưa sắp; vé mới (null) xuống cuối', () => {
    expect(savedPaxOrder(rows)).toBeNull();
    expect(savedPaxOrder([row(1, { paxOrder: 2 }), row(2), row(3, { paxOrder: 1 })])).toEqual([3, 1, 2]);
  });
  it('moveId: thả lên dòng nào thì chiếm chỗ dòng đó', () => {
    expect(moveId([1, 2, 3, 4], 1, 3)).toEqual([2, 3, 1, 4]);
    expect(moveId([1, 2, 3, 4], 4, 2)).toEqual([1, 4, 2, 3]);
    expect(moveId([1, 2, 3], 9, 2)).toEqual([1, 2, 3]);
  });
  it('mergeSubOrder: nhóm con đổi chỗ trong các vị trí của nó, vé khác đứng yên', () => {
    expect(mergeSubOrder([1, 2, 3, 4, 5], [5, 2])).toEqual([1, 5, 3, 4, 2]);
  });
});

describe('thứ tự danh sách phơi (Zone 1)', () => {
  const at = (hhmm: string) => new Date(`2026-11-09T${hhmm}:00`).getTime();
  const trip = (id: number, time: string, status: 'open' | 'departed' | 'reopened' | 'cancelled' = 'open') => ({
    id,
    departDate: '2026-11-09',
    departTime: time,
    status,
  });
  const ids = (list: { id: number }[]) => list.map((t) => t.id);

  it('phơi còn bán theo giờ; đã khởi hành / đã hủy / quá giờ 2 tiếng chưa khởi hành xuống cuối (cũng theo giờ)', () => {
    const list = [
      trip(1, '05:00'),
      trip(2, '09:00', 'departed'),
      trip(3, '11:00'),
      trip(4, '07:00', 'cancelled'),
      trip(5, '08:30'),
      trip(6, '06:00', 'reopened'),
    ];
    // 10:31: phơi 05:00 quá 5 tiếng, phơi 08:30 mới quá 2 tiếng 1 phút → cả hai xuống cuối; Re-open vẫn ở trên.
    expect(ids(sortTripsForList(list, at('10:31')))).toEqual([6, 3, 1, 4, 5, 2]);
    // 10:29: phơi 08:30 chưa quá 2 tiếng → vẫn ở trên.
    expect(ids(sortTripsForList(list, at('10:29')))).toEqual([6, 5, 3, 1, 4, 2]);
  });
});

describe('nối tuyến: vé theo chặng trên một ghế (lộ trình A0 → B1 → C2 → D3)', () => {
  const LAST = 3;
  const seg = (ticketId: number, fromSeq: number | null, toSeq: number | null) => ({ ticketId, fromSeq, toSeq });
  const seatOf = (...tickets: ReturnType<typeof seg>[]) => ({ tickets });

  it('chặng trống: ghế trống = cả tuyến; vé A → B để trống B → D; hai vé chừa khoảng B → C', () => {
    expect(freeSegments(seatOf(), LAST)).toEqual([{ from: 0, to: 3 }]);
    expect(freeSegments(seatOf(seg(1, 0, 1)), LAST)).toEqual([{ from: 1, to: 3 }]);
    expect(freeSegments(seatOf(seg(1, 0, 1), seg(2, 2, 3)), LAST)).toEqual([{ from: 1, to: 2 }]);
    expect(freeSegments(seatOf(seg(1, 1, 3)), LAST)).toEqual([{ from: 0, to: 1 }]); // chiều ngược: B → D có sẵn, còn A → B
    expect(freeSegments(seatOf(seg(1, null, null)), LAST)).toEqual([]); // backend cũ / vé không mã trạm = cả tuyến
  });
  it('đặt được khi không chồng chặng (xuống B rồi lên ở B không tính là chồng)', () => {
    const s = seatOf(seg(1, 0, 1));
    expect(canBookSegment(s, { from: 1, to: 3 }, LAST)).toBe(true);
    expect(canBookSegment(s, { from: 0, to: 2 }, LAST)).toBe(false);
    expect(canBookSegment(s, { from: 2, to: 2 }, LAST)).toBe(false);
    expect(canBookSegment(seatOf(seg(1, null, null)), { from: 1, to: 3 }, LAST)).toBe(false);
  });
  it('thẻ nhiều chặng: có vé nhưng còn chặng trống, hoặc nhiều vé; vé cả tuyến / ghế trống thì không', () => {
    expect(isSegmentedSeat(seatOf(seg(1, 0, 1)), LAST)).toBe(true);
    expect(isSegmentedSeat(seatOf(seg(1, 0, 1), seg(2, 1, 3)), LAST)).toBe(true);
    expect(isSegmentedSeat(seatOf(seg(1, 0, 3)), LAST)).toBe(false);
    expect(isSegmentedSeat(seatOf(), LAST)).toBe(false);
  });
  it('vị trí trạm trong lộ trình; trạm ngoài lộ trình / chưa có mã → null', () => {
    const stops = [{ stationId: 10 }, { stationId: 20 }, { stationId: 30 }];
    expect(stopSeq(stops, 20)).toBe(1);
    expect(stopSeq(stops, 99)).toBeNull();
    expect(stopSeq(stops, null)).toBeNull();
  });
  it('hủy trên ghế nối tuyến: chỉ hủy đúng vé được chọn', () => {
    const t1 = ticket(1, { seatCodes: ['A1'], totalAmount: 100, unitPrice: 100 });
    const t2 = ticket(2, { seatCodes: ['A1'], totalAmount: 100, unitPrice: 100 });
    const a1 = { ...seat('A1', 1), tickets: [seg(1, 0, 1), seg(2, 1, 3)] };
    expect(planCancelSeg([t1, t2], [a1], ['A1'], 2).tickets.map((x) => x.ticket.id)).toEqual([2]);
    expect(planCancelSeg([t1, t2], [a1], ['A1']).tickets.map((x) => x.ticket.id)).toEqual([1]);
  });
});

describe('seatQrText — chữ QR của một vé trên một ghế', () => {
  const base = { seatCode: 'A1', label: '', floorType: 'down', isHidden: false, sortOrder: 1, price: 0 } as const;
  const seats: TripSeat[] = [
    {
      ...base,
      ticketId: 1,
      qrText: 'Q-1',
      tickets: [
        { ticketId: 1, fromSeq: 0, toSeq: 1, qrText: 'Q-1' },
        { ticketId: 2, fromSeq: 1, toSeq: 2, qrText: 'Q-2' },
      ],
    },
    { ...base, seatCode: 'A2', ticketId: 3, qrText: 'Q-3', tickets: [{ ticketId: 3, fromSeq: null, toSeq: null }] },
  ];
  it('ghế nối tuyến: lấy QR đúng vé; ghế thường: QR của ghế', () => {
    expect(seatQrText(seats, 'A1', 2)).toBe('Q-2');
    expect(seatQrText(seats, 'A1', 1)).toBe('Q-1');
    expect(seatQrText(seats, 'A2', 3)).toBe('Q-3');
  });
  it('ghế không giữ vé đó / không có ghế → null', () => {
    expect(seatQrText(seats, 'A2', 9)).toBeNull();
    expect(seatQrText(seats, 'Z9', 1)).toBeNull();
  });
});

describe('Chỉ định xe Rước liền: ghế còn trống chặng của khách (lộ trình A0 → B1 → C2 → D3)', () => {
  const LAST = 3;
  const STOPS = [{ stationId: 10 }, { stationId: 20 }, { stationId: 30 }, { stationId: 40 }];
  const seg = (ticketId: number, fromSeq: number | null, toSeq: number | null) => ({ ticketId, fromSeq, toSeq });
  const seatOf = (...tickets: ReturnType<typeof seg>[]) => ({ tickets });

  it('segmentFor: theo thứ tự lộ trình; thiếu trạm / ngoài lộ trình / đi ngược → null', () => {
    expect(segmentFor(STOPS, 20, 40)).toEqual({ from: 1, to: 3 });
    expect(segmentFor(STOPS, null, 40)).toBeNull();
    expect(segmentFor(STOPS, 20, 99)).toBeNull();
    expect(segmentFor(STOPS, 30, 20)).toBeNull();
    expect(segmentFor(STOPS, 20, 20)).toBeNull();
  });

  it('ghế trống hẳn luôn nhận; ghế có vé chặng khác (không chồng) nhận; chồng chặng thì không', () => {
    const bd = { from: 1, to: 3 };
    expect(seatFreeFor(seatOf(), bd, LAST, null)).toBe(true);
    expect(seatFreeFor(seatOf(seg(1, 0, 1)), bd, LAST, null)).toBe(true); // A → B rồi B → D: chạm đầu mút, không chồng
    expect(seatFreeFor(seatOf(seg(1, 0, 2)), bd, LAST, null)).toBe(false); // A → C chồng B → C
    expect(seatFreeFor(seatOf(seg(1, 0, 1), seg(2, 2, 3)), bd, LAST, null)).toBe(false);
    expect(seatFreeFor(seatOf(seg(1, null, null)), bd, LAST, null)).toBe(false); // vé cả tuyến (không có mã trạm)
  });

  it('không xác định được chặng → chỉ ghế không còn vé khác', () => {
    expect(seatFreeFor(seatOf(), null, LAST, null)).toBe(true);
    expect(seatFreeFor(seatOf(seg(1, 0, 1)), null, LAST, null)).toBe(false);
  });

  it('đổi chỉ định: bỏ qua vé hiện tại của khách', () => {
    const bd = { from: 1, to: 3 };
    expect(seatFreeFor(seatOf(seg(7, 1, 3)), bd, LAST, 7)).toBe(true);
    expect(seatFreeFor(seatOf(seg(7, 1, 3)), null, LAST, 7)).toBe(true);
    expect(seatFreeFor(seatOf(seg(7, 1, 3), seg(8, 0, 2)), bd, LAST, 7)).toBe(false);
  });
});

describe('seatHeldByOther: ghế người khác đang chọn / giữ', () => {
  const map = {
    holds: [
      { seatCode: 'A1', mine: false, byName: 'Lan', expiresAt: null },
      { seatCode: 'A2', mine: true, byName: 'Tôi', expiresAt: null },
      { seatCode: 'A3', mine: false, byName: 'Hoa', expiresAt: 1_000 },
    ],
  };
  it('chỉ lượt giữ của người khác, còn hạn', () => {
    expect(seatHeldByOther(map, 'A1', 2_000)?.byName).toBe('Lan');
    expect(seatHeldByOther(map, 'A2', 2_000)).toBeUndefined(); // của chính mình
    expect(seatHeldByOther(map, 'A3', 2_000)).toBeUndefined(); // đã hết hạn
    expect(seatHeldByOther(map, 'A3', 500)?.byName).toBe('Hoa');
    expect(seatHeldByOther(map, 'A9', 500)).toBeUndefined();
  });
});

describe('transferScope (C8)', () => {
  const grp = (id: number, code: string) => ticket(id, { groupTicketId: 1, seatCodes: [code] });
  const map = {
    seats: [seat('A1', 1), seat('A2', 2), seat('A3', 3), seat('A4', 4)],
    tickets: [grp(1, 'A1'), grp(2, 'A2'), grp(3, 'A3'), ticket(4, { seatCodes: ['A4'] })],
  };
  it('chọn đủ mọi ghế của nhóm → group', () => expect(transferScope(map, ['A1', 'A2', 'A3'])).toBe('group'));
  it('chọn thiếu ghế của nhóm → ticket', () => expect(transferScope(map, ['A1', 'A2'])).toBe('ticket'));
  it('vé không thuộc nhóm → ticket', () => expect(transferScope(map, ['A4'])).toBe('ticket'));
  it('chọn đúng một vé nối tuyến → ticket', () => expect(transferScope(map, ['A1', 'A2', 'A3'], 1)).toBe('ticket'));
});

describe('visibleTrips (Zone 1 đang hiện)', () => {
  const trip = (id: number, directionId: number, routeId: number, departTime: string, from: number, to: number) =>
    ({
      id,
      directionId,
      routeId,
      departTime,
      departDate: '2026-11-18',
      status: 'scheduled',
      fromStationId: from,
      toStationId: to,
      boardStationIds: [],
      alightStationIds: [],
      routeStationIds: null,
    }) as unknown as BookingTrip;
  const trips = [trip(1, 1, 1, '15:00', 10, 20), trip(2, 1, 1, '08:00', 10, 20), trip(3, 2, 2, '09:00', 30, 40)];
  const view = { dir: '', route: '', hour: null };
  const none = { fromStationId: null, toStationId: null };
  const now = new Date('2026-11-18T01:00:00').getTime();
  it('sắp theo giờ, phơi đầu là phơi sớm nhất', () => expect(visibleTrips(trips, view, none, now).map((t) => t.id)).toEqual([2, 3, 1]));
  it('lọc hướng / giờ', () => {
    expect(visibleTrips(trips, { ...view, dir: '2' }, none, now).map((t) => t.id)).toEqual([3]);
    expect(visibleTrips(trips, { ...view, hour: 15 }, none, now).map((t) => t.id)).toEqual([1]);
  });
  it('lọc trạm đi / đến; không khớp → rỗng', () => {
    expect(visibleTrips(trips, view, { fromStationId: 10, toStationId: 20 }, now).map((t) => t.id)).toEqual([2, 1]);
    expect(visibleTrips(trips, view, { fromStationId: 99, toStationId: 20 }, now)).toEqual([]);
  });
});

describe('mergePaxRows (gộp dòng vé nhóm cùng thông tin)', () => {
  const t = (id: number, code: string, o: Partial<Ticket> = {}) =>
    ticket(id, { groupTicketId: 1, customerName: 'Linh', phone: '0901', seatCodes: [code], totalAmount: 100, paidAmount: 0, remainingAmount: 100, ...o });
  const row = (x: Ticket) => ({ ticket: x, seatCodes: [...x.seatCodes] });
  it('cùng nhóm + cùng thông tin → một dòng, cộng ghế và tiền', () => {
    const rows = mergePaxRows([row(t(1, 'A1', { paidAmount: 100, remainingAmount: 0 })), row(t(2, 'A2')), row(t(3, 'A3'))]);
    expect(rows).toHaveLength(1);
    expect(rows[0].seatCodes).toEqual(['A1', 'A2', 'A3']);
    expect(rows[0].ticket.id).toBe(1);
    expect(rows[0].ticket.totalAmount).toBe(300);
    expect(rows[0].ticket.paidAmount).toBe(100);
    expect(rows[0].ticket.remainingAmount).toBe(200);
    expect(rows[0].tickets?.map((x) => x.id)).toEqual([1, 2, 3]);
  });
  it('khác giá vẫn gộp (dòng gộp cộng tiền); khác TRẠNG THÁI (đã bán / đang đặt) thì tách dòng', () => {
    expect(mergePaxRows([row(t(1, 'A1')), row(t(2, 'A2', { unitPrice: 50 }))])).toHaveLength(1);
    expect(mergePaxRows([row(t(1, 'A1', { status: 'sold' })), row(t(2, 'A2'))])).toHaveLength(2);
    expect(mergePaxRows([row(t(1, 'A1', { status: 'sold' })), row(t(2, 'A2')), row(t(3, 'A3', { status: 'sold' }))]).map((r) => r.seatCodes.join(','))).toEqual(['A1,A3', 'A2']);
  });
  it('khác thông tin (điểm trả, khách) → tách dòng riêng, giữ thứ tự', () => {
    const rows = mergePaxRows([row(t(1, 'A1')), row(t(2, 'A2', { dropoffAddress: 'Q9' })), row(t(3, 'A3')), row(t(4, 'A4', { customerName: 'Hà' }))]);
    expect(rows.map((r) => r.seatCodes.join(','))).toEqual(['A1,A3', 'A2', 'A4']);
  });
  it('vé không thuộc nhóm → không gộp dù cùng khách', () => {
    expect(mergePaxRows([row(t(1, 'A1', { groupTicketId: null })), row(t(2, 'A2', { groupTicketId: null }))])).toHaveLength(2);
  });
  it('khác nhóm → không gộp', () => {
    expect(mergePaxRows([row(t(1, 'A1')), row(t(2, 'A2', { groupTicketId: 9 }))])).toHaveLength(2);
  });
});

describe('ticketNosText / createdTicketOf (vé nhóm mỗi ghế một vé)', () => {
  it('báo mã vé và tìm vé của từng ghế', () => {
    const one = { ticketId: 1, ticketNo: 'SGCD-1', tickets: [] };
    const many = {
      ticketId: 1,
      ticketNo: 'SGCD-1',
      tickets: [
        { ticketId: 1, ticketNo: 'SGCD-1', seatCodes: ['A1'] },
        { ticketId: 2, ticketNo: 'SGCD-2', seatCodes: ['A2'] },
      ],
    };
    expect(ticketNosText(one)).toBe('vé SGCD-1');
    expect(ticketNosText(many)).toBe('2 vé SGCD-1, SGCD-2');
    expect(createdTicketOf(many, 'A2')).toMatchObject({ ticketId: 2, ticketNo: 'SGCD-2' });
    expect(createdTicketOf(one, 'A9')).toMatchObject({ ticketId: 1 });
  });
});

describe('khoá gộp chung giữa các màn + gom "In lại vé"', () => {
  const base = { groupTicketId: 7, customerName: 'Linh', phone: '0901', phoneExtra: [], guestType: 'Khách trạm' as const, firstStop: 'A', lastStop: 'B', fromStationId: 1, toStationId: 2, pickupAddress: '', dropoffAddress: '', note: '' };
  it('một nhóm có vé đã bán + vé đang đặt: phơi tách thành 2 dòng; cùng trạng thái thì cùng gộp', () => {
    const pax = (id: number, status: 'hold' | 'sold') => {
      const x = ticket(id, { ...base, status, seatCodes: [`A${id}`] });
      return { ticket: x, seatCodes: [...x.seatCodes] };
    };
    expect(mergePaxRows([pax(1, 'sold'), pax(2, 'hold')])).toHaveLength(2);
    expect(mergePaxRows([pax(1, 'hold'), pax(2, 'hold')])).toHaveLength(1);
  });

  const rp = (id: number, ticketNo: string, seat: string, o: Partial<TicketReprint> = {}): TicketReprint => ({
    id,
    ticketId: id,
    ticketNo,
    seatCodes: [seat],
    reason: 'Khách làm mất vé',
    printedAt: 1_700_000_000_000 + id, // cùng giây
    printedByName: 'Hoa',
    printedByCode: 'NV01',
    batchId: null,
    customerName: 'Linh',
    phone: '0901',
    firstStop: 'A',
    lastStop: 'B',
    ...o,
  });
  it('in lại 3 ghế một lần bấm (3 vé) → một dòng "A1, A2, A3"; ghế đếm theo ghế', () => {
    const rows = mergeReprints([rp(1, 'SGCD-1', 'A10'), rp(2, 'SGCD-2', 'A2'), rp(3, 'SGCD-3', 'A3')]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ ticketNo: 'SGCD-1, SGCD-2, SGCD-3', seatCodes: ['A2', 'A3', 'A10'] });
    expect(rows.reduce((n, r) => n + r.seatCodes.length, 0)).toBe(3);
  });
  it('có batchId: gom đúng theo mã lần bấm, không theo giây; khác batchId thì tách dù cùng giây', () => {
    const rows = mergeReprints([rp(1, 'a', 'A1', { batchId: 5 }), rp(2, 'b', 'A2', { batchId: 5, printedAt: 1_700_000_090_000 }), rp(3, 'c', 'A3', { batchId: 6 })]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ ticketNo: 'a, b', seatCodes: ['A1', 'A2'] });
  });
  it('khác giây in, khác lý do, khác người in, khác khách hoặc chưa có giờ in → không gộp', () => {
    expect(mergeReprints([rp(1, 'a', 'A1'), rp(2, 'b', 'A2', { printedAt: 1_700_000_005_000 })])).toHaveLength(2);
    expect(mergeReprints([rp(1, 'a', 'A1'), rp(2, 'b', 'A2', { reason: 'Rách vé' })])).toHaveLength(2);
    expect(mergeReprints([rp(1, 'a', 'A1'), rp(2, 'b', 'A2', { printedByCode: 'NV02' })])).toHaveLength(2);
    expect(mergeReprints([rp(1, 'a', 'A1'), rp(2, 'b', 'A2', { customerName: 'Hà' })])).toHaveLength(2);
    expect(mergeReprints([rp(1, 'a', 'A1', { printedAt: null }), rp(2, 'b', 'A2', { printedAt: null })])).toHaveLength(2);
  });
});

describe('soldByLabel (cột Người bán ở Lịch sử / Tìm kiếm vé)', () => {
  it('vé online đã bán hiện tag "Online" thay cho tài khoản hệ thống', () => {
    expect(soldByLabel({ channel: 'online', soldByCode: '', soldByName: 'system_online' })).toEqual({ text: 'Online', online: true });
  });
  it('vé quầy / đại lý / rước liền hiện mã nhân viên, không có mã thì tên', () => {
    expect(soldByLabel({ channel: 'counter', soldByCode: 'NV00002', soldByName: 'Lan' })).toEqual({ text: 'NV00002', online: false });
    expect(soldByLabel({ channel: 'pickup', soldByCode: '', soldByName: 'Hùng' })).toEqual({ text: 'Hùng', online: false });
    expect(soldByLabel({ channel: '', soldByCode: 'NV00003', soldByName: '' })).toEqual({ text: 'NV00003', online: false });
  });
  it('vé còn hold chưa có người bán: text rỗng (giao diện hiện "—"), kể cả vé online đang chờ thanh toán', () => {
    expect(soldByLabel({ channel: 'counter', soldByCode: '', soldByName: '' })).toEqual({ text: '', online: false });
    expect(soldByLabel({ channel: 'online', soldByCode: '', soldByName: '' })).toEqual({ text: '', online: false });
  });
});

describe('bookedByLabel (cột Người đặt ở Lịch sử / Tìm kiếm vé)', () => {
  it('vé online (kể cả đang chờ thanh toán) hiện tag "Online" thay cho tài khoản hệ thống', () => {
    expect(bookedByLabel({ channel: 'online', bookedByCode: '', bookedByName: 'system_online' })).toEqual({ text: 'Online', online: true });
  });
  it('vé quầy / đại lý hiện mã nhân viên, không có mã thì tên; chưa có người đặt thì rỗng', () => {
    expect(bookedByLabel({ channel: 'counter', bookedByCode: 'NV00002', bookedByName: 'Lan' })).toEqual({ text: 'NV00002', online: false });
    expect(bookedByLabel({ channel: 'pickup', bookedByCode: '', bookedByName: 'Hùng' })).toEqual({ text: 'Hùng', online: false });
    expect(bookedByLabel({ channel: 'online', bookedByCode: '', bookedByName: '' })).toEqual({ text: '', online: false });
  });
});

describe('onlinePendingNote', () => {
  it('nêu hạn giữ chỗ khi có và luôn nói nhân viên chỉ bán được', () => {
    expect(onlinePendingNote({ holdExpiresAt: 1 }, () => '10:15')).toContain('Hạn giữ chỗ đến 10:15');
    expect(onlinePendingNote({ holdExpiresAt: null }, () => '')).not.toContain('Hạn giữ chỗ');
    expect(onlinePendingNote({ holdExpiresAt: null }, () => '')).toContain('chỉ bán được');
  });
});
