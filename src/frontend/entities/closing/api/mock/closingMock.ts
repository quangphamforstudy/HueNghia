import { mockApiError, mockTripStatus } from '@/shared/api';
import { combineTotals, emptyTotals, sumParts } from '../../model/lib';
import type { DenomCategory, Totals } from '../../model/types';

/**
 * Dữ liệu giả CHO MODULE KẾT PHƠI + KẾT CA khi chạy dev không có backend (VITE_DEV_MOCK_DATA=true). Tầng `app` nạp và đăng ký qua
 * `setRequestInterceptor`. Lưu trong bộ nhớ trang (F5 là về ban đầu); JSON bám hợp đồng ở entities/closing/api/closingApi.ts.
 * Id phơi / ngày chạy / biển số / trạm theo dữ liệu giả của entity ticket (không import chéo entity); trạng thái phơi đổi sang kho vé
 * giả qua `mockTripStatus` (shared). Số liệu phơi KHÔNG tính từ kho vé giả mà dựng từ các dòng mẫu (Spec) bên dưới — đủ để chạy thử màn
 * hình; khi Re-open mở, kho giả "bán thêm" 1 vé để có phát sinh chưa chụp. Mô phỏng các luật chính của ERD_KetPhoi / ERD_KetCa: Khởi hành
 * chụp phần gốc (P2), Đóng Re-open chụp phần chênh, Đóng băng khóa hẳn (P1), nhận lại tiền ứng 0..đã ứng + lý do khi thiếu (P4), kết ca
 * rỗng bị từ chối (S2), kết thay chỉ cho tài khoản khóa / nghỉ việc và bắt buộc ghi chú (S13). Backend là nơi quyết định.
 */

type Row = Record<string, unknown>;
const err = mockApiError;
const bad = (m: string) => err(422, 'VALIDATION_ERROR', m);
const now = () => new Date().toISOString();
const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
const iso = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toLocaleDateString('sv-SE'); // YYYY-MM-DD theo giờ máy (khớp ô chọn ngày của màn Đặt vé)
const ME = 'Quản trị';

const STATIONS: Record<number, string> = {
  1: '508 Kinh Dương Vương',
  2: 'Bến xe Miền Đông',
  3: 'Bến xe Bình Dương',
  4: 'Bến xe Cần Thơ',
  5: 'Bến xe Long Xuyên',
  6: 'Bến xe Tân Châu',
};

/* ---------- phơi mẫu ---------- */

interface MockTrip {
  id: number;
  label: string;
  plate: string;
  driver: string;
  helper: string;
  dayOffset: number;
  time: string;
  cancelled?: boolean;
}
const TRIPS: MockTrip[] = [
  { id: 1, label: 'Sài Gòn - Long Xuyên', plate: '67B-012.34', driver: 'Lê Văn Cường', helper: 'Đặng Quốc Em', dayOffset: 0, time: '07:30' },
  { id: 2, label: 'Sài Gòn - Tân Châu', plate: '', driver: '', helper: '', dayOffset: 0, time: '21:00' },
  { id: 3, label: 'Sài Gòn - Long Xuyên', plate: '67B-045.67', driver: 'Võ Minh Dũng', helper: 'Bùi Văn Khoa', dayOffset: 0, time: '09:00' },
  { id: 4, label: 'Bình Dương - Tân Châu', plate: '67B-089.10', driver: 'Phan Thanh Hải', helper: '', dayOffset: 0, time: '13:00' },
  { id: 5, label: 'Sài Gòn - Tân Châu', plate: '', driver: '', helper: '', dayOffset: 1, time: '15:00', cancelled: true },
  { id: 6, label: 'Sài Gòn - Long Xuyên', plate: '', driver: '', helper: '', dayOffset: 1, time: '07:30' },
  { id: 7, label: 'Sài Gòn - Tân Châu', plate: '67B-077.88', driver: 'Lê Văn Cường', helper: 'Đặng Quốc Em', dayOffset: -3, time: '19:30' },
];
const tripOf = (id: unknown) => {
  const t = TRIPS.find((x) => x.id === Number(id));
  if (!t) throw err(404, 'NOT_FOUND', 'Không tìm thấy phơi xe.');
  return t;
};
const tripLabel = (t: MockTrip) => `${t.time} - ${t.label}`;

/* ---------- dòng mẫu → số liệu cả phơi (cùng cách tính ERD_KetPhoi P3) ---------- */

