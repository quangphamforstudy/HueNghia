import { mockApiError, mockTripCrew, mockTripStatus } from '@/shared/api';
import { deepClone } from '@/shared/lib';
import { normalizePhone, planCancel } from '../../model/lib';
import type { Ticket, TripSeat } from '../../model/types';

/**
 * Dữ liệu giả CHO MODULE ĐẶT VÉ khi chạy dev không có backend (VITE_DEV_MOCK_DATA=true). Tầng `app` nạp và đăng ký qua
 * `setRequestInterceptor`. Lưu trong bộ nhớ trang (F5 là về ban đầu); JSON bám hợp đồng ở entities/ticket/api/ticketApi.ts.
 * Id phơi / ngày chạy / trạm / loại xe theo dữ liệu giả của entity trip / network / transport (không import chéo entity) — để nút
 * "Bán vé" trên thẻ phơi (trang Phơi xe) mở đúng phơi ở màn Đặt vé.
 * Mô phỏng các luật chính của ERD_DatVe để chạy thử giao diện: mã vé mới mọi lần (B3), tách vé khi bán một phần (B21), chia cọc theo
 * tỷ lệ ghế (B6), cọc chuyển trong nhóm khi hủy hẳn (B9), vé sold chỉ đọc (quyết định 20), khóa phơi (B12), sổ bản chụp ticket_history
 * + v_ticket_timeline (B33) và lộ trình route_stops của phơi. Backend là nơi quyết định.
 */

type Row = Record<string, unknown>;
type Payment = { kind: 'deposit' | 'payment' | 'refund' | 'transfer_out' | 'transfer_in'; amount: number; method: string | null };
interface MockTicket {
  ticket_id: number;
  trip_id: number;
  ticket_no: string;
  status: 'hold' | 'sold' | 'cancelled' | 'transferred';
  group_ticket_id: number | null;
  info: Row;
  unit_price: number;
  is_double_seat: boolean;
  zero_price_reason: string | null;
  payments: Payment[];
  booked_by_name: string;
  sold_by_name: string;
  created_at: string;
  updated_at: string;
  transferred_from_ticket_id?: number | null;
  restored_from_cancellation_id?: number | null;
  pax_order?: number | null;
}
interface MockSeat {
  seat_code: string;
  label: string;
  floor_type: 'down' | 'up' | 'extra' | 'sub';
  is_hidden: boolean;
  sort_order: number;
  price: number;
  ticket_id: number | null;
  /** NỐI TUYẾN: các vé KHÁC trên cùng ghế (theo chặng, không chồng nhau) — ticket_id là vé đầu. */
  more?: number[];
  boarded_at?: string | null;
}

const err = mockApiError;
const bad = (m: string) => err(422, 'VALIDATION_ERROR', m);
const now = () => new Date().toISOString();
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
const iso = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toLocaleDateString('sv-SE'); // YYYY-MM-DD theo giờ máy (khớp ô chọn ngày của màn Đặt vé)
const ME = 'Quản trị';

/* ---------- seed ---------- */

const STATIONS: Record<number, string> = {
  1: '508 Kinh Dương Vương',
  2: 'Bến xe Miền Đông',
  3: 'Bến xe Bình Dương',
  4: 'Bến xe Cần Thơ',
  5: 'Bến xe Long Xuyên',
  6: 'Bến xe Tân Châu',
};
/** Điểm dừng (stop_station) mẫu — mỗi điểm gắn một trạm (station_id), gợi ý ô Địa điểm rước / Trung chuyển. */
const STOPS = [
  { stop_station_id: 1, station_id: 1, name: 'Ngã tư Bảy Hiền' },
  { stop_station_id: 2, station_id: 1, name: 'Công viên Hoàng Văn Thụ' },
  { stop_station_id: 3, station_id: 2, name: 'Ngã tư Thủ Đức' },
  { stop_station_id: 4, station_id: 3, name: 'Ngã tư Sở Sao' },
  { stop_station_id: 5, station_id: 4, name: 'Bến phà Cần Thơ' },
  { stop_station_id: 6, station_id: 5, name: 'Chợ Long Xuyên' },
  { stop_station_id: 7, station_id: 6, name: 'Chợ Tân Châu' },
];
const VEHICLE_TYPES: Record<number, string> = { 1: 'Giường nằm 34', 2: 'Giường nằm 36' };

interface MockTrip {
  id: number;
  code: string;
  name: string;
  depart_date: string;
  depart_time: string;
  direction_id: number;
  direction_label: string;
  route_id: number;
  route_label: string;
  vehicle_type_id: number;
  /** Xe / tài xế / phụ xe lúc nạp (id theo kho giả Thiết lập vận tải); kho giả Phơi xe lưu lại thì đọc mockTripCrew. */
  vehicle_id: number | null;
  driver_id: number | null;
  helper_id: number | null;
  status: 'open' | 'departed' | 'reopened' | 'cancelled';
  from: number[];
  to: number[];
}
/** Trạm đi / đến của từng phơi (trip.from_station_id / to_station_id) — khớp tên phơi. */
const TRIP_ENDS: Record<number, [number, number]> = { 1: [2, 5], 2: [2, 6], 3: [1, 5], 4: [3, 6], 5: [2, 6], 6: [2, 5], 7: [2, 6] };
const SG_AG = { direction_id: 1, direction_label: 'Sài Gòn - An Giang' };
const BD_AG = { direction_id: 2, direction_label: 'Bình Dương - An Giang' };
const trips: MockTrip[] = [
  {
    id: 1,
    code: 'PX00001',
    name: 'Bến xe Miền Đông - Bến xe Long Xuyên',
    depart_date: iso(0),
    depart_time: '07:30',
    ...SG_AG,
    route_id: 1,
    route_label: 'Sài Gòn - Long Xuyên',
    vehicle_type_id: 1,
    vehicle_id: 1,
    driver_id: 101,
    helper_id: 201,
    status: 'open',
    from: [1, 2, 4],
    to: [4, 5],
  },
  {
    id: 2,
    code: 'PX00002',
    name: 'Bến xe Miền Đông - Bến xe Tân Châu',
    depart_date: iso(0),
    depart_time: '21:00',
    ...SG_AG,
    route_id: 2,
    route_label: 'Sài Gòn - Tân Châu',
    vehicle_type_id: 2,
    vehicle_id: null,
    driver_id: null,
    helper_id: null,
    status: 'open',
    from: [1, 2],
    to: [5, 6],
  },
  {
    id: 3,
    code: 'PX00003',
    name: '508 Kinh Dương Vương - Bến xe Long Xuyên',
    depart_date: iso(0),
    depart_time: '09:00',
    ...SG_AG,
    route_id: 1,
    route_label: 'Sài Gòn - Long Xuyên',
    vehicle_type_id: 1,
    vehicle_id: 2,
    driver_id: 102,
    helper_id: 202,
    status: 'departed',
    from: [1, 2],
    to: [5],
  },
  {
    id: 4,
    code: 'PX00004',
    name: 'Bến xe Bình Dương - Bến xe Tân Châu',
    depart_date: iso(0),
    depart_time: '13:00',
    ...BD_AG,
    route_id: 3,
    route_label: 'Bình Dương - Tân Châu',
    vehicle_type_id: 1,
    vehicle_id: 3,
    driver_id: 103,
    helper_id: null,
    status: 'reopened',
    from: [3],
    to: [5, 6],
  },
  {
    id: 5,
    code: 'PX00005',
    name: 'Bến xe Miền Đông - Bến xe Tân Châu',
    depart_date: iso(1),
    depart_time: '15:00',
    ...SG_AG,
    route_id: 2,
    route_label: 'Sài Gòn - Tân Châu',
    vehicle_type_id: 2,
    vehicle_id: null,
    driver_id: null,
    helper_id: null,
    status: 'cancelled',
    from: [2],
    to: [6],
  },
  {
    id: 6,
    code: 'PX00006',
    name: 'Bến xe Miền Đông - Bến xe Long Xuyên',
    depart_date: iso(1),
    depart_time: '07:30',
    ...SG_AG,
    route_id: 1,
    route_label: 'Sài Gòn - Long Xuyên',
    vehicle_type_id: 1,
    vehicle_id: null,
    driver_id: null,
    helper_id: null,
    status: 'open',
    from: [1, 2, 4],
    to: [4, 5],
  },
  {
    id: 7,
    code: 'PX00007',
    name: 'Bến xe Miền Đông - Bến xe Tân Châu',
    depart_date: iso(-3),
    depart_time: '19:30',
    ...SG_AG,
    route_id: 2,
    route_label: 'Sài Gòn - Tân Châu',
    vehicle_type_id: 2,
    vehicle_id: 7,
    driver_id: 101,
    helper_id: 201,
    status: 'departed',
    from: [1, 2],
    to: [5, 6],
  },
];

/** Giá theo (đi, đến, loại xe) — station_price giả. */
const FARES: Array<[number, number, number, number, number]> = [
  [1, 5, 1, 280000, 520000],
  [2, 5, 1, 270000, 500000],
  [4, 5, 1, 120000, 0],
  [1, 4, 1, 200000, 0],
  [2, 4, 1, 190000, 0],
  [3, 5, 1, 250000, 460000],
  [3, 6, 1, 300000, 560000],
  [1, 6, 2, 320000, 600000],
  [2, 6, 2, 310000, 580000],
  [1, 5, 2, 290000, 540000],
  [2, 5, 2, 280000, 520000],
];
const faresOf = (t: MockTrip) =>
  FARES.filter(([f, to, vt]) => vt === t.vehicle_type_id && routeIds(t).indexOf(f) >= 0 && routeIds(t).indexOf(f) < routeIds(t).indexOf(to)).map(
    ([f, to, , price, dbl]) => ({
      from_station_id: f,
      to_station_id: to,
      price,
      double_seat_price: dbl,
    }),
  );

