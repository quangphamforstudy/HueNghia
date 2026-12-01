import { describe, expect, it } from 'vitest';
import {
  collectExpenses,
  isAdvanceAdjustment,
  emptyTotals,
  formatThousands,
  isShiftEmpty,
  manifestActions,
  parseThousands,
  pendingDelta,
  pivotDenominations,
  shiftDiff,
  shiftPayable,
  sumParts,
  validateAdvanceReturn,
  validateShiftForm,
} from './lib';
import type { ClosingPerms } from './lib';
import type { Denomination, ShiftReport, TripManifest, TripPart } from './types';

const part = (id: number, type: TripPart['type'], over: Partial<ReturnType<typeof emptyTotals>>): TripPart => ({
  id,
  type,
  reopenSeq: type === 'REOPEN' ? id : null,
  capturedByName: 'A',
  capturedAt: 0,
  totals: { ...emptyTotals(), ...over },
  settledTicketCount: 0,
  settledAmount: 0,
});

const manifest = (over: Partial<TripManifest> = {}): TripManifest => ({
  tripId: 1,
  tripLabel: '',
  plate: '',
  driverName: '',
  helperName: '',
  departDate: '2026-10-30',
  departTime: '07:30',
  status: 'DEPARTED',
  departedByName: '',
  departedAt: 0,
  frozenAt: null,
  frozenByName: '',
  frozenNote: '',
  summary: { totals: emptyTotals(), stations: [], denominations: [], roadside: [] },
  parts: [],
  reopens: [],
  advance: { givenAmount: 500_000, givenRevision: 1, givenByName: '', returned: null },
  ...over,
});

const perms = (over: Partial<ClosingPerms> = {}): ClosingPerms => ({
  assignDepartReopen: true,
  editAfterDeparture: false,
  freezeTrip: false,
  isRoot: false,
  ...over,
});

describe('phần chênh của phơi (P2, P3)', () => {
  it('phát sinh chưa chụp = số liệu sống − tổng các phần; phần chênh có thể âm', () => {
    const parts = [
      part(1, 'BASE', { ticketCount: 10, paidAmount: 1_600_000, unpaidAmount: 400_000 }),
      part(2, 'REOPEN', { paidAmount: 400_000, unpaidAmount: -400_000 }),
    ];
    expect(sumParts(parts)).toMatchObject({ ticketCount: 10, paidAmount: 2_000_000, unpaidAmount: 0 });
    const live = { ...emptyTotals(), ticketCount: 11, paidAmount: 2_280_000 };
    expect(pendingDelta(manifest({ parts, summary: { totals: live, stations: [], denominations: [], roadside: [] } }))).toMatchObject({
      ticketCount: 1,
      paidAmount: 280_000,
      unpaidAmount: 0,
    });
  });
});

describe('nút theo trạng thái phơi (P1, P4)', () => {
  it('Đóng băng cần freeze_trip, phơi chưa đóng băng và không có Re-open đang mở', () => {
    expect(manifestActions(manifest(), perms({ freezeTrip: true })).freeze).toBe(true);
    expect(manifestActions(manifest(), perms()).freeze).toBe(false);
    const open = manifest({ reopens: [{ id: 1, seq: 1, status: 'OPEN', reason: 'x', openedByName: '', openedAt: 0, closedAt: null }] });
    expect(manifestActions(open, perms({ freezeTrip: true })).freeze).toBe(false);
    expect(manifestActions(open, perms()).closeReopen).toBe(true);
  });
  it('đã đóng băng: không Re-open, không đóng băng lại; vẫn nhận lại tiền ứng lần đầu; sửa nhận lại chỉ admin gốc', () => {
    const frozen = manifest({ frozenAt: 1 });
    expect(manifestActions(frozen, perms({ freezeTrip: true, editAfterDeparture: true }))).toMatchObject({
      reopen: false,
      freeze: false,
      receiveAdvance: true,
      editAdvanceGiven: false,
    });
    const returned = manifest({
      frozenAt: 1,
      advance: {
        givenAmount: 500_000,
        givenRevision: 1,
        givenByName: '',
        returned: { returnedAmount: 300_000, shortfallReason: 'xăng', note: '', receivedByName: '', receivedAt: 0, revision: 1 },
      },
    });
    expect(manifestActions(returned, perms()).editAdvanceReturn).toBe(false);
    expect(manifestActions(returned, perms({ isRoot: true })).editAdvanceReturn).toBe(true);
  });
  it('khóa số đã đưa sau khi đã có dòng nhận lại (O3)', () => {
    const returned = manifest({
      advance: {
        givenAmount: 500_000,
        givenRevision: 1,
        givenByName: '',
        returned: { returnedAmount: 500_000, shortfallReason: '', note: '', receivedByName: '', receivedAt: 0, revision: 1 },
      },
    });
    expect(manifestActions(returned, perms()).editAdvanceGiven).toBe(false);
  });
});