/** pay: cash / transfer = đã bán và thu bằng phương thức đó; hold = giữ chỗ chưa thu; agent = vé đại lý (đại lý tự thu, không vào tiền). */
interface Spec {
  st: number;
  cat: DenomCategory;
  price: number | null;
  seats: number;
  each: number;
  pay: 'cash' | 'transfer' | 'hold' | 'agent';
}
const fare = (st: number, price: number, seats: number, pay: Spec['pay']): Spec => ({ st, cat: 'FARE', price, seats, each: price, pay });
const roadside = (st: number, seats: number, each: number): Spec => ({ st, cat: 'ROADSIDE', price: null, seats, each, pay: 'cash' });
const agent = (st: number, seats: number, each: number): Spec => ({ st, cat: 'AGENT', price: null, seats, each, pay: 'agent' });

const SEEDS: Record<number, Spec[]> = {
  1: [
    fare(1, 280_000, 6, 'cash'),
    fare(1, 280_000, 2, 'transfer'),
    fare(2, 270_000, 3, 'cash'),
    fare(2, 270_000, 1, 'hold'),
    roadside(1, 1, 100_000),
    agent(4, 2, 200_000),
  ],
  3: [fare(1, 280_000, 8, 'cash'), fare(2, 270_000, 4, 'transfer'), fare(2, 270_000, 2, 'hold'), roadside(2, 1, 120_000)],
  4: [fare(3, 250_000, 5, 'cash'), fare(3, 250_000, 2, 'transfer'), fare(3, 300_000, 2, 'cash'), agent(3, 1, 250_000)],
  7: [fare(1, 290_000, 10, 'cash'), fare(2, 280_000, 5, 'transfer'), roadside(1, 2, 100_000), agent(4, 3, 200_000)],
};
const DEFAULT_SEED: Spec[] = [fare(1, 280_000, 3, 'cash'), fare(2, 270_000, 1, 'hold')];
const seedOf = (tripId: number): Spec[] => (SEEDS[tripId] ?? DEFAULT_SEED).map((s) => ({ ...s }));

interface Summary {
  totals: Totals;
  stations: Array<{ station_id: number; station_name: string; ticket_count: number; passenger_count: number; amount: number }>;
  denominations: Array<{ station_id: number; station_name: string; category: DenomCategory; unit_price: number | null; seat_count: number; amount: number }>;
  roadside: Row[];
}

function summarize(specs: readonly Spec[]): Summary {
  const t = emptyTotals();
  const stations = new Map<number, Summary['stations'][number]>();
  const denoms = new Map<string, Summary['denominations'][number]>();
  const roadsideRows: Row[] = [];
  for (const s of specs) {
    const amount = s.seats * s.each;
    t.ticketCount += s.seats;
    t.passengerCount += s.seats;
    const dk = `${s.st}|${s.cat}|${s.price ?? ''}`;
    const d = denoms.get(dk) ?? { station_id: s.st, station_name: STATIONS[s.st], category: s.cat, unit_price: s.price, seat_count: 0, amount: 0 };
    d.seat_count += s.seats;
    d.amount += amount;
    denoms.set(dk, d);
    if (s.cat === 'ROADSIDE') {
      for (let i = 0; i < s.seats; i++) {
        roadsideRows.push({
          customer_name: `Khách rước đường ${roadsideRows.length + 1}`,
          phone: `09012345${String(roadsideRows.length).padStart(2, '0')}`,
          first_stop: STATIONS[s.st],
          last_stop: STATIONS[5],
          pickup_location: 'Ngã tư Bình Phước',
          seat_count: 1,
          seat_codes: [`B${roadsideRows.length + 10}`],
          amount: s.each,
          is_agent_ticket: false,
        });
      }
    }
    if (s.pay === 'agent') {
      t.agentTicketCount += s.seats;
      t.agentAmount += amount;
      continue; // đại lý tự thu: không vào total / paid / unpaid / tiền, không vào tổng theo trạm
    }
    t.totalAmount += amount;
    if (s.pay === 'hold') t.unpaidAmount += amount;
    else t.paidAmount += amount;
    if (s.pay === 'cash') t.cashAmount += amount;
    if (s.pay === 'transfer') t.transferAmount += amount;
    if (s.cat === 'ROADSIDE') t.roadsidePassengerCount += s.seats;
    else t.stationTicketCount += s.seats;
    const st = stations.get(s.st) ?? { station_id: s.st, station_name: STATIONS[s.st], ticket_count: 0, passenger_count: 0, amount: 0 };
    st.ticket_count += s.seats;
    st.passenger_count += s.seats;
    st.amount += amount;
    stations.set(s.st, st);
  }
  return { totals: t, stations: [...stations.values()], denominations: [...denoms.values()], roadside: roadsideRows };
}