/** Sơ đồ 2 tầng, 3 ô / hàng: 34 ghế = 17 + 17 (ô cuối mỗi tầng ẩn), 36 ghế = 18 + 18. */
function buildSeats(t: MockTrip): MockSeat[] {
  const perFloor = t.vehicle_type_id === 2 ? 18 : 17;
  const price = t.vehicle_type_id === 2 ? 310000 : 280000;
  const floor = (prefix: string, type: 'down' | 'up', base: number): MockSeat[] =>
    Array.from({ length: 18 }, (_, i) => ({
      seat_code: i < perFloor ? `${prefix}${i + 1}` : `${prefix}-X${i}`,
      label: '',
      floor_type: type,
      is_hidden: i >= perFloor,
      sort_order: base + i,
      price,
      ticket_id: null,
    }));
  return [...floor('A', 'down', 0), ...floor('B', 'up', 100)];
}
const seats = new Map<number, MockSeat[]>(trips.map((t) => [t.id, buildSeats(t)]));

let ticketSeq = 0;
let ticketIdSeq = 0;
let cancelSeq = 0;
const tickets: MockTicket[] = [];
/** ticket_reprint: các lần in lại vé đã bán (POST /booking/trips/:id/reprints). */
const reprints: Row[] = [];
/** Lên xe thủ công giả: `${ticket_id}:${seat_code}` → lúc + người xác nhận. */
const manualBoarding = new Map<string, { at: string; by: string }>();
/** Lơ xe quét QR (C18) — tách khỏi xác nhận thủ công để sơ đồ ghế trả boarded_manual = false cho các vé này. */
const scannedBoarding = new Map<string, { at: string; by: string }>();

/** seat_holds giả: phơi → các ghế đang chọn. */
const holds = new Map<number, Set<string>>();
let reprintSeq = 0;
let reprintBatchSeq = 0;
const cancellations: Row[] = [];
/** ticket_history giả (B33): mỗi thao tác ghi một bản chụp vé. */
const history: Row[] = [];
let historySeq = 0;
const nextTicketNo = () => `SGCD-${String(++ticketSeq).padStart(4, '0')}`;

const info = (o: Partial<Row>): Row => ({
  customer_name: null,
  phone: null,
  phone_extra: [],
  guest_type: 'Khách trạm',
  from_station_id: null,
  to_station_id: null,
  first_stop: '',
  last_stop: '',
  pickup_address: null,
  pickup_stop_id: null,
  dropoff_address: null,
  dropoff_stop_id: null,
  has_luggage: false,
  luggage_note: null,
  note: null,
  agent_id: null,
  agent_name: null,
  ...o,
});

function seed(tripId: number, codes: string[], status: 'hold' | 'sold', i: Row, price: number, payments: Payment[], group: number | null = null) {
  const t: MockTicket = {
    ticket_id: ++ticketIdSeq,
    trip_id: tripId,
    ticket_no: nextTicketNo(),
    status,
    group_ticket_id: group,
    info: info(i),
    unit_price: price,
    is_double_seat: false,
    zero_price_reason: price === 0 ? 'Vé mời' : null,
    payments,
    booked_by_name: 'Nguyễn Thị Hoa',
    sold_by_name: 'Nguyễn Thị Hoa',
    // Giờ thao tác giả cách nhau vài phút để tab Lịch sử sắp theo thời gian có thứ tự rõ.
    created_at: minutesAgo(200 - ticketIdSeq * 9),
    updated_at: minutesAgo(200 - ticketIdSeq * 9),
  };
  tickets.push(t);
  for (const c of codes) {
    const s = seats.get(tripId)?.find((x) => x.seat_code === c);
    if (s) s.ticket_id = t.ticket_id;
  }
  return t;
}
const st = (id: number) => ({ from_station_id: id, first_stop: STATIONS[id] });
const en = (id: number) => ({ to_station_id: id, last_stop: STATIONS[id] });
seed(1, ['A1'], 'sold', { customer_name: 'Nguyễn Văn Long', phone: '0901234567', ...st(2), ...en(5), note: 'Ngồi gần cửa' }, 270000, [
  { kind: 'payment', amount: 270000, method: 'Tiền mặt' },
]);
// Ghế A1 phơi 1 đã được lơ xe quét QR lên xe (B36) để thẻ xanh lá có dữ liệu xem thử.
{
  const boarded = seats.get(1)?.find((x) => x.seat_code === 'A1');
  if (boarded) boarded.boarded_at = minutesAgo(15);
}
// Vé nhóm: MỖI GHẾ MỘT VÉ cùng group_ticket_id (A2, A3, A6 là ba vé). Cọc 200.000đ của nhóm chia đều cho hai vé A2, A3.
const nhom = { customer_name: 'Trần Thị Mai', phone: '0912345678', ...st(1), ...en(5), has_luggage: true, luggage_note: '1 vali lớn' };
const g = seed(1, ['A2'], 'hold', nhom, 280000, [{ kind: 'deposit', amount: 100000, method: 'Chuyển khoản' }]);
g.group_ticket_id = g.ticket_id;
seed(1, ['A3'], 'hold', nhom, 280000, [{ kind: 'deposit', amount: 100000, method: 'Chuyển khoản' }], g.ticket_id);
seed(1, ['A6'], 'hold', { customer_name: 'Trần Thị Mai', phone: '0912345678', ...st(1), ...en(5) }, 280000, [], g.ticket_id);
seed(
  1,
  ['A5'],
  'hold',
  {
    customer_name: 'Phạm Quốc Bảo',
    phone: '0987654321',
    shuttle_drivers: [{ leg: 'pickup', driver_name: 'Trần Văn Hải', driver_phone: '0903555111', done: false }],
    shuttle_printed_legs: ['pickup'],
    guest_type: 'Trung chuyển',
    ...st(2),
    ...en(5),
    pickup_address: 'Ngã tư Thủ Đức',
    pickup_stop_id: 3,
    dropoff_address: 'Chợ Long Xuyên',
    dropoff_stop_id: 6,
  },
  270000,
  [],
);
seed(
  1,
  ['B1'],
  'sold',
  { customer_name: 'Lê Thị Thu', phone: '0934567890', guest_type: 'Rước đường', ...st(4), ...en(5), pickup_address: 'Ngã ba Lộ Tẻ' },
  120000,
  [{ kind: 'payment', amount: 120000, method: 'Chuyển khoản' }],
);
seed(1, ['B4'], 'sold', { customer_name: 'Hồ Văn Tài', phone: '0978111222', ...st(2), ...en(5), agent_id: 1, agent_name: 'Đại lý Phương Trang' }, 0, []);
seed(4, ['A1', 'A4'], 'sold', { customer_name: 'Võ Thanh Tâm', phone: '0909888777', ...st(3), ...en(6) }, 300000, [
  { kind: 'payment', amount: 600000, method: 'Tiền mặt' },
]);
seed(3, ['A2'], 'sold', { customer_name: 'Đỗ Minh Khang', phone: '0911222333', ...st(2), ...en(5) }, 270000, [
  { kind: 'payment', amount: 270000, method: 'Tiền mặt' },
]);
seed(7, ['A3', 'A4'], 'sold', { customer_name: 'Nguyễn Văn Long', phone: '0901234567', ...st(2), ...en(6), note: 'Khách quen' }, 310000, [
  { kind: 'payment', amount: 620000, method: 'Tiền mặt' },
]);
seed(
  7,
  ['B2'],
  'sold',
  {
    customer_name: 'Trần Thị Mai',
    phone: '0912345678',
    guest_type: 'Trung chuyển',
    ...st(1),
    ...en(6),
    pickup_address: '88 Hậu Giang, Q6',
    dropoff_address: 'Chợ Tân Châu',
    dropoff_stop_id: 7,
  },
  320000,
  [{ kind: 'payment', amount: 320000, method: 'Chuyển khoản' }],
);
// Một vé đã hủy hẳn (ghế A9 phơi 1) để nút "Ghế hủy" của tab Lịch sử có dữ liệu.
{
  const gone = seed(1, ['A9'], 'hold', { customer_name: 'Lý Gia Hân', phone: '0966555444', ...st(1), ...en(5) }, 280000, []);
  gone.status = 'cancelled';
  const seat = seats.get(1)?.find((x) => x.seat_code === 'A9');
  if (seat) seat.ticket_id = null;
  cancellations.push({
    cancellation_id: ++cancelSeq,
    trip_id: 1,
    ticket_id: gone.ticket_id,
    ticket_no: gone.ticket_no,
    seat_code: 'A9',
    prev_status: 'hold',
    unit_price: 280000,
    reason: 'Khách đổi ngày đi',
    cancelled_at: minutesAgo(30),
    cancelled_by_name: 'Nguyễn Thị Hoa',
    cancelled_by_code: 'NV00002',
    customer_name: gone.info.customer_name,
    phone: gone.info.phone,
    first_stop: gone.info.first_stop,
    last_stop: gone.info.last_stop,
    guest_type: gone.info.guest_type ?? 'Khách trạm',
    pickup_address: gone.info.pickup_address ?? '',
    dropoff_address: gone.info.dropoff_address ?? '',
    note: 'Khách hẹn gọi lại',
    refund_amount: 0,
  });
}