describe('nhận lại tiền ứng (P4)', () => {
  it('0 ≤ trả ≤ đã ứng; trả thiếu bắt buộc lý do', () => {
    expect(validateAdvanceReturn({ returnedAmount: 600_000, shortfallReason: '', note: '' }, 500_000).returnedAmount).toBeTruthy();
    expect(validateAdvanceReturn({ returnedAmount: 300_000, shortfallReason: ' ', note: '' }, 500_000).shortfallReason).toBeTruthy();
    expect(validateAdvanceReturn({ returnedAmount: 300_000, shortfallReason: 'xăng', note: '' }, 500_000)).toEqual({});
    expect(validateAdvanceReturn({ returnedAmount: 500_000, shortfallReason: '', note: '' }, 500_000)).toEqual({});
  });
});

describe('lưới mệnh giá', () => {
  const d = (stationId: number, category: Denomination['category'], unitPrice: number | null, seatCount: number, amount: number): Denomination => ({
    stationId,
    stationName: `T${stationId}`,
    category,
    unitPrice,
    seatCount,
    amount,
  });
  it('gom theo trạm, cột mệnh giá tăng dần, tổng KHÔNG gồm vé đại lý', () => {
    const grid = pivotDenominations([
      d(2, 'FARE', 300_000, 1, 300_000),
      d(1, 'FARE', 280_000, 2, 560_000),
      d(1, 'FARE', 300_000, 1, 300_000),
      d(1, 'ROADSIDE', null, 1, 100_000),
      d(1, 'AGENT', null, 3, 840_000),
    ]);
    expect(grid.prices).toEqual([280_000, 300_000]);
    expect(grid.rows.map((r) => r.stationId)).toEqual([1, 2]);
    expect(grid.rows[0].total).toEqual({ count: 4, amount: 960_000 });
    expect(grid.rows[0].agent).toEqual({ count: 3, amount: 840_000 });
    expect(grid.rows[1].byPrice[300_000]).toEqual({ count: 1, amount: 300_000 });
  });
});

describe('ô tiền theo nghìn (S8)', () => {
  it('đọc ra đồng, cho phép âm, trống = chưa nhập (khác 0)', () => {
    expect(parseThousands('3.920')).toBe(3_920_000);
    expect(parseThousands('-150')).toBe(-150_000);
    expect(parseThousands('0')).toBe(0);
    expect(parseThousands('')).toBeNull();
    expect(parseThousands('-')).toBeNull();
  });
  it('chèn dấu chấm khi gõ, giữ dấu âm', () => {
    expect(formatThousands('3920')).toBe('3.920');
    expect(formatThousands('-1500')).toBe('-1.500');
    expect(formatThousands('-')).toBe('-');
    expect(formatThousands('007')).toBe('7');
  });
});