const totalsRow = (t: Totals): Row => ({
  ticket_count: t.ticketCount,
  passenger_count: t.passengerCount,
  total_amount: t.totalAmount,
  paid_amount: t.paidAmount,
  unpaid_amount: t.unpaidAmount,
  agent_ticket_count: t.agentTicketCount,
  agent_amount: t.agentAmount,
  cash_amount: t.cashAmount,
  transfer_amount: t.transferAmount,
  station_ticket_count: t.stationTicketCount,
  roadside_passenger_count: t.roadsidePassengerCount,
});
const summaryRow = (s: Summary): Row => ({ totals: totalsRow(s.totals), stations: s.stations, denominations: s.denominations, roadside: s.roadside });

/* ---------- trạng thái phơi ---------- */

interface MockPart {
  id: number;
  type: 'BASE' | 'REOPEN';
  reopenSeq: number | null;
  by: string;
  at: string;
  totals: Totals;
  settledCount: number;
  settledAmount: number;
}
interface MockReopen {
  id: number;
  seq: number;
  status: 'OPEN' | 'CLOSED';
  reason: string;
  by: string;
  openedAt: string;
  closedAt: string | null;
}
interface MockManifest {
  tripId: number;
  status: 'DEPARTED' | 'REOPEN' | 'REOPEN_CLOSED';
  departedBy: string;
  departedAt: string;
  frozen: { at: string; by: string; note: string; summary: Summary } | null;
  specs: Spec[];
  parts: MockPart[];
  reopens: MockReopen[];
  givenAmount: number;
  givenRevision: number;
  returned: { amount: number; reason: string; note: string; by: string; at: string; revision: number } | null;
}
let seq = 100;
const manifests = new Map<number, MockManifest>();

const SIM_SALE: Spec = fare(1, 280_000, 1, 'cash');

function seedManifest(tripId: number, over: Partial<MockManifest> = {}): MockManifest {
  const specs = seedOf(tripId);
  const base = summarize(specs).totals;
  const m: MockManifest = {
    tripId,
    status: 'DEPARTED',
    departedBy: ME,
    departedAt: hoursAgo(20),
    frozen: null,
    specs,
    parts: [{ id: ++seq, type: 'BASE', reopenSeq: null, by: ME, at: hoursAgo(20), totals: base, settledCount: 0, settledAmount: 0 }],
    reopens: [],
    givenAmount: 500_000,
    givenRevision: 1,
    returned: null,
    ...over,
  };
  manifests.set(tripId, m);
  return m;
}

// Phơi 3: đã khởi hành, chưa Re-open, chưa nhận lại tiền ứng (500k đã đưa).
seedManifest(3);
// Phơi 4: đang Re-open (đã "bán thêm" 1 vé → có phát sinh chưa chụp), tiền ứng 300k.
{
  const m = seedManifest(4, { status: 'REOPEN', givenAmount: 300_000 });
  m.reopens.push({ id: ++seq, seq: 1, status: 'OPEN', reason: 'Khách đặt trước ra bến thu nốt tiền', by: ME, openedAt: hoursAgo(2), closedAt: null });
  m.specs.push({ ...SIM_SALE });
}
// Phơi 7: đã Re-open 1 lần, đã nhận lại tiền ứng thiếu 150k (xăng) và ĐÃ KẾT PHƠI (đóng băng).
{
  const m = seedManifest(7, { status: 'REOPEN_CLOSED', givenAmount: 400_000, departedAt: hoursAgo(72) });
  m.parts[0].at = hoursAgo(72);
  m.specs.push({ ...SIM_SALE });
  m.reopens.push({ id: ++seq, seq: 1, status: 'CLOSED', reason: 'Bán thêm vé sau giờ khởi hành', by: ME, openedAt: hoursAgo(70), closedAt: hoursAgo(69) });
  m.parts.push({
    id: ++seq,
    type: 'REOPEN',
    reopenSeq: 1,
    by: ME,
    at: hoursAgo(69),
    totals: combineTotals(summarize(m.specs).totals, sumParts(m.parts.map(partOut)), -1),
    settledCount: 0,
    settledAmount: 0,
  });
  m.returned = { amount: 250_000, reason: 'Đổ xăng dọc đường', note: '', by: ME, at: hoursAgo(60), revision: 1 };
  m.frozen = { at: hoursAgo(50), by: ME, note: '', summary: summarize(m.specs) };
}
// Trạng thái ban đầu cho kho vé giả (thẻ phơi / khóa bán vé).
for (const m of manifests.values()) mockTripStatus.set(m.tripId, m.status === 'REOPEN' ? 'reopened' : 'departed');