const agents: Row[] = [
  { id: 1, code: 'DL001', name: 'Đại lý Phương Trang', commission_rate: 5 },
  { id: 2, code: 'DL002', name: 'Đại lý Kim Long', commission_rate: 7.5 },
];
const settings = { require_phone: true, require_name: false };

/* ---------- tính toán ---------- */

const tripOf = (id: unknown) => {
  const t = trips.find((x) => x.id === Number(id));
  if (!t) throw err(404, 'NOT_FOUND', 'Không tìm thấy phơi xe.');
  return t;
};
const seatsOf = (tripId: number) => seats.get(tripId) ?? [];
const codesOf = (t: MockTicket) =>
  seatsOf(t.trip_id)
    .filter((s) => s.ticket_id === t.ticket_id || !!s.more?.includes(t.ticket_id))
    .map((s) => s.seat_code);

/* ---------- NỐI TUYẾN (BACKEND_TODO C13): một ghế nhiều vé theo chặng ---------- */
/** Vị trí trạm trong lộ trình phơi (route_stops); không thuộc lộ trình / chưa có mã → null. */
const seqIn = (trip: MockTrip, stationId: unknown) => {
  const i = routeStopsRow(trip).findIndex((r) => r.station_id === stationId);
  return i < 0 ? null : i;
};
const lastSeqOf = (trip: MockTrip) => routeStopsRow(trip).length - 1;
/** Chặng [from, to) theo trạm đi / đến; thiếu mã trạm = cả tuyến. */
const segFor = (trip: MockTrip, fromId: unknown, toId: unknown) => ({ from: seqIn(trip, fromId) ?? 0, to: seqIn(trip, toId) ?? lastSeqOf(trip) });
const segOfTicket = (t: MockTicket) => segFor(tripOf(t.trip_id), t.info.from_station_id, t.info.to_station_id);
const idsOn = (s: MockSeat) => [s.ticket_id, ...(s.more ?? [])].filter((x): x is number => x != null);
const placeOn = (s: MockSeat, id: number) => {
  if (s.ticket_id == null) s.ticket_id = id;
  else s.more = [...(s.more ?? []), id];
};
const takeOff = (s: MockSeat, id: number) => {
  if (s.ticket_id === id) s.ticket_id = s.more?.shift() ?? null;
  else s.more = (s.more ?? []).filter((x) => x !== id);
  if (!s.more?.length) delete s.more;
};
const seatTicketRows = (s: MockSeat) =>
  idsOn(s)
    .map((id) => {
      const t = tickets.find((x) => x.ticket_id === id);
      const seg = t ? segOfTicket(t) : { from: null, to: null };
      return { ticket_id: id, from_seq: seg.from, to_seq: seg.to };
    })
    .sort((a, b) => (a.from_seq ?? 0) - (b.from_seq ?? 0));
const sumKinds = (t: MockTicket, kinds: Payment['kind'][]) => t.payments.filter((p) => kinds.includes(p.kind)).reduce((a, p) => a + p.amount, 0);
const paidOf = (t: MockTicket) => sumKinds(t, ['deposit', 'payment', 'transfer_in']) - sumKinds(t, ['refund', 'transfer_out']);
const statusOf = (t: MockTrip) => mockTripStatus.get(t.id) ?? t.status;
/**
 * Biển số / tên tài xế, phụ xe theo id — chép từ kho giả Thiết lập vận tải (entities/transport, không import chéo entity); xe 7 chỉ có ở
 * phơi cũ đã chạy của kho này.
 */
const PLATES: Record<number, string> = {
  1: '67B-012.34',
  2: '67B-045.67',
  3: '67B-089.10',
  4: '67B-111.22',
  5: '67B-333.44',
  6: '67A-555.66',
  7: '67B-077.88',
};
const STAFF_NAMES: Record<number, string> = {
  101: 'Lê Văn Cường',
  102: 'Võ Minh Dũng',
  103: 'Phan Thanh Hải',
  104: 'Đỗ Quang Huy',
  201: 'Đặng Quốc Em',
  202: 'Bùi Văn Khoa',
  203: 'Ngô Minh Lâm',
};
/** Xe / tài xế / phụ xe hiện tại của phơi (bản kho giả Phơi xe vừa lưu, nếu có) kèm biển số và tên. */
function crewOf(t: MockTrip): Row {
  const c = mockTripCrew.get(t.id) ?? { vehicle_id: t.vehicle_id, driver_id: t.driver_id, helper_id: t.helper_id };
  const name = (id: number | null) => (id == null ? null : (STAFF_NAMES[id] ?? null));
  return {
    vehicle_id: c.vehicle_id,
    driver_id: c.driver_id,
    helper_id: c.helper_id,
    plate: c.vehicle_id == null ? null : (PLATES[c.vehicle_id] ?? null),
    driver_name: name(c.driver_id),
    helper_name: name(c.helper_id),
  };
}
const locked = (t: MockTrip) => statusOf(t) === 'cancelled' || statusOf(t) === 'departed';
const live = (tripId: number) => tickets.filter((t) => t.trip_id === tripId && (t.status === 'hold' || t.status === 'sold'));

const tripRow = (t: MockTrip): Row => {
  const s = seatsOf(t.id);
  return {
    id: t.id,
    code: t.code,
    name: t.name,
    depart_date: t.depart_date,
    depart_time: `${t.depart_time}:00`,
    direction_id: t.direction_id,
    direction_label: t.direction_label,
    route_id: t.route_id,
    route_label: t.route_label,
    from_station_id: TRIP_ENDS[t.id][0],
    to_station_id: TRIP_ENDS[t.id][1],
    // Luật chung 15/11/2026: mọi trạm trên lộ trình đều lên / xuống được (trạm đầu chỉ lên, trạm cuối chỉ xuống).
    board_station_ids: routeIds(t).slice(0, -1),
    alight_station_ids: routeIds(t).slice(1),
    route_station_ids: routeIds(t),
    vehicle_type_name: VEHICLE_TYPES[t.vehicle_type_id],
    vehicle_type_id: t.vehicle_type_id,
    ...crewOf(t),
    status: statusOf(t),
    sell_locked: locked(t),
    seat_total: s.filter((x) => !x.is_hidden && x.floor_type !== 'extra').length,
    seat_booked: s.filter((x) => x.ticket_id != null).length,
  };
};

const ticketRow = (t: MockTicket): Row => {
  const codes = codesOf(t);
  const paid = paidOf(t);
  const total = t.unit_price * codes.length;
  return {
    ticket_id: t.ticket_id,
    ticket_no: t.ticket_no,
    status: t.status,
    group_ticket_id: t.group_ticket_id,
    ...t.info,
    unit_price: t.unit_price,
    is_double_seat: t.is_double_seat,
    zero_price_reason: t.zero_price_reason,
    seat_codes: codes,
    deposit_amount: sumKinds(t, ['deposit']),
    deposit_method: [...t.payments].reverse().find((p) => p.kind === 'deposit')?.method ?? null,
    paid_amount: paid,
    total_amount: total,
    remaining_amount: Math.max(0, total - paid),
    booked_by_name: t.booked_by_name,
    booked_by_code: staffOf(t.booked_by_name)?.code ?? '',
    sold_by_name: t.sold_by_name,
    sold_by_code: t.status === 'sold' ? (staffOf(t.sold_by_name)?.code ?? '') : '',
    history_count: history.filter((h) => h.ticket_id === t.ticket_id).length,
    created_at: t.created_at,
    updated_at: t.updated_at,
    pax_order: t.pax_order ?? null,
  };
};

/** Dạng model của vé để dùng lại planCancel (cùng công thức với hộp thoại hủy). */
const asModel = (t: MockTicket): Ticket => {
  const r = ticketRow(t);
  return {
    id: t.ticket_id,
    ticketNo: t.ticket_no,
    status: t.status as 'hold' | 'sold',
    groupTicketId: t.group_ticket_id,
    customerName: String(r.customer_name ?? ''),
    phone: String(r.phone ?? ''),
    phoneExtra: [],
    shuttleDrivers: [],
    shuttlePrintedLegs: ((r.shuttle_printed_legs as Array<'pickup' | 'dropoff'> | undefined) ?? []),
    guestType: 'Khách trạm',
    firstStop: '',
    lastStop: '',
    fromStationId: null,
    toStationId: null,
    pickupAddress: '',
    pickupStopId: null,
    dropoffAddress: '',
    dropoffStopId: null,
    hasLuggage: false,
    luggageNote: '',
    note: '',
    unitPrice: t.unit_price,
    isDoubleSeat: t.is_double_seat,
    zeroPriceReason: '',
    agentId: null,
    agentName: '',
    seatCodes: codesOf(t),
    depositAmount: Number(r.deposit_amount),
    depositMethod: null,
    paidAmount: Number(r.paid_amount),
    totalAmount: Number(r.total_amount),
    remainingAmount: Number(r.remaining_amount),
    bookedByName: '',
    bookedByCode: '',
    soldByName: '',
    soldByCode: '',
    historyCount: 0,
    createdAt: Date.parse(t.created_at),
    updatedAt: Date.parse(t.updated_at),
    paxOrder: t.pax_order ?? null,
    channel: 'counter',
    onlinePending: false,
    holdExpiresAt: null,
    paymentOrderId: null,
  };
};
const asSeatModel = (s: MockSeat): TripSeat => ({
  seatCode: s.seat_code,
  label: s.label,
  floorType: s.floor_type,
  isHidden: s.is_hidden,
  sortOrder: s.sort_order,
  price: s.price,
  ticketId: s.ticket_id,
  tickets: seatTicketRows(s).map((x) => ({ ticketId: x.ticket_id, fromSeq: x.from_seq, toSeq: x.to_seq })),
});