describe('đối soát kết ca (S8)', () => {
  const report = (over: Partial<ShiftReport> = {}): ShiftReport => ({
    userId: 'u',
    userName: 'U',
    stationName: 'T',
    periodFrom: null,
    soldTicketCount: 0,
    bookedTicketCount: 0,
    depositPrepaidAmount: 0,
    cashAmount: 1_000_000,
    transferAmount: 500_000,
    stations: [],
    advances: [
      { tripId: 1, tripLabel: '', kind: 'given', amount: 500_000, revision: 1 },
      { tripId: 2, tripLabel: '', kind: 'returned', amount: 300_000, revision: 1 },
    ],
    showAdvance: true,
    ...over,
  });
  it('payable = tiền mặt + chuyển khoản − chi − ứng đã đưa + ứng nhận lại; diff = thực tế − payable', () => {
    const payable = shiftPayable(report(), 100_000);
    expect(payable).toBe(1_200_000);
    expect(shiftDiff(900_000, 300_000, payable)).toBe(0);
    expect(shiftDiff(900_000, 200_000, payable)).toBe(-100_000);
  });
  it('dòng tiền ứng là phần CHÊNH: given ÂM (sửa số đã đưa xuống) cộng lại vào số phải nộp; revision > 1 là dòng chênh do sửa (S7, S7a)', () => {
    const rows = [
      { tripId: 1, tripLabel: '', kind: 'given' as const, amount: 500_000, revision: 1 },
      { tripId: 1, tripLabel: '', kind: 'given' as const, amount: -200_000, revision: 2 },
      { tripId: 2, tripLabel: '', kind: 'returned' as const, amount: 100_000, revision: 2 },
    ];
    expect(shiftPayable(report({ cashAmount: 1_000_000, transferAmount: 0, advances: rows }), 0)).toBe(1_000_000 - 300_000 + 100_000);
    expect(rows.map(isAdvanceAdjustment)).toEqual([false, true, true]);
  });
  it('payable có thể âm', () => {
    expect(shiftPayable(report({ cashAmount: -200_000, transferAmount: 0, advances: [] }), 0)).toBe(-200_000);
  });
  it('kết ca rỗng bị từ chối, có dòng chi thì không rỗng', () => {
    const empty = report({ cashAmount: 0, transferAmount: 0, advances: [] });
    expect(isShiftEmpty(empty, 0)).toBe(true);
    expect(isShiftEmpty(empty, 1)).toBe(false);
  });
});

describe('dòng Chi (S6)', () => {
  it('bỏ dòng trắng, chặn dòng thiếu lý do hoặc số tiền 0', () => {
    expect(collectExpenses([{ reason: '', amount: '', approver: '' }])).toEqual({ items: [], error: null });
    expect(collectExpenses([{ reason: 'Xăng', amount: '200', approver: 'A' }]).items).toEqual([{ reason: 'Xăng', amount: 200_000, approver: 'A' }]);
    expect(collectExpenses([{ reason: '', amount: '200', approver: '' }]).error).toMatch(/lý do/);
    expect(collectExpenses([{ reason: 'Xăng', amount: '0', approver: '' }]).error).toMatch(/lớn hơn 0/);
    expect(collectExpenses([{ reason: '', amount: '', approver: 'Sếp' }]).error).toMatch(/lý do/);
  });
});

describe('form kết ca (S8, S13)', () => {
  const ok = { actualCash: '0', actualTransfer: '0', ack: true, note: '', onBehalf: false, staffChosen: false };
  it('hai ô thực tế bắt buộc gõ (0 cũng phải gõ) và phải tích xác nhận', () => {
    expect(validateShiftForm(ok)).toEqual({});
    const e = validateShiftForm({ ...ok, actualCash: '', actualTransfer: '', ack: false });
    expect(Object.keys(e).sort()).toEqual(['ack', 'actualCash', 'actualTransfer']);
  });
  it('kết thay phải chọn nhân viên và ghi chú', () => {
    expect(Object.keys(validateShiftForm({ ...ok, onBehalf: true })).sort()).toEqual(['note', 'staff']);
  });
});

import { shiftCanClose, shiftVisible } from './lib';

describe('S1: mục Kết ca theo khóa (backend tính)', () => {
  it('backend cũ / mock không trả visible → hiện hết, theo showAdvance; canClose mặc định true', () => {
    expect(shiftVisible({ showAdvance: false })).toEqual({ money: true, sold: true, booked: true, advance: false, expense: true });
    expect(shiftVisible({ showAdvance: true }).advance).toBe(true);
    expect(shiftCanClose({})).toBe(true);
  });
  it('có visible / canClose của backend → dùng đúng', () => {
    const visible = { money: false, sold: false, booked: false, advance: true, expense: true };
    expect(shiftVisible({ showAdvance: false, visible })).toEqual(visible);
    expect(shiftCanClose({ canClose: false })).toBe(false);
  });
});