function partOut(p: MockPart) {
  return {
    id: p.id,
    type: p.type,
    reopenSeq: p.reopenSeq,
    capturedByName: p.by,
    capturedAt: 0,
    totals: p.totals,
    settledTicketCount: p.settledCount,
    settledAmount: p.settledAmount,
  };
}

const syncStatus = (m: MockManifest) => mockTripStatus.set(m.tripId, m.status === 'REOPEN' ? 'reopened' : 'departed');
const getManifestOrThrow = (id: unknown): MockManifest => {
  tripOf(id);
  const m = manifests.get(Number(id));
  if (!m) throw err(404, 'NOT_DEPARTED', 'Phơi chưa khởi hành — chưa có phơi.');
  return m;
};
const notFrozen = (m: MockManifest) => {
  if (m.frozen) throw err(409, 'TRIP_FROZEN', 'Phơi đã đóng băng (kết phơi) — không ghi thêm được.');
};
const openOf = (m: MockManifest) => m.reopens.find((r) => r.status === 'OPEN');

function manifestRow(m: MockManifest): Row {
  const t = tripOf(m.tripId);
  const summary = m.frozen ? m.frozen.summary : summarize(m.specs);
  return {
    trip_id: t.id,
    trip_label: tripLabel(t),
    plate: t.plate,
    driver_name: t.driver,
    helper_name: t.helper,
    depart_date: iso(t.dayOffset),
    depart_time: `${t.time}:00`,
    status: m.status,
    departed_by_name: m.departedBy,
    departed_at: m.departedAt,
    frozen_at: m.frozen?.at ?? null,
    frozen_by_name: m.frozen?.by ?? null,
    frozen_note: m.frozen?.note ?? null,
    summary: summaryRow(summary),
    parts: m.parts.map((p) => ({
      trip_part_id: p.id,
      part_type: p.type,
      reopen_seq: p.reopenSeq,
      captured_by_name: p.by,
      captured_at: p.at,
      ...totalsRow(p.totals),
      settled_ticket_count: p.settledCount,
      settled_amount: p.settledAmount,
    })),
    reopens: m.reopens.map((r) => ({
      reopen_event_id: r.id,
      seq: r.seq,
      status: r.status,
      reason: r.reason,
      opened_by_name: r.by,
      opened_at: r.openedAt,
      closed_at: r.closedAt,
    })),
    advance: {
      given_amount: m.givenAmount,
      given_revision: m.givenRevision,
      given_by_name: m.departedBy,
      returned: m.returned
        ? {
            returned_amount: m.returned.amount,
            shortfall_reason: m.returned.reason,
            note: m.returned.note,
            received_by_name: m.returned.by,
            received_at: m.returned.at,
            revision: m.returned.revision,
          }
        : null,
    },
  };
}

function departPreview(id: unknown): Row {
  const t = tripOf(id);
  let block = '';
  if (manifests.has(t.id)) block = 'Chuyến này đã khởi hành rồi.';
  else if (t.cancelled) block = 'Phơi đã hủy, không khởi hành được.';
  else if (!t.plate) block = 'Chưa chỉ định xe — chỉ định biển số trước khi khởi hành.';
  else if (!t.driver) block = 'Chưa chọn tài xế — chọn tài xế trước khi khởi hành.';
  return {
    trip_id: t.id,
    trip_label: tripLabel(t),
    plate: t.plate,
    driver_name: t.driver,
    helper_name: t.helper,
    depart_date: iso(t.dayOffset),
    depart_time: `${t.time}:00`,
    block_reason: block,
    summary: summaryRow(summarize(seedOf(t.id))),
  };
}