/* ---------- kiểm tra (bộ kiểm chung B4) ---------- */

function guardTrip(t: MockTrip) {
  if (t.status === 'cancelled') throw err(409, 'TRIP_LOCKED', 'Phơi đã hủy — không đặt / bán vé được.');
  if (locked(t)) throw err(409, 'TRIP_LOCKED', 'Phơi đã khởi hành, chưa Re-open — không thao tác vé được.');
}
function cleanInfo(b: Row, isNew: boolean, prev?: Row): Row {
  const phone = normalizePhone(String(b.phone ?? ''));
  const name = String(b.customer_name ?? '').trim();
  const needPhone = prev ? !!normalizePhone(String(prev.phone ?? '')) : isNew && settings.require_phone;
  const needName = prev ? !!String(prev.customer_name ?? '').trim() : isNew && settings.require_name;
  if (needPhone && !phone) throw bad('Vui lòng nhập số điện thoại.');
  if (needName && !name) throw bad('Vui lòng nhập họ tên khách.');
  if (!String(b.last_stop ?? '').trim()) throw bad('Vui lòng chọn trạm đến.');
  const gt = String(b.guest_type ?? 'Khách trạm');
  if (!['Khách trạm', 'Trung chuyển', 'Rước đường'].includes(gt)) throw bad('Loại khách không hợp lệ.');
  if (gt !== 'Khách trạm' && !String(b.pickup_address ?? '').trim()) throw bad('Thiếu điểm đón (trung chuyển / rước đường).');
  if (gt === 'Rước đường' && !String(b.first_stop ?? '').trim()) throw bad('Khách rước đường phải có trạm đi.');
  // ERD_DatVe C29: điểm dừng phải tồn tại, đang hoạt động và thuộc trạm đi của vé; không chọn (gõ tay) thì để trống.
  const stop = b.pickup_stop_id == null ? null : STOPS.find((x) => x.stop_station_id === b.pickup_stop_id);
  if (b.pickup_stop_id != null && !stop) throw bad('Điểm dừng không tồn tại.');
  if (stop && b.from_station_id != null && stop.station_id !== b.from_station_id) throw bad('Điểm dừng không thuộc trạm đi của vé.');
  const dropStop = b.dropoff_stop_id == null ? null : STOPS.find((x) => x.stop_station_id === b.dropoff_stop_id);
  if (b.dropoff_stop_id != null && !dropStop) throw bad('Điểm dừng không tồn tại.');
  if (dropStop && b.to_station_id != null && dropStop.station_id !== b.to_station_id) throw bad('Điểm dừng không thuộc trạm đến của vé.');
  const agent = b.agent_id == null ? null : agents.find((a) => a.id === b.agent_id);
  if (b.agent_id != null && !agent) throw bad('Đại lý không tồn tại.');
  return info({
    customer_name: name || null,
    phone: phone || null,
    phone_extra: (b.phone_extra as string[] | undefined) ?? [],
    guest_type: gt,
    from_station_id: b.from_station_id ?? null,
    to_station_id: b.to_station_id ?? null,
    first_stop: String(b.first_stop ?? ''),
    last_stop: String(b.last_stop ?? ''),
    pickup_address: b.pickup_address ?? null,
    pickup_stop_id: stop ? stop.stop_station_id : null,
    dropoff_address: b.dropoff_address ?? null,
    dropoff_stop_id: dropStop ? dropStop.stop_station_id : null,
    has_luggage: !!b.has_luggage,
    luggage_note: b.luggage_note ?? null,
    note: b.note ?? null,
    agent_id: agent ? agent.id : null,
    agent_name: agent ? agent.name : null,
  });
}
function checkPrice(b: Row) {
  const p = Number(b.unit_price);
  if (!Number.isInteger(p) || p < 0) throw bad('Giá vé không hợp lệ.');
  if (p === 0 && !String(b.zero_price_reason ?? '').trim()) throw bad('Giá vé 0đ phải có lý do.');
  return p;
}
/**
 * Ghế còn chỗ: trống hẳn, hoặc (nối tuyến, có `seg`) mọi vé đang có trên ghế không chồng chặng `seg`. `seg` là mảng thì mỗi ghế một chặng
 * (chuyển nhiều vé có chặng khác nhau, ghế đích thứ i nhận vé nguồn thứ i).
 */
function takeEmpty(tripId: number, codes: unknown, segs: { from: number; to: number } | null | Array<{ from: number; to: number } | null> = null): MockSeat[] {
  const list = (codes as string[] | undefined) ?? [];
  if (!list.length) throw bad('Chưa chọn ghế.');
  return list.map((c, i) => {
    const seg = Array.isArray(segs) ? (segs[i] ?? null) : segs;
    const s = seatsOf(tripId).find((x) => x.seat_code === c && !x.is_hidden);
    if (!s) throw bad(`Ghế ${c} không tồn tại.`);
    const busy = idsOn(s)
      .map((id) => tickets.find((x) => x.ticket_id === id))
      .filter((t): t is MockTicket => !!t)
      .map(segOfTicket);
    const clash = seg ? busy.some((u) => u.from < seg.to && seg.from < u.to) : busy.length > 0;
    if (clash) throw err(409, 'SEAT_TAKEN', `Ghế ${c} vừa có người đặt — chọn ghế khác.`);
    return s;
  });
}
const method = (v: unknown) => {
  if (v !== 'Tiền mặt' && v !== 'Chuyển khoản') throw bad('Chọn phương thức thanh toán.');
  return v;
};
const ticketOf = (id: unknown) => {
  const t = tickets.find((x) => x.ticket_id === Number(id) && (x.status === 'hold' || x.status === 'sold'));
  if (!t) throw err(404, 'NOT_FOUND', 'Không tìm thấy vé.');
  return t;
};
const newTicket = (base: Partial<MockTicket> & Pick<MockTicket, 'trip_id' | 'status' | 'info' | 'unit_price'>): MockTicket => {
  const t: MockTicket = {
    ticket_id: ++ticketIdSeq,
    ticket_no: nextTicketNo(),
    group_ticket_id: null,
    is_double_seat: false,
    zero_price_reason: null,
    payments: [],
    booked_by_name: ME,
    sold_by_name: ME,
    created_at: now(),
    updated_at: now(),
    ...base,
  };
  tickets.push(t);
  return t;
};
/** Chuyển tiền giữa 2 vé bằng cặp transfer_out / transfer_in (B6, B23). */
function moveMoney(from: MockTicket, to: MockTicket, amount: number) {
  if (amount <= 0) return;
  from.payments.push({ kind: 'transfer_out', amount, method: null });
  to.payments.push({ kind: 'transfer_in', amount, method: null });
}
/** Áp phần thông tin chung cho các vé hold khác cùng nhóm (B30). */
function propagate(t: MockTicket) {
  if (t.group_ticket_id == null) return;
  for (const x of live(t.trip_id)) if (x !== t && x.status === 'hold' && x.group_ticket_id === t.group_ticket_id) x.info = { ...t.info };
}
const pickOne = (t: MockTicket) => ({ ticket_id: t.ticket_id, ticket_no: t.ticket_no });
/** Đặt / bán N ghế: vé đầu (tương thích) + `tickets[]` của mọi vé vừa tạo. */
const pickBatch = (ts: MockTicket[]) => ({
  ...pickOne(ts[0]),
  tickets: ts.map((t) => ({ ticket_id: t.ticket_id, ticket_no: t.ticket_no, seat_codes: codesOf(t) })),
});

/* ---------- lịch sử (B33, B34) ---------- */