function trip(path: string, method: string, b: Row): unknown {
  const m = /^\/closing\/trips\/(\d+)\/(depart-preview|manifest|depart|reopen\/close|reopen|freeze|advance-return|advance-given)$/.exec(path);
  if (!m) return undefined;
  const [, id, action] = m;
  const GET = method === 'GET';
  if (GET && action === 'depart-preview') return departPreview(id);
  if (GET && action === 'manifest') return manifestRow(getManifestOrThrow(id));

  if (method === 'POST' && action === 'depart') {
    const t = tripOf(id);
    const pre = departPreview(id);
    if (pre.block_reason) throw err(409, 'CANNOT_DEPART', String(pre.block_reason));
    const advance = Number(b.advance_amount);
    if (!Number.isInteger(advance) || advance < 0 || advance % 1000 !== 0) throw bad('Tiền ứng phải là số nguyên ≥ 0, bội số 1.000đ.');
    seedManifest(t.id, { givenAmount: advance, departedAt: now(), departedBy: ME });
    manifests.get(t.id)!.parts[0].at = now();
    mockTripStatus.set(t.id, 'departed');
    return null;
  }

  const mf = getManifestOrThrow(id);

  if (method === 'POST' && action === 'reopen') {
    notFrozen(mf);
    if (openOf(mf)) throw err(409, 'REOPEN_OPEN', 'Đang có một lần Re-open chưa đóng.');
    const reason = String(b.reason ?? '').trim();
    if (!reason) throw bad('Nhập lý do mở lại xe.');
    mf.reopens.push({ id: ++seq, seq: mf.reopens.length + 1, status: 'OPEN', reason, by: ME, openedAt: now(), closedAt: null });
    mf.status = 'REOPEN';
    mf.specs.push({ ...SIM_SALE }); // giả lập: trong lúc Re-open nhân viên bán thêm 1 vé
    syncStatus(mf);
    return null;
  }
  if (method === 'POST' && action === 'reopen/close') {
    notFrozen(mf);
    const open = openOf(mf);
    if (!open) throw err(409, 'NOTHING_TO_CLOSE', 'Không có lần Re-open nào đang mở.');
    const delta = combineTotals(summarize(mf.specs).totals, sumParts(mf.parts.map(partOut)), -1);
    open.status = 'CLOSED';
    open.closedAt = now();
    mf.parts.push({ id: ++seq, type: 'REOPEN', reopenSeq: open.seq, by: ME, at: now(), totals: delta, settledCount: 0, settledAmount: 0 });
    mf.status = 'REOPEN_CLOSED';
    syncStatus(mf);
    return null;
  }
  if (method === 'POST' && action === 'freeze') {
    notFrozen(mf);
    if (openOf(mf)) throw err(409, 'REOPEN_OPEN', 'Còn một lần Re-open đang mở — đóng Re-open trước khi kết phơi.');
    mf.frozen = { at: now(), by: ME, note: String(b.note ?? '').trim(), summary: summarize(mf.specs) };
    return null;
  }
  if (action === 'advance-return' && (method === 'POST' || method === 'PATCH')) {
    const edit = method === 'PATCH';
    if (edit && !mf.returned) throw err(409, 'NOT_FOUND', 'Phơi chưa nhận lại tiền ứng.');
    if (!edit && mf.returned) throw err(409, 'ADVANCE_RETURNED', 'Phơi này đã nhận lại tiền ứng — dùng thao tác Sửa.');
    if (mf.givenAmount <= 0) throw bad('Phơi không có tiền ứng.');
    if (edit && mf.frozen) throw err(403, 'FORBIDDEN', 'Sau khi kết phơi chỉ admin gốc sửa được nhận lại tiền ứng.');
    const amount = Number(b.returned_amount);
    const reason = String(b.shortfall_reason ?? '').trim();
    if (!Number.isInteger(amount) || amount < 0 || amount > mf.givenAmount)
      throw bad(`Số tiền trả lại phải từ 0 đến ${mf.givenAmount.toLocaleString('vi-VN')}đ.`);
    if (amount < mf.givenAmount && !reason) throw bad('Trả thiếu thì phải ghi lý do.');
    mf.returned = { amount, reason, note: String(b.note ?? '').trim(), by: ME, at: now(), revision: (mf.returned?.revision ?? 0) + 1 };
    return null;
  }
  if (method === 'PATCH' && action === 'advance-given') {
    notFrozen(mf);
    if (mf.returned) throw err(409, 'ADVANCE_RETURNED', 'Đã nhận lại tiền ứng — tiền ứng đã đưa bị khóa vĩnh viễn, không sửa được nữa.');
    const amount = Number(b.advance_amount);
    if (!Number.isInteger(amount) || amount < 0 || amount % 1000 !== 0) throw bad('Tiền ứng phải là số nguyên ≥ 0, bội số 1.000đ.');
    mf.givenAmount = amount;
    mf.givenRevision += 1;
    return null;
  }
  return undefined;
}

/* ---------- kết ca ---------- */

interface MockShift {
  user_id: string;
  user_name: string;
  station_name: string;
  period_from: string | null;
  sold: number;
  booked: number;
  deposit: number;
  stations: Array<{ station_id: number; station_name: string; sold_ticket_count: number; cash_amount: number; transfer_amount: number }>;
  advances: Array<{ trip_id: number; trip_label: string; kind: 'given' | 'returned'; amount: number; revision: number }>;
  show_advance: boolean;
  done: boolean;
}

const ME_ID = 'u-admin';
const shifts = new Map<string, MockShift>([
  [
    ME_ID,
    {
      user_id: ME_ID,
      user_name: ME,
      station_name: 'Admin',
      period_from: hoursAgo(26),
      sold: 12,
      booked: 5,
      deposit: 600_000,
      stations: [
        { station_id: 1, station_name: STATIONS[1], sold_ticket_count: 8, cash_amount: 2_240_000 + 50_000, transfer_amount: 840_000 },
        { station_id: 2, station_name: STATIONS[2], sold_ticket_count: 4, cash_amount: 810_000 - 100_000, transfer_amount: 270_000 },
      ],
      advances: [
        { trip_id: 3, trip_label: `${tripLabel(tripOf(3))} (${iso(0)})`, kind: 'given', amount: 500_000, revision: 1 },
        { trip_id: 7, trip_label: `${tripLabel(tripOf(7))} (${iso(-3)})`, kind: 'returned', amount: 250_000, revision: 1 },
        // Phần CHÊNH do sửa sau khi ca trước đã chốt (revision 2) — ERD_KetCa S7a.
        { trip_id: 4, trip_label: `${tripLabel(tripOf(4))} (${iso(0)})`, kind: 'returned', amount: 100_000, revision: 2 },
      ],
      show_advance: true,
      done: false,
    },
  ],
  [
    'u-locked',
    {
      user_id: 'u-locked',
      user_name: 'Nguyễn Thị Hoa',
      station_name: 'Bến xe Miền Đông',
      period_from: hoursAgo(80),
      sold: 3,
      booked: 1,
      deposit: 100_000,
      stations: [{ station_id: 2, station_name: STATIONS[2], sold_ticket_count: 3, cash_amount: 720_000, transfer_amount: 0 }],
      advances: [],
      show_advance: false,
      done: false,
    },
  ],
]);
const PENDING = [
  { user_id: 'u-locked', name: 'Nguyễn Thị Hoa', code: 'NV00045', reason: 'locked' },
  { user_id: 'u-resigned', name: 'Trần Văn Bình', code: 'NV00031', reason: 'resigned' },
];
shifts.set('u-resigned', {
  ...shifts.get('u-locked')!,
  user_id: 'u-resigned',
  user_name: 'Trần Văn Bình',
  stations: [{ station_id: 1, station_name: STATIONS[1], sold_ticket_count: 2, cash_amount: -100_000, transfer_amount: 0 }],
  sold: 2,
  booked: 0,
  deposit: 0,
});

const history: Row[] = [
  {
    shift_closing_id: 3,
    user_name: ME,
    closed_on_behalf_by_name: null,
    station_name: 'Admin',
    period_from: hoursAgo(50),
    closed_at: hoursAgo(26),
    is_legacy: false,
    sold_ticket_count: 9,
    booked_ticket_count: 4,
    cash_amount: 2_100_000,
    transfer_amount: 540_000,
    expense_amount: 150_000,
    advance_given_amount: 0,
    advance_returned_amount: 0,
    payable_amount: 2_490_000,
    actual_cash: 1_950_000,
    actual_transfer: 540_000,
    diff_amount: 0,
    note: null,
  },
  {
    shift_closing_id: 2,
    user_name: ME,
    closed_on_behalf_by_name: null,
    station_name: 'Admin',
    period_from: hoursAgo(75),
    closed_at: hoursAgo(50),
    is_legacy: false,
    sold_ticket_count: 6,
    booked_ticket_count: 2,
    cash_amount: 1_400_000,
    transfer_amount: 280_000,
    expense_amount: 0,
    advance_given_amount: 400_000,
    advance_returned_amount: 0,
    payable_amount: 1_280_000,
    actual_cash: 1_270_000,
    actual_transfer: 280_000,
    diff_amount: -10_000,
    note: 'Thiếu 10k tiền lẻ',
  },
];