/** Nhân viên giả + trạm chính: booked_station / selling_station của vé suy từ người đặt / bán. */
const STAFF = [
  { id: 'u-hoa', code: 'NV00002', name: 'Nguyễn Thị Hoa', station_id: 2 },
  { id: 'u-admin', code: 'NV00001', name: ME, station_id: 1 },
];
const staffOf = (name: unknown) => STAFF.find((s) => s.name === name);
const fold = (v: unknown) =>
  String(v ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase();
const slotOf = (hhmm: string) => {
  const h = Number(hhmm.slice(0, 2));
  return h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening';
};
const tripMatch = (t: MockTrip, q: URLSearchParams) =>
  (!q.get('date') || t.depart_date === q.get('date')) &&
  (!q.get('direction_id') || t.direction_id === Number(q.get('direction_id'))) &&
  (!q.get('route_id') || t.route_id === Number(q.get('route_id'))) &&
  (!q.get('hour') || slotOf(t.depart_time) === q.get('hour'));
const textMatch = (q: URLSearchParams, parts: unknown[]) => {
  const kw = fold(q.get('q')).trim();
  return !kw || parts.some((x) => fold(x).includes(kw));
};
function pageOf(list: Row[], q: URLSearchParams) {
  const size = Math.max(1, Number(q.get('page_size')) || 15);
  const page = Math.max(1, Number(q.get('page')) || 1);
  return { items: list.slice((page - 1) * size, page * size), total: list.length };
}
const tripPart = (t: MockTrip) => ({
  trip_id: t.id,
  trip_name: t.name,
  route_label: t.route_label,
  depart_date: t.depart_date,
  depart_time: `${t.depart_time}:00`,
});

const seatCmp = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

function historyRows(q: URLSearchParams) {
  const staff = q.get('staff_id');
  const station = q.get('station_id') ? Number(q.get('station_id')) : null;
  return tickets
    .filter((t) => t.status === 'hold' || t.status === 'sold')
    .filter((t) => tripMatch(tripOf(t.trip_id), q))
    .filter((t) => textMatch(q, [t.ticket_no, t.info.customer_name, t.info.phone, ...(t.info.phone_extra as string[])]))
    .filter((t) => {
      const booker = staffOf(t.booked_by_name);
      const seller = t.status === 'sold' ? staffOf(t.sold_by_name) : undefined;
      return (!staff || booker?.id === staff || seller?.id === staff) && (station == null || booker?.station_id === station || seller?.station_id === station);
    })
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    .map((t): Row => {
      const trip = tripOf(t.trip_id);
      const codes = codesOf(t);
      const booker = staffOf(t.booked_by_name);
      return {
        ticket_id: t.ticket_id,
        ticket_no: t.ticket_no,
        group_ticket_id: t.group_ticket_id,
        status: t.status,
        ...tripPart(trip),
        plate: crewOf(trip).plate,
        vehicle_type_name: VEHICLE_TYPES[trip.vehicle_type_id],
        driver_name: crewOf(trip).driver_name,
        helper_name: crewOf(trip).helper_name,
        ...t.info,
        zero_price_reason: t.zero_price_reason,
        seat_codes: codes,
        seat_count: codes.length,
        sub_seat_count: seatsOf(t.trip_id).filter((s) => s.ticket_id === t.ticket_id && s.floor_type === 'sub').length,
        total_amount: t.unit_price * codes.length,
        booked_by_name: t.booked_by_name,
        booked_by_code: booker?.code ?? null,
        booked_station_name: booker ? STATIONS[booker.station_id] : null,
        sold_by_name: t.status === 'sold' ? t.sold_by_name : null,
        sold_by_code: t.status === 'sold' ? (staffOf(t.sold_by_name)?.code ?? null) : null,
        channel: 'counter',
        acted_at: t.updated_at,
      };
    })
    .reduce<Row[]>((out, r) => {
      // Như backend (C21): MỖI NHÓM (cùng group_ticket_id, cùng trạng thái) MỘT dòng — ghế và tiền cộng, ticket_nos[] giữ mã mọi vé, dòng đầu (mới nhất) làm gốc.
      const at = r.group_ticket_id == null ? -1 : out.findIndex((x) => x.group_ticket_id === r.group_ticket_id && x.status === r.status);
      if (at < 0) return [...out, { ...r, ticket_nos: [r.ticket_no] }];
      const cur = out[at];
      out[at] = {
        ...cur,
        ticket_nos: [...(cur.ticket_nos as string[]), r.ticket_no],
        seat_codes: [...(cur.seat_codes as string[]), ...(r.seat_codes as string[])].sort(seatCmp),
        seat_count: Number(cur.seat_count) + Number(r.seat_count),
        sub_seat_count: Number(cur.sub_seat_count) + Number(r.sub_seat_count),
        total_amount: Number(cur.total_amount) + Number(r.total_amount),
      };
      return out;
    }, []);
}

function historyCancellations(q: URLSearchParams) {
  const staff = q.get('staff_id');
  const station = q.get('station_id') ? Number(q.get('station_id')) : null;
  return cancellations
    .filter((c) => tripMatch(tripOf(c.trip_id), q))
    .filter((c) => textMatch(q, [c.ticket_no, c.customer_name, c.phone]))
    .filter((c) => !q.get('kind') || c.prev_status === q.get('kind'))
    .filter((c) => {
      const by = staffOf(c.cancelled_by_name);
      return (!staff || by?.id === staff) && (station == null || by?.station_id === station);
    })
    .sort((a, b) => String(b.cancelled_at).localeCompare(String(a.cancelled_at)))
    .map((c): Row => {
      const src = tickets.find((t) => t.ticket_id === c.ticket_id);
      return {
        ...c,
        ...tripPart(tripOf(c.trip_id)),
        guest_type: src?.info.guest_type ?? 'Khách trạm',
        pickup_address: src?.info.pickup_address ?? null,
        dropoff_address: src?.info.dropoff_address ?? null,
      };
    });
}

function historyFilters(): Row {
  const dirs = new Map<number, string>();
  const routes = new Map<number, Row>();
  for (const t of trips) {
    dirs.set(t.direction_id, t.direction_label);
    routes.set(t.route_id, { id: t.route_id, label: t.route_label, direction_id: t.direction_id });
  }
  return {
    directions: [...dirs].map(([id, label]) => ({ id, label })),
    routes: [...routes.values()],
    staff: STAFF.map(({ id, code, name }) => ({ id, code, name })),
    stations: [...new Set(STAFF.map((s) => s.station_id))].map((id) => ({ id, name: STATIONS[id] })),
  };
}

/* ---------- handler ---------- */

/** Trả undefined nếu đường dẫn không thuộc module này (để request đi tiếp tới backend thật). */
/* ---------- lộ trình + lịch sử vé (B33) ---------- */

/** Mã trạm của lộ trình phơi theo thứ tự đi (route_station_ids). */
function routeIds(t: MockTrip): number[] {
  return routeStopsRow(t).map((x) => Number(x.station_id));
}
/** route_stops: trạm đi → các trạm nhận thêm (theo thứ tự seq — ở mock là thứ tự from / to của phơi) → trạm đến. */
function routeStopsRow(t: MockTrip): Row[] {
  const [start, end] = TRIP_ENDS[t.id];
  const mid = [...t.from, ...t.to].filter((id, i, a) => id !== start && id !== end && a.indexOf(id) === i);
  return [
    { station_id: start, name: STATIONS[start], kind: 'start' },
    ...mid.map((id) => ({ station_id: id, name: STATIONS[id], kind: 'pickup' })),
    { station_id: end, name: STATIONS[end], kind: 'end' },
  ];
}

const stationNameOf = (staffName: string) => STATIONS[staffOf(staffName)?.station_id ?? 1] ?? '';
const CHANGE_KEYS = [
  'customer_name',
  'phone',
  'phone_extra',
  'guest_type',
  'first_stop',
  'last_stop',
  'pickup_address',
  'dropoff_address',
  'has_luggage',
  'luggage_note',
  'note',
  'agent_id',
];

/** fn_snapshot_ticket giả: chụp vé SAU thao tác; changed_fields so với bản trước của chính vé đó. */
function snap(
  t: MockTicket,
  event: string,
  o: { reason?: string | null; payment?: { amount: number; method: string | null } | null; at?: string; by?: string; seats?: string[] } = {},
) {
  const trip = tripOf(t.trip_id);
  const prev = [...history].reverse().find((h) => h.ticket_id === t.ticket_id);
  const seatCodes = o.seats ?? codesOf(t);
  const row: Row = {
    history_id: ++historySeq,
    ticket_id: t.ticket_id,
    ticket_no: t.ticket_no,
    version_no: prev ? Number(prev.version_no) + 1 : 1,
    event_type: event,
    status: t.status,
    reason: o.reason ?? null,
    seat_codes: seatCodes,
    total_amount: t.unit_price * seatCodes.length,
    paid_amount: paidOf(t),
    unit_price: t.unit_price,
    payment_amount: o.payment && o.payment.amount > 0 ? o.payment.amount : null,
    payment_method: o.payment?.method ?? null,
    ...Object.fromEntries(CHANGE_KEYS.map((k) => [k, t.info[k] ?? null])),
    trip_name: trip.name,
    depart_date: trip.depart_date,
    depart_time: `${trip.depart_time}:00`,
    acted_by_name: o.by ?? ME,
    acted_station_name: stationNameOf(o.by ?? ME),
    acted_at: o.at ?? now(),
  };
  if (prev) {
    const changed = [...CHANGE_KEYS, 'unit_price', 'status', 'seat_codes', 'paid_amount'].filter((k) => JSON.stringify(prev[k]) !== JSON.stringify(row[k]));
    row.changed_fields = changed.join(',') || null;
  } else row.changed_fields = null;
  history.push(row);
}

/** Vé :id và các vé trước nó: transferred_from_ticket_id, restored_from_cancellation_id → seat_cancellation.ticket_id. */
function chainOf(id: number): number[] {
  const ids: number[] = [];
  let cur = tickets.find((x) => x.ticket_id === id);
  while (cur && !ids.includes(cur.ticket_id)) {
    ids.unshift(cur.ticket_id);
    const c = cur.restored_from_cancellation_id;
    const prevId = cur.transferred_from_ticket_id ?? (c == null ? null : (cancellations.find((x) => x.cancellation_id === c)?.ticket_id as number | undefined));
    cur = prevId == null ? undefined : tickets.find((x) => x.ticket_id === prevId);
  }
  return ids;
}

// Bản chụp cho vé seed: Đặt (+ Bán nếu đã bán); vé A9 phơi 1: Đặt → Hủy ghế (đặt lại từ Ghế hủy sẽ nối tiếp chuỗi qua restored_from_cancellation_id).
{
  for (const t of [...tickets]) {
    const pay = t.payments.find((x) => x.kind === 'payment');
    const dep = t.payments.find((x) => x.kind === 'deposit');
    if (t.status === 'cancelled') {
      const c = cancellations.find((x) => x.ticket_id === t.ticket_id);
      const codes = c ? [String(c.seat_code)] : [];
      t.status = 'hold';
      snap(t, 'book', { at: t.created_at, by: t.booked_by_name, seats: codes });
      t.status = 'cancelled';
      snap(t, 'cancel_seat', { at: String(c?.cancelled_at ?? now()), by: String(c?.cancelled_by_name ?? ME), reason: String(c?.reason ?? ''), seats: [] });
      continue;
    }
    const status = t.status;
    t.status = 'hold';
    const payments = t.payments;
    t.payments = payments.filter((x) => x.kind === 'deposit');
    snap(t, 'book', { at: t.created_at, by: t.booked_by_name, payment: dep ?? null });
    t.payments = payments;
    t.status = status;
    if (status === 'sold')
      snap(t, 'sell', { at: minutesAgo(Math.max(1, (Date.now() - Date.parse(t.created_at)) / 60_000 - 3)), by: t.sold_by_name, payment: pay ?? null });
  }
}

export function handleTicketMock(path: string, method_: string, body: unknown): unknown {
  if (!path.startsWith('/booking/')) return undefined;
  const b = (body ?? {}) as Row;
  const [p, query = ''] = path.split('?');
  const q = new URLSearchParams(query);
  const GET = method_ === 'GET';
  const POST = method_ === 'POST';

  if (p === '/booking/trips' && GET) {
    const date = q.get('date') ?? iso(0);
    // Bộ lọc nâng cao: phơi phải có ít nhất 1 vé hold / sold qua đúng điểm rước / điểm trả (vé đã hủy không tính).
    const through = (tripId: number, key: 'pickup_stop_id' | 'dropoff_stop_id') => {
      const id = q.get(key);
      return id == null || live(tripId).some((t) => String(t.info[key]) === id);
    };
    return trips.filter((t) => t.depart_date === date && through(t.id, 'pickup_stop_id') && through(t.id, 'dropoff_stop_id')).map(tripRow);
  }
  if (p === '/booking/agents' && GET) return deepClone(agents);
  if (p === '/booking/stop-stations' && GET) return deepClone(STOPS);
  if (p === '/booking/stations' && GET) return Object.entries(STATIONS).map(([id, name]) => ({ id: Number(id), name }));
  if (p === '/booking/settings' && GET) return { ...settings };
  if (p === '/booking/search' && GET) {
    const kw = (q.get('q') ?? '').trim().toLowerCase();
    if (kw.length < 2) return [];
    return tickets
      .filter((t) => t.status === 'hold' || t.status === 'sold')
      .filter((t) => [t.ticket_no, t.info.customer_name, t.info.phone, ...(t.info.phone_extra as string[])].join(' ').toLowerCase().includes(kw))
      .slice(0, 20)
      .map((t) => {
        const trip = tripOf(t.trip_id);
        return {
          ticket_id: t.ticket_id,
          ticket_no: t.ticket_no,
          group_ticket_id: t.group_ticket_id,
          trip_id: trip.id,
          trip_name: trip.name,
          depart_date: trip.depart_date,
          depart_time: trip.depart_time,
          customer_name: t.info.customer_name,
          phone: t.info.phone,
          seat_codes: codesOf(t),
          status: t.status,
        };
      });
  }

  if (p === '/booking/history' && GET) return pageOf(historyRows(q), q);
  if (p === '/booking/history/cancellations' && GET) return pageOf(historyCancellations(q), q);
  if (p === '/booking/history/filters' && GET) return historyFilters();
  if (p === '/booking/customer-suggest' && GET) return [];

  // Lơ xe quét QR vé (C18): chữ QR giả có dạng HN1|{"t": số vé, "s": ghế}|chữ ký — mock chỉ tra theo số vé + ghế, KHÔNG kiểm chữ ký / quyền (backend kiểm).
  if ((p === '/booking/boarding/scan' || p === '/booking/boarding/undo') && POST) {
    const m = /^HN1\|(\{.*\})\|[0-9a-f]+$/i.exec(String(b.qr_text ?? '').trim());
    let parsed: { t?: string; s?: string } = {};
    try {
      parsed = m ? JSON.parse(m[1]) : {};
    } catch {
      parsed = {};
    }
    const t = tickets.find((k) => k.ticket_no === parsed.t && k.status === 'sold');
    if (!t || !parsed.s) throw err(404, 'NOT_FOUND', 'Mã QR không đúng hoặc vé không còn hiệu lực.');
    const trip = tripOf(t.trip_id);
    if (trip.status === 'cancelled') throw err(409, 'TRIP_LOCKED', 'Phơi đã hủy.');
    const key = `${t.ticket_id}:${parsed.s}`;
    const seatBoarded = seatsOf(trip.id).some((x) => x.seat_code === parsed.s && x.boarded_at);
    const boarded = manualBoarding.get(key) ?? scannedBoarding.get(key);
    const show = (at: string | null) => ({
      ticket_no: t.ticket_no,
      seat_code: parsed.s,
      customer_name: t.info.customer_name,
      trip_name: trip.name,
      depart_date: trip.depart_date,
      depart_time: trip.depart_time,
      boarded_at: at,
    });
    if (p.endsWith('/scan')) {
      if (boarded || seatBoarded) throw err(409, 'ALREADY_BOARDED', `Vé ${t.ticket_no} (ghế ${parsed.s}) đã lên xe rồi.`);
      const at = now();
      scannedBoarding.set(key, { at, by: ME });
      return show(at);
    }
    if (!scannedBoarding.delete(key)) throw err(409, 'NOT_BOARDED', `Vé ${t.ticket_no} (ghế ${parsed.s}) chưa được quét lên xe.`);
    return show(null);
  }

  const sm = /^\/booking\/trips\/(\d+)\/(seat-map|cancel-seats|transfer|sub-seats|pax-order|reprints|holds|boarding)$/.exec(p);
  if (sm) {
    const trip = tripOf(sm[1]);
    if (sm[2] === 'seat-map' && GET) {
      return {
        trip: tripRow(trip),
        cols_per_row: 3,
        // Dạng NỐI TUYẾN: mỗi ghế kèm tickets[] theo chặng (ticket_id = vé đầu, giữ cho tương thích).
        seats: seatsOf(trip.id).map((s) => {
          const { more: _more, ...rest } = deepClone(s);
          void _more;
          // QR giả (chữ ký 0…0 — app quét thật sẽ từ chối) để in vé ở dev mock có mã QR như backend: HN1|<json gọn>|<chữ ký>.
          const rows = seatTicketRows(s).map((x) => {
            const t = tickets.find((k) => k.ticket_id === x.ticket_id);
            const qr = t ? `HN1|${JSON.stringify({ t: t.ticket_no, s: s.seat_code, n: t.info.customer_name || undefined })}|${'0'.repeat(16)}` : null;
            const man = manualBoarding.get(`${x.ticket_id}:${s.seat_code}`) ?? scannedBoarding.get(`${x.ticket_id}:${s.seat_code}`);
            return { ...x, qr_text: qr, boarded_at: man?.at ?? null, boarded_by_name: man?.by ?? null };
          });
          const firstKey = `${rows[0]?.ticket_id}:${s.seat_code}`;
          const first = manualBoarding.get(firstKey) ?? scannedBoarding.get(firstKey);
          return {
            ...rest,
            ticket_id: rows[0]?.ticket_id ?? null,
            qr_text: rows[0]?.qr_text ?? null,
            boarded_at: first?.at ?? rest.boarded_at ?? null,
            boarded_by_name: first?.by ?? null,
            boarded_manual: manualBoarding.has(firstKey),
            tickets: rows,
          };
        }),
        tickets: live(trip.id).map(ticketRow),
        cancellations: deepClone(cancellations.filter((c) => c.trip_id === trip.id)).map((c) => {
          const src = tickets.find((t) => t.ticket_id === c.ticket_id);
          return {
            ...c,
            guest_type: src?.info.guest_type ?? 'Khách trạm',
            pickup_address: src?.info.pickup_address ?? null,
            dropoff_address: src?.info.dropoff_address ?? null,
          };
        }),
        reprints: deepClone(reprints.filter((x) => x.trip_id === trip.id).reverse()),
        holds: [...(holds.get(trip.id) ?? [])].map((seat_code) => ({ seat_code, mine: true, by_name: 'Nhân viên demo', expires_at: null })),
        from_stations: routeIds(trip)
          .slice(0, -1)
          .map((id) => ({ id, name: STATIONS[id] })),
        to_stations: routeIds(trip)
          .slice(1)
          .map((id) => ({ id, name: STATIONS[id] })),
        fares: faresOf(trip),
        route_stops: routeStopsRow(trip),
      };
    }
    // Giữ / nhả ghế đang chọn: dữ liệu giả chỉ có một người dùng nên mọi ghế giữ đều là "của mình".
    if (sm[2] === 'holds' && POST) {
      const set = holds.get(trip.id) ?? new Set<string>();
      ((b.seat_codes as string[] | undefined) ?? []).forEach((c) => set.add(c));
      holds.set(trip.id, set);
      return { seat_codes: [...set], expires_at: null };
    }
    if (sm[2] === 'holds' && method_ === 'DELETE') {
      const set = holds.get(trip.id);
      const codes = b.seat_codes as string[] | undefined;
      const before = set?.size ?? 0;
      if (set) (codes ?? [...set]).forEach((c) => set.delete(c));
      return { released: before - (set?.size ?? 0) };
    }
    if (sm[2] === 'boarding' && POST) {
      if (trip.status === 'cancelled') throw err(409, 'TRIP_LOCKED', 'Phơi đã hủy.');
      const items = (b.items as Array<{ ticket_id: number; seat_code: string }> | undefined) ?? [];
      if (!items.length) throw bad('Chưa chọn ghế nào để xác nhận lên xe.');
      for (const it of items) {
        const t = live(trip.id).find((k) => k.ticket_id === it.ticket_id);
        if (!t || t.status !== 'sold') throw bad('Chỉ xác nhận lên xe cho vé đã bán.');
        const key = `${it.ticket_id}:${it.seat_code}`;
        if (!manualBoarding.has(key)) manualBoarding.set(key, { at: now(), by: 'Nhân viên demo' });
      }
      return { confirmed: items.length };
    }
    if (sm[2] === 'reprints' && POST) {
      const reason = String(b.reason ?? '').trim();
      if (!reason) throw bad('Vui lòng nhập lý do in lại vé.');
      const codes = (b.seat_codes as string[] | undefined) ?? [];
      const sold = live(trip.id).filter((t) => t.status === 'sold');
      const batchId = ++reprintBatchSeq; // một lần bấm In lại = một batch_id (C22)
      for (const t of sold) {
        const mine = codesOf(t).filter((c) => codes.includes(c));
        if (!mine.length) continue;
        reprints.push({
          trip_id: trip.id,
          reprint_id: ++reprintSeq,
          ticket_id: t.ticket_id,
          ticket_no: t.ticket_no,
          seat_codes: mine,
          reason,
          printed_at: now(),
          printed_by_name: 'Nhân viên demo',
          printed_by_code: 'NV00001',
          batch_id: batchId,
          customer_name: t.info.customer_name,
          phone: t.info.phone,
          first_stop: t.info.first_stop,
          last_stop: t.info.last_stop,
        });
        snap(t, 'reprint', { reason, seats: mine }); // backend ghi thêm ticket_history event_type = reprint (BACKEND_TODO C28)
      }
      return null;
    }
    if (sm[2] === 'pax-order' && method_ === 'PUT') {
      const ids = (b.ticket_ids as number[] | undefined) ?? [];
      for (const t of live(trip.id)) {
        const i = ids.indexOf(t.ticket_id);
        t.pax_order = i < 0 ? null : i + 1;
      }
      return null;
    }
    if (sm[2] === 'sub-seats' && POST) {
      guardTrip(trip);
      const list = seatsOf(trip.id);
      const n = list.filter((s) => s.floor_type === 'sub').length + 1;
      const code = `S${n}`;
      list.push({ seat_code: code, label: '', floor_type: 'sub', is_hidden: false, sort_order: 1000 + n, price: 280000, ticket_id: null });
      return { seat_code: code };
    }
    if (sm[2] === 'cancel-seats' && POST) {
      guardTrip(trip);
      const reason = String(b.reason ?? '').trim();
      if (!reason) throw bad('Vui lòng nhập lý do hủy.');
      const codes = (b.seat_codes as string[] | undefined) ?? [];
      const all = live(trip.id);
      const plan = planCancel(all.map(asModel), seatsOf(trip.id).map(asSeatModel), codes, (b.ticket_id as number | undefined) ?? null);
      if (!plan.tickets.length) throw bad('Chưa chọn ghế có vé để hủy.');
      const refund = b.refund as { amount: number; method: string } | null;
      if (refund && refund.amount > plan.refundMax) throw bad(`Số tiền hoàn tối đa ${plan.refundMax.toLocaleString('vi-VN')}đ.`);
      for (const mv of plan.moves) moveMoney(ticketOf(mv.fromTicketId), ticketOf(mv.toTicketId), mv.amount);
      let refundLeft = refund?.amount ?? 0;
      for (const tp of plan.tickets) {
        const t = ticketOf(tp.ticket.id);
        for (const code of tp.cancelSeats) {
          const s = seatsOf(trip.id).find((x) => x.seat_code === code);
          if (s) takeOff(s, t.ticket_id);
          cancellations.push({
            cancellation_id: ++cancelSeq,
            trip_id: trip.id,
            ticket_id: t.ticket_id,
            ticket_no: t.ticket_no,
            seat_code: code,
            prev_status: t.status,
            unit_price: t.unit_price,
            reason,
            cancelled_at: now(),
            cancelled_by_name: ME,
            cancelled_by_code: 'NV00001',
            customer_name: t.info.customer_name,
            phone: t.info.phone,
            first_stop: t.info.first_stop,
            last_stop: t.info.last_stop,
            guest_type: t.info.guest_type ?? 'Khách trạm',
            pickup_address: t.info.pickup_address ?? '',
            dropoff_address: t.info.dropoff_address ?? '',
            note: t.info.note,
            refund_amount: 0,
          });
        }
        const canRefund = Math.min(refundLeft, Math.max(0, paidOf(t) - t.unit_price * tp.remainSeats));
        if (canRefund > 0) {
          t.payments.push({ kind: 'refund', amount: canRefund, method: refund?.method ?? 'Tiền mặt' });
          const last = cancellations[cancellations.length - 1];
          last.refund_amount = canRefund;
          refundLeft -= canRefund;
        }
        if (tp.whole) t.status = 'cancelled';
        t.updated_at = now();
        snap(t, 'cancel_seat', { reason, payment: canRefund > 0 ? { amount: canRefund, method: refund?.method ?? 'Tiền mặt' } : null });
      }
      return null;
    }
    if (sm[2] === 'transfer' && POST) {
      guardTrip(trip);
      const toTrip = tripOf(b.to_trip_id);
      guardTrip(toTrip);
      const from = (b.seat_codes as string[] | undefined) ?? [];
      const pin = (b.ticket_id as number | undefined) ?? null;
      const srcSeats = from.map((c) => {
        const s = seatsOf(trip.id).find((x) => x.seat_code === c && x.ticket_id != null);
        if (!s) throw bad(`Ghế ${c} không có vé.`);
        return s;
      });
      // Nối tuyến: ghế đích đã có vé vẫn nhận được nếu chặng của vé chuyển (theo lộ trình phơi ĐÍCH) không chồng vé nào trên ghế đích.
      const segsOfMoved = srcSeats.map((s) => {
        const id = pin != null && idsOn(s).includes(pin) ? pin : (s.ticket_id as number);
        const t = tickets.find((x) => x.ticket_id === id);
        return t ? segFor(toTrip, t.info.from_station_id, t.info.to_station_id) : null;
      });
      const targets = takeEmpty(toTrip.id, b.to_seat_codes, segsOfMoved);
      if (!from.length || from.length !== targets.length) throw bad('Số ghế đích phải bằng số ghế nguồn.');
      const bySrc = new Map<number, MockSeat[]>();
      srcSeats.forEach((s) => {
        const id = pin != null && idsOn(s).includes(pin) ? pin : (s.ticket_id as number);
        bySrc.set(id, [...(bySrc.get(id) ?? []), s]);
      });
      // C8: cùng phơi vé mới giữ nhóm; khác phơi chỉ chuyển CẢ NHÓM (scope 'group') mới lập nhóm mới, còn lại đứng riêng.
      const sameTrip = trip.id === toTrip.id;
      let newHead: number | null = null;
      let k = 0;
      for (const [id, group] of bySrc) {
        const src = ticketOf(id);
        const total = codesOf(src).length;
        const nt = newTicket({
          trip_id: toTrip.id,
          status: src.status as 'hold' | 'sold',
          info: { ...src.info },
          unit_price: src.unit_price,
          is_double_seat: src.is_double_seat,
          zero_price_reason: src.zero_price_reason,
          booked_by_name: src.status === 'sold' ? src.booked_by_name : ME,
          sold_by_name: src.status === 'sold' ? src.sold_by_name : ME,
          transferred_from_ticket_id: src.ticket_id,
          group_ticket_id: sameTrip ? src.group_ticket_id : null,
        });
        if (!sameTrip && b.scope === 'group' && src.group_ticket_id != null) {
          newHead ??= nt.ticket_id;
          nt.group_ticket_id = newHead;
        }
        // Vé hold chuyển phần cọc theo tỷ lệ ghế; vé sold chuyển đã thu ròng theo tỷ lệ ghế (B6 [SỬA]).
        const base = src.status === 'hold' ? Math.min(sumKinds(src, ['deposit']), paidOf(src)) : paidOf(src);
        moveMoney(src, nt, group.length === total ? paidOf(src) : Math.floor((base * group.length) / total));
        for (const s of group) {
          takeOff(s, id);
          placeOn(targets[k++], nt.ticket_id);
        }
        if (group.length === total) src.status = 'transferred';
        src.updated_at = now();
        snap(src, 'transfer');
        snap(nt, 'transfer');
      }
      return null;
    }
  }

  if (p === '/booking/tickets' && POST) {
    const trip = tripOf(b.trip_id);
    guardTrip(trip);
    const s = takeEmpty(trip.id, b.seat_codes, segFor(trip, b.from_station_id, b.to_station_id));
    if (s.every((x) => x.floor_type === 'sub')) throw bad('Ghế phụ chỉ bán thẳng, không giữ chỗ.');
    const price = checkPrice(b);
    const i = cleanInfo(b, true);
    const dep = b.deposit as { amount: number; method: string } | null;
    if (dep && dep.amount > price * s.length) throw bad('Tiền cọc vượt tiền vé.');
    // Nhiều ghế → MỖI GHẾ MỘT VÉ cùng group_ticket_id; cọc là TỔNG, chia đều theo ghế, phần dư dồn cho vé đầu.
    const share = dep && dep.amount > 0 ? Math.floor(dep.amount / s.length) : 0;
    const made = s.map((seat, k) => {
      const t = newTicket({
        trip_id: trip.id,
        status: 'hold',
        info: { ...i },
        unit_price: price,
        is_double_seat: !!b.is_double_seat,
        zero_price_reason: (b.zero_price_reason as string) ?? null,
      });
      const part = dep && dep.amount > 0 ? share + (k === 0 ? dep.amount - share * s.length : 0) : 0;
      if (part > 0) t.payments.push({ kind: 'deposit', amount: part, method: method(dep?.method) });
      placeOn(seat, t.ticket_id);
      return { t, part };
    });
    if (made.length > 1) for (const { t } of made) t.group_ticket_id = made[0].t.ticket_id;
    for (const { t, part } of made) snap(t, b.rebook ? 'rebook' : 'book', { payment: part > 0 && dep ? { amount: part, method: dep.method } : null });
    return pickBatch(made.map((x) => x.t));
  }
  if (p === '/booking/tickets/sell' && POST) {
    const trip = tripOf(b.trip_id);
    guardTrip(trip);
    const s = takeEmpty(trip.id, b.seat_codes, segFor(trip, b.from_station_id, b.to_station_id));
    const price = checkPrice(b);
    const i = cleanInfo(b, true);
    const m = method(b.payment_method);
    const made = s.map((seat) => {
      const t = newTicket({
        trip_id: trip.id,
        status: 'sold',
        info: { ...i },
        unit_price: price,
        is_double_seat: !!b.is_double_seat,
        zero_price_reason: (b.zero_price_reason as string) ?? null,
      });
      if (price > 0) t.payments.push({ kind: 'payment', amount: price, method: m });
      placeOn(seat, t.ticket_id);
      return t;
    });
    if (made.length > 1) for (const t of made) t.group_ticket_id = made[0].ticket_id;
    for (const t of made) snap(t, b.rebook ? 'rebook' : 'sell', { payment: { amount: price, method: m } });
    return pickBatch(made);
  }

  const tl = /^\/booking\/tickets\/(\d+)\/timeline$/.exec(p);
  if (tl && GET) {
    if (!tickets.some((x) => x.ticket_id === Number(tl[1]))) throw err(404, 'NOT_FOUND', 'Không tìm thấy vé.');
    const ids = chainOf(Number(tl[1]));
    return deepClone(
      history
        .filter((h) => ids.includes(Number(h.ticket_id)))
        .sort((a, b) => String(a.acted_at).localeCompare(String(b.acted_at)) || Number(a.history_id) - Number(b.history_id)),
    );
  }

  const tm = /^\/booking\/tickets\/(\d+)(?:\/(sell|group-add))?$/.exec(p);
  if (tm) {
    const t = ticketOf(tm[1]);
    const trip = tripOf(t.trip_id);
    guardTrip(trip);
    if (!tm[2] && method_ === 'PATCH') {
      if (t.status !== 'hold') throw err(409, 'TICKET_SOLD', 'Vé đã bán chỉ xem, không sửa được.');
      const price = checkPrice(b);
      const n = codesOf(t).length;
      const paid = paidOf(t);
      if (price * n < paid) throw bad('Tiền vé mới nhỏ hơn số đã thu — giảm cọc trước.');
      const target = Number(b.deposit_amount ?? 0);
      if (target > price * n) throw bad('Tiền cọc vượt tiền vé.');
      const dep = sumKinds(t, ['deposit']);
      const depMethod = String(b.deposit_method ?? 'Tiền mặt');
      if (target > dep) t.payments.push({ kind: 'deposit', amount: target - dep, method: method(b.deposit_method) });
      if (target < dep) t.payments.push({ kind: 'refund', amount: Math.min(dep - target, paid), method: depMethod });
      t.info = cleanInfo(b, false, t.info);
      t.unit_price = price;
      t.is_double_seat = !!b.is_double_seat;
      t.zero_price_reason = (b.zero_price_reason as string) ?? null;
      t.updated_at = now();
      snap(t, target < dep ? 'refund' : 'edit', {
        payment: target !== dep ? { amount: Math.abs(target - dep), method: depMethod } : null,
        reason: target < dep ? 'Điều chỉnh cọc khi sửa vé' : null,
      });
      // info_scope 'one' (sửa riêng một ghế của nhóm): KHÔNG áp thông tin cho các vé cùng nhóm; mặc định / 'group' áp cho mọi vé đang đặt cùng nhóm (B30).
      if (b.info_scope !== 'one') {
        propagate(t);
        for (const x of live(t.trip_id))
          if (x !== t && x.status === 'hold' && t.group_ticket_id != null && x.group_ticket_id === t.group_ticket_id) snap(x, 'edit');
      }
      return null;
    }
    if (tm[2] === 'sell' && POST) {
      if (t.status !== 'hold') throw err(409, 'TICKET_SOLD', 'Vé đã bán.');
      const m = method(b.payment_method);
      if (b.edit) {
        const e = b.edit as Row;
        t.info = cleanInfo(e, false, t.info);
        t.unit_price = checkPrice(e);
        t.is_double_seat = !!e.is_double_seat;
        t.zero_price_reason = (e.zero_price_reason as string) ?? null;
        propagate(t);
      }
      const all = codesOf(t);
      const sell = ((b.seat_codes as string[] | undefined) ?? all).filter((c) => all.includes(c));
      if (!sell.length) throw bad('Chưa chọn ghế để bán.');
      let target = t;
      if (sell.length < all.length) {
        // B21: tách vé mới cho phần ghế được bán, cọc chia theo tỷ lệ ghế.
        target = newTicket({
          trip_id: t.trip_id,
          status: 'hold',
          info: { ...t.info },
          unit_price: t.unit_price,
          is_double_seat: t.is_double_seat,
          zero_price_reason: t.zero_price_reason,
          group_ticket_id: t.group_ticket_id ?? t.ticket_id,
          booked_by_name: t.booked_by_name,
        });
        if (t.group_ticket_id == null) t.group_ticket_id = t.ticket_id;
        moveMoney(t, target, Math.floor((Math.min(sumKinds(t, ['deposit']), paidOf(t)) * sell.length) / all.length));
        for (const s of seatsOf(t.trip_id)) if (sell.includes(s.seat_code)) s.ticket_id = target.ticket_id;
      }
      const rest = target.unit_price * sell.length - paidOf(target);
      if (rest > 0) target.payments.push({ kind: 'payment', amount: rest, method: m });
      target.status = 'sold';
      target.sold_by_name = ME;
      target.updated_at = now();
      if (target !== t) snap(t, 'split_sell');
      snap(target, target !== t ? 'split_sell' : 'sell', { payment: rest > 0 ? { amount: rest, method: m } : null });
      return pickOne(target);
    }
    if (tm[2] === 'group-add' && POST) {
      const s = takeEmpty(t.trip_id, b.seat_codes);
      if (t.group_ticket_id == null) t.group_ticket_id = t.ticket_id;
      const nt = newTicket({
        trip_id: t.trip_id,
        status: 'hold',
        info: { ...t.info },
        unit_price: t.unit_price,
        is_double_seat: t.is_double_seat,
        zero_price_reason: t.zero_price_reason,
        group_ticket_id: t.group_ticket_id,
      });
      s.forEach((x) => (x.ticket_id = nt.ticket_id));
      snap(nt, 'add_group');
      return pickOne(nt);
    }
  }

  const rm = /^\/booking\/cancellations\/(\d+)\/restore$/.exec(p);
  if (rm && POST) {
    const c = cancellations.find((x) => x.cancellation_id === Number(rm[1]));
    if (!c) throw err(404, 'NOT_FOUND', 'Không tìm thấy ghế hủy.');
    if (c.restored_ticket_no) throw err(409, 'ALREADY_RESTORED', `Ghế hủy này đã đặt lại thành vé ${String(c.restored_ticket_no)}.`);
    const toTrip = tripOf(b.to_trip_id);
    guardTrip(toTrip);
    const [s] = takeEmpty(toTrip.id, [b.to_seat_code]);
    const src = tickets.find((x) => x.ticket_id === c.ticket_id) as MockTicket;
    let group: number | null = null;
    if (toTrip.id === src.trip_id) {
      if (src.status === 'hold' || src.status === 'sold') group = src.group_ticket_id ?? (src.group_ticket_id = src.ticket_id);
      else if (src.group_ticket_id != null && live(src.trip_id).some((x) => x.group_ticket_id === src.group_ticket_id)) group = src.group_ticket_id;
    }
    const nt = newTicket({
      trip_id: toTrip.id,
      status: 'hold',
      info: { ...src.info },
      unit_price: Number(c.unit_price),
      group_ticket_id: group,
      restored_from_cancellation_id: Number(c.cancellation_id),
    });
    s.ticket_id = nt.ticket_id;
    c.restored_ticket_no = nt.ticket_no;
    snap(nt, 'restore');
    return pickOne(nt);
  }

  throw err(404, 'NOT_FOUND', `Không có API giả cho ${method_} ${p}.`);
}