const staffClosing = (id: number, who: Row, hours: number, over: Row): Row => ({
  shift_closing_id: id,
  closed_on_behalf_by_name: null,
  period_from: hoursAgo(hours + 8),
  closed_at: hoursAgo(hours),
  is_legacy: false,
  booked_ticket_count: 0,
  expense_amount: 0,
  advance_given_amount: 0,
  advance_returned_amount: 0,
  diff_amount: 0,
  note: null,
  ...who,
  ...over,
});
const CALL_CENTER: Row = { user_id: 'u-cc-1', user_name: 'Nguyễn Thị Lan', employee_code: 'NV00012', employee_type_name: 'Nhân viên tổng đài', station_id: 2, station_name: STATIONS[2] };
const OFFICE: Row = { user_id: 'u-vp-1', user_name: 'Trần Quốc Bảo', employee_code: 'NV00018', employee_type_name: 'Nhân viên phòng vé', station_id: 1, station_name: STATIONS[1] };
const staffHistory: Row[] = [
  staffClosing(21, CALL_CENTER, 5, { sold_ticket_count: 0, booked_ticket_count: 14, cash_amount: 0, transfer_amount: 0, payable_amount: 0, actual_cash: 0, actual_transfer: 0 }),
  staffClosing(22, OFFICE, 9, { sold_ticket_count: 17, cash_amount: 3_850_000, transfer_amount: 1_200_000, expense_amount: 100_000, payable_amount: 4_950_000, actual_cash: 3_750_000, actual_transfer: 1_200_000 }),
  staffClosing(23, OFFICE, 33, { sold_ticket_count: 11, cash_amount: 2_400_000, transfer_amount: 640_000, payable_amount: 3_040_000, actual_cash: 2_390_000, actual_transfer: 640_000, diff_amount: -10_000 }),
  staffClosing(24, CALL_CENTER, 29, { sold_ticket_count: 0, booked_ticket_count: 9, cash_amount: 0, transfer_amount: 0, payable_amount: 0, actual_cash: 0, actual_transfer: 0 }),
  ...history.map((h) => ({ ...h, user_id: 'u-admin', employee_code: 'ADMIN', employee_type_name: null, station_id: 7 })),
];

function staffShiftHistory(query: string): Row[] {
  const q = new URLSearchParams(query);
  const from = q.get('date_from');
  const to = q.get('date_to');
  const station = q.get('station_id');
  const type = q.get('type_code');
  const typeName: Record<string, string> = { call_center: 'Nhân viên tổng đài', ticket_office: 'Nhân viên phòng vé' };
  const day = (r: Row) => String(r.closed_at ?? '').slice(0, 10);
  return staffHistory.filter(
    (r) => (!from || day(r) >= from) && (!to || day(r) <= to) && (!station || String(r.station_id) === station) && (!type || (type === 'admin' ? r.employee_type_name == null : r.employee_type_name === typeName[type])),
  );
}

const reportRow = (s: MockShift): Row => {
  const sum = (k: 'cash_amount' | 'transfer_amount') => s.stations.reduce((a, x) => a + x[k], 0);
  return {
    user_id: s.user_id,
    user_name: s.user_name,
    station_name: s.station_name,
    period_from: s.period_from,
    sold_ticket_count: s.sold,
    booked_ticket_count: s.booked,
    deposit_prepaid_amount: s.deposit,
    cash_amount: sum('cash_amount'),
    transfer_amount: sum('transfer_amount'),
    stations: s.stations,
    advances: s.advances,
    show_advance: s.show_advance,
  };
};

function shift(path: string, method: string, body: unknown): unknown {
  if (!path.startsWith('/closing/shift')) return undefined;
  const [p, query = ''] = path.split('?');
  const q = new URLSearchParams(query);
  const b = (body ?? {}) as Row;

  if (p === '/closing/shift/report' && method === 'GET') {
    const s = shifts.get(q.get('user_id') || ME_ID);
    if (!s) throw err(404, 'NOT_FOUND', 'Không tìm thấy nhân viên.');
    if (s.done) return reportRow({ ...s, sold: 0, booked: 0, deposit: 0, stations: [], advances: [] });
    return reportRow(s);
  }
  if (p === '/closing/shift/history' && method === 'GET') {
    const from = q.get('date_from');
    const to = q.get('date_to');
    // Ngày của bản ghi theo giờ máy (đủ cho dữ liệu giả); đầu nào bỏ trống thì không giới hạn.
    const day = (r: Row) => String(r.closed_at ?? '').slice(0, 10);
    return from || to ? history.filter((r) => (!from || day(r) >= from) && (!to || day(r) <= to)) : history;
  }
  if (p === '/closing/shift/pending-staff' && method === 'GET') return PENDING.filter((x) => !shifts.get(x.user_id)?.done);

  if (p === '/closing/shift' && method === 'POST') {
    const behalf = typeof b.on_behalf_of_user_id === 'string' && b.on_behalf_of_user_id ? b.on_behalf_of_user_id : null;
    const s = shifts.get(behalf ?? ME_ID);
    if (!s) throw err(404, 'NOT_FOUND', 'Không tìm thấy nhân viên.');
    if (behalf && !String(b.note ?? '').trim()) throw bad('Kết ca thay phải ghi chú lý do.');
    const expenses = Array.isArray(b.expenses) ? (b.expenses as Row[]) : [];
    for (const e of expenses) if (!String(e.reason ?? '').trim() || !(Number(e.amount) > 0)) throw bad('Dòng chi phải có lý do và số tiền lớn hơn 0.');
    if (s.done || (s.stations.length === 0 && s.advances.length === 0 && s.sold === 0 && s.booked === 0 && expenses.length === 0)) {
      throw err(422, 'NOTHING_TO_CLOSE', 'Không có dòng nào để kết ca.');
    }
    const actualCash = Number(b.actual_cash);
    const actualTransfer = Number(b.actual_transfer);
    if (!Number.isInteger(actualCash) || !Number.isInteger(actualTransfer) || actualCash % 1000 !== 0 || actualTransfer % 1000 !== 0)
      throw bad('Tiền thực tế phải là số nguyên, bội số 1.000đ.');
    const r = reportRow(s);
    const expense = expenses.reduce((a, e) => a + Number(e.amount), 0);
    const given = s.advances.filter((x) => x.kind === 'given').reduce((a, x) => a + x.amount, 0);
    const returned = s.advances.filter((x) => x.kind === 'returned').reduce((a, x) => a + x.amount, 0);
    const payable = Number(r.cash_amount) + Number(r.transfer_amount) - expense - given + returned;
    const rec: Row = {
      shift_closing_id: history.length + 10,
      user_name: s.user_name,
      closed_on_behalf_by_name: behalf ? ME : null,
      station_name: s.station_name,
      period_from: s.period_from,
      closed_at: now(),
      is_legacy: false,
      sold_ticket_count: s.sold,
      booked_ticket_count: s.booked,
      cash_amount: r.cash_amount,
      transfer_amount: r.transfer_amount,
      expense_amount: expense,
      advance_given_amount: given,
      advance_returned_amount: returned,
      payable_amount: payable,
      actual_cash: actualCash,
      actual_transfer: actualTransfer,
      diff_amount: actualCash + actualTransfer - payable,
      note: String(b.note ?? '').trim() || null,
    };
    s.done = true;
    if (!behalf) history.unshift(rec);
    return rec;
  }
  return undefined;
}

function reminders(path: string, method: string): unknown {
  if (method !== 'GET') return undefined;
  if (path === '/closing/reminders/trips') {
    const hoursSince = (at: string) => Math.floor((Date.now() - new Date(at).getTime()) / 3_600_000);
    const items = [...manifests.values()]
      .filter((m) => !m.frozen && hoursSince(m.departedAt) >= 72)
      .map((m) => ({ m, h: hoursSince(m.departedAt) }))
      .sort((a, b) => b.h - a.h)
      .map(({ m, h }) => {
        const t = tripOf(m.tripId);
        return {
          trip_id: t.id,
          trip_label: tripLabel(t),
          depart_date: iso(t.dayOffset),
          depart_time: `${t.time}:00`,
          plate: t.plate,
          departed_at: m.departedAt,
          hours_since_departed: h,
          has_open_reopen: !!openOf(m),
          advance_pending: m.givenAmount > 0 && !m.returned,
        };
      });
    // Phơi 3 / 4 mới khởi hành hôm qua nên chưa quá 72 giờ: thêm một phơi mẫu quá hạn để chạy thử chuông.
    if (!items.length) {
      const t = tripOf(3);
      items.push({
        trip_id: t.id,
        trip_label: tripLabel(t),
        depart_date: iso(t.dayOffset),
        depart_time: `${t.time}:00`,
        plate: t.plate,
        departed_at: hoursAgo(80),
        hours_since_departed: 80,
        has_open_reopen: false,
        advance_pending: true,
      });
    }
    return { remind_hours: 72, items };
  }
  if (path === '/closing/reminders/shifts') {
    return {
      remind_hours: 72,
      items: [
        {
          user_id: 'u-locked',
          name: 'Nguyễn Thị Hoa',
          code: 'NV00045',
          station_name: STATIONS[2],
          pending_since: hoursAgo(80),
          hours_pending: 80,
          reason: 'locked',
        },
        { user_id: ME_ID, name: ME, code: 'ADMIN', station_name: 'Admin', pending_since: hoursAgo(75), hours_pending: 75, reason: 'active' },
      ],
    };
  }
  return undefined;
}

export function handleClosingMock(path: string, method: string, body: unknown): unknown {
  if (path.startsWith('/admin/hr-stats/shift-closings') && method === 'GET') return staffShiftHistory(path.split('?')[1] ?? '');
  if (path.startsWith('/closing/reminders/')) return reminders(path.split('?')[0], method);
  if (path.startsWith('/closing/trips/')) return trip(path.split('?')[0], method, (body ?? {}) as Row);
  return shift(path, method, body);
}
