import { mockApiError } from '@/shared/api';
import { deepClone } from '@/shared/lib';

/**
 * Dữ liệu giả CHO MODULE TRUNG CHUYỂN khi chạy dev không có backend (VITE_DEV_MOCK_DATA=true). Tầng `app` nạp và đăng ký qua
 * `setRequestInterceptor` (đặt TRƯỚC kho vé để thấy việc chuyển vé). Lưu trong bộ nhớ trang (F5 là về ban đầu); JSON bám hợp đồng ở
 * entities/transship/api/transshipApi.ts. Id phơi / vé / trạm theo dữ liệu giả của entity ticket / network (không import chéo entity).
 * Mô phỏng các luật chính của ERD_Trungchuyen để chạy thử giao diện: trạm đi / đến + địa chỉ đón bắt buộc (TC-8, TC-12), số khách = số
 * ghế (TC-15), khóa expect_ticket_id (TC-14), KHÔNG có hủy khách chờ (TC-10), trạng thái chặng tự cập nhật theo tài xế + vé (TC-11, TC-21),
 * SĐT chính khóa / chỉ thêm SĐT phụ (TC-21), thông báo Phòng vé cho điều hành (TC-20).
 * Vé tạo ở đây KHÔNG sang kho vé giả (ghế vẫn hiện trống ở màn Đặt vé). Backend là nơi quyết định.
 */

type Row = Record<string, unknown>;
type Leg = 'pickup' | 'dropoff';
type Status = 'waiting' | 'enroute' | 'done';
interface MockLeg {
  status: Status;
  driver_id: number | null;
  vehicle_id: number | null;
  started_at: string | null;
  completed_at: string | null;
  ticket_printed_at: string | null;
  driver_note: string;
  office_note: string;
  driver_note_edit: { at: string; by: string } | null;
  office_note_edit: { at: string; by: string } | null;
}
interface MockRec {
  ticket_id: number | null;
  ticket_no: string;
  ticket_status: 'hold' | 'sold' | 'cancelled' | null;
  pickup_request_id: number | null;
  customer_name: string;
  phone: string;
  phone_extra: string[];
  guest_count: number;
  seat_codes: string[];
  trip_id: number | null;
  trip_name: string;
  depart_date: string;
  depart_time: string;
  from_station_id: number | null;
  to_station_id: number | null;
  pickup_address: string;
  dropoff_address: string;
  /** Điểm dừng khớp ô Trung chuyển đi / đến (C29), null = gõ tay. */
  pickup_stop_id?: number | null;
  dropoff_stop_id?: number | null;
  note: string;
  unit_price: number;
  is_double_seat: boolean;
  created_at: string;
  sold_at: string | null;
  /** Ngày rước của khách chờ (pickup_date) — khi đã có vé thì ngày chặng suy từ phơi / completed_at. */
  pickup_date: string;
  pickup: MockLeg;
  dropoff: MockLeg;
}

const err = mockApiError;
const bad = (m: string) => err(422, 'VALIDATION_ERROR', m);
const now = () => new Date().toISOString();
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
const iso = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);
const dayOf = (isoTime: string) => new Date(isoTime).toLocaleDateString('sv-SE'); // YYYY-MM-DD theo giờ máy

/* ---------- seed ---------- */

const STATIONS: Record<number, string> = {
  1: '508 Kinh Dương Vương',
  2: 'Bến xe Miền Đông',
  3: 'Bến xe Bình Dương',
  4: 'Bến xe Cần Thơ',
  5: 'Bến xe Long Xuyên',
  6: 'Bến xe Tân Châu',
};
const DRIVERS = [
  { id: 101, code: 'NV00101', name: 'Trần Văn Hải', phone: '0903555111', license: 'Bằng D' },
  { id: 102, code: 'NV00102', name: 'Lê Quang Vinh', phone: '0903555222', license: 'Bằng B2' },
  { id: 103, code: 'NV00103', name: 'Phạm Đức Thịnh', phone: '0903555333', license: 'Bằng D' },
];
const VEHICLES = [
  { id: 201, plate: '51B-666.66', vehicle_type_id: 11, vehicle_type_name: 'Xe 7 chỗ', default_driver_id: 101 },
  { id: 202, plate: '51B-777.77', vehicle_type_id: 12, vehicle_type_name: 'Xe 16 chỗ', default_driver_id: 102 },
  { id: 203, plate: '50H-888.88', vehicle_type_id: 13, vehicle_type_name: 'Xe Limousine 9 chỗ', default_driver_id: 102 },
];
const TRIPS: Record<number, { name: string; date: string; time: string }> = {
  1: { name: 'Bến xe Miền Đông - Bến xe Long Xuyên', date: iso(0), time: '07:30' },
  7: { name: 'Bến xe Miền Đông - Bến xe Tân Châu', date: iso(-3), time: '19:30' },
};

const leg = (o: Partial<MockLeg> = {}): MockLeg => ({
  status: 'waiting',
  driver_id: null,
  vehicle_id: null,
  started_at: null,
  completed_at: null,
  ticket_printed_at: null,
  driver_note: '',
  office_note: '',
  driver_note_edit: null,
  office_note_edit: null,
  ...o,
});
const blank = (o: Partial<MockRec>): MockRec => ({
  ticket_id: null,
  ticket_no: '',
  ticket_status: null,
  pickup_request_id: null,
  customer_name: '',
  phone: '',
  phone_extra: [],
  guest_count: 1,
  seat_codes: [],
  trip_id: null,
  trip_name: '',
  depart_date: '',
  depart_time: '',
  from_station_id: null,
  to_station_id: null,
  pickup_address: '',
  dropoff_address: '',
  note: '',
  unit_price: 0,
  is_double_seat: false,
  created_at: now(),
  sold_at: null,
  pickup_date: '',
  pickup: leg(),
  dropoff: leg(),
  ...o,
});
const onTrip = (id: number) => ({ trip_id: id, trip_name: TRIPS[id].name, depart_date: TRIPS[id].date, depart_time: TRIPS[id].time });

let pickupSeq = 0;
let ticketSeq = 8800;
let batchSeq = 0;
const recs: MockRec[] = [];
const batches: Array<{ print_batch_id: number; print_date: string; printed_at: string; label_time: string }> = [];

const addPickup = (o: Partial<MockRec>) => recs.push(blank({ pickup_request_id: ++pickupSeq, pickup_date: iso(0), ...o }));

// Khách Rước liền còn chờ (chưa vé).
addPickup({
  customer_name: 'Nguyễn Hữu Phước',
  phone: '0903111222',
  guest_count: 2,
  from_station_id: 1,
  to_station_id: 5,
  pickup_address: '25 Nguyễn Trãi, Q5',
  note: 'Đi 2 người, 1 vali',
  created_at: minutesAgo(40),
});
addPickup({
  customer_name: 'Lê Thị Bích',
  phone: '0987000111',
  from_station_id: 2,
  to_station_id: 6,
  pickup_address: '312 Quang Trung, Gò Vấp',
  dropoff_address: 'Chợ Tân Châu',
  created_at: minutesAgo(95),
  pickup: leg({
    status: 'enroute',
    driver_id: 101,
    vehicle_id: 201,
    started_at: minutesAgo(20),
    office_note: 'Khách hẹn đón trước 9h',
    driver_note: 'Đã gọi khách',
  }),
});
addPickup({
  customer_name: 'Phan Minh Tuấn',
  phone: '0912666777',
  from_station_id: 3,
  to_station_id: 5,
  pickup_address: 'KCN Sóng Thần, Dĩ An',
  created_at: minutesAgo(180),
  pickup: leg({ status: 'enroute', driver_id: 102, vehicle_id: 202, started_at: minutesAgo(150), driver_note: 'Không đón được: điện thoại thuê bao' }),
});
addPickup({
  customer_name: 'Võ Thị Cẩm Tú',
  phone: '0938222333',
  guest_count: 3,
  pickup_date: iso(1),
  from_station_id: 1,
  to_station_id: 4,
  pickup_address: '77 Lý Thường Kiệt, Q10',
  created_at: minutesAgo(10),
});
// Khách Rước liền đã chỉ định xe (hiện theo vé) — vé sold + có tài xế nên chặng đón Đã đón (TC-11).
{
  const r = blank({
    ...onTrip(1),
    pickup_request_id: ++pickupSeq,
    pickup_date: iso(0),
    ticket_id: 4801,
    ticket_no: 'SGCD-4801',
    ticket_status: 'sold',
    customer_name: 'Đặng Quốc Việt',
    phone: '0977123456',
    seat_codes: ['B3'],
    from_station_id: 1,
    to_station_id: 5,
    pickup_address: '9 Điện Biên Phủ, Q3',
    unit_price: 280000,
    created_at: minutesAgo(300),
    sold_at: minutesAgo(300),
    pickup: leg({
      status: 'done',
      driver_id: 103,
      vehicle_id: 203,
      started_at: minutesAgo(200),
      completed_at: minutesAgo(120),
      ticket_printed_at: minutesAgo(200),
    }),
  });
  recs.push(r);
}
// Vé Trung chuyển thường — id khớp kho vé giả (entities/ticket mock) để "Chuyển vé" chạy được.
recs.push(
  blank({
    ...onTrip(1),
    ticket_id: 4,
    ticket_no: 'SGCD-0004',
    ticket_status: 'hold',
    customer_name: 'Phạm Quốc Bảo',
    phone: '0987654321',
    seat_codes: ['A5'],
    from_station_id: 2,
    to_station_id: 5,
    pickup_address: '12 Lê Lợi, Q1',
    dropoff_address: '45 Trần Hưng Đạo, Long Xuyên',
    unit_price: 270000,
    created_at: minutesAgo(500),
    pickup: leg({
      status: 'enroute',
      driver_id: 101,
      vehicle_id: 201,
      started_at: minutesAgo(45),
      ticket_printed_at: minutesAgo(45),
      office_note: 'Khách quen, gọi trước 15 phút',
    }),
  }),
  blank({
    ...onTrip(7),
    ticket_id: 10,
    ticket_no: 'SGCD-0010',
    ticket_status: 'sold',
    customer_name: 'Trần Thị Mai',
    phone: '0912345678',
    phone_extra: ['0909000111'],
    seat_codes: ['B2'],
    from_station_id: 1,
    to_station_id: 6,
    pickup_address: '88 Hậu Giang, Q6',
    dropoff_address: 'Chợ Tân Châu',
    unit_price: 320000,
    created_at: minutesAgo(60 * 24 * 3),
    sold_at: minutesAgo(60 * 24 * 3),
    pickup: leg({ status: 'done', driver_id: 101, vehicle_id: 201, started_at: minutesAgo(60 * 24 * 3 - 60), completed_at: minutesAgo(60 * 24 * 3 - 90) }),
    // Chặng trả: Đã trả NGAY khi chỉ định tài xế, không có enroute (TC-21).
    dropoff: leg({ status: 'done', driver_id: 102, vehicle_id: 202, completed_at: minutesAgo(30), driver_note: 'Trả tại chợ, gọi khách trước' }),
  }),
  // Vé Trung chuyển đã hủy nhưng còn tài xế chưa xong (TC-16b): hiện nhãn đỏ "Vé đã hủy".
  blank({
    ...onTrip(1),
    ticket_id: 4802,
    ticket_no: 'SGCD-4802',
    ticket_status: 'cancelled',
    customer_name: 'Hồ Thanh Sơn',
    phone: '0969000888',
    seat_codes: ['A10'],
    from_station_id: 2,
    to_station_id: 5,
    pickup_address: 'Ngã tư Bình Phước, Thủ Đức',
    created_at: minutesAgo(400),
    pickup: leg({ status: 'enroute', driver_id: 102, vehicle_id: 202, started_at: minutesAgo(70) }),
  }),
);
batches.push({
  print_batch_id: ++batchSeq,
  print_date: iso(0),
  printed_at: minutesAgo(60),
  label_time: new Date(Date.now() - 60 * 60_000).toTimeString().slice(0, 5),
});

/** Thông báo Phòng vé cho điều hành (shuttle_notice, TC-20 dạng 1) — mock không biết khóa người ghi nên chỉ gieo sẵn vài dòng. */
/** shuttle_driver_vehicle: xe đã "Gán" cho tài xế (không hết hạn). */
const driverVehicles: Array<{ driver_id: number; vehicle_id: number }> = [];
let noticeSeq = 0;
const notices: Array<{ notice_id: number; row_key: string; leg: Leg; phone: string; note_snapshot: string; created_at: string }> = [
  { notice_id: ++noticeSeq, row_key: 'T:4', leg: 'pickup', phone: '0987654321', note_snapshot: 'Khách quen, gọi trước 15 phút', created_at: minutesAgo(25) },
  { notice_id: ++noticeSeq, row_key: 'T:10', leg: 'dropoff', phone: '0912345678', note_snapshot: 'Đổi điểm trả sang cổng chợ', created_at: minutesAgo(8) },
];

/* ---------- ánh xạ JSON ---------- */

const legJson = (l: MockLeg): Row => {
  const d = DRIVERS.find((x) => x.id === l.driver_id);
  const v = VEHICLES.find((x) => x.id === l.vehicle_id);
  return {
    status: l.status,
    driver_id: l.driver_id,
    driver_name: d?.name ?? null,
    driver_phone: d?.phone ?? null,
    vehicle_id: l.vehicle_id,
    plate: v?.plate ?? null,
    vehicle_type_name: v?.vehicle_type_name ?? null,
    started_at: l.started_at,
    completed_at: l.completed_at,
    ticket_printed_at: l.ticket_printed_at,
    driver_note: l.driver_note || null,
    office_note: l.office_note || null,
    driver_note_edit: l.driver_note_edit,
    office_note_edit: l.office_note_edit,
  };
};

/** Ngày thực tế của chặng (TC-13) — chặng đón của phơi 00:00-04:59 lùi 1 ngày. */
function legDay(r: MockRec, which: Leg): string {
  const l = r[which];
  if (which === 'pickup' && l.status === 'done' && l.completed_at) return dayOf(l.completed_at);
  if (r.ticket_id == null) return which === 'pickup' ? r.pickup_date : '';
  if (which === 'dropoff' && !r.dropoff_address) return '';
  if (which === 'pickup' && r.depart_time < '05:00') return new Date(Date.parse(r.depart_date) - 86_400_000).toISOString().slice(0, 10);
  return r.depart_date;
}

const toJson = (r: MockRec): Row => ({
  key: r.ticket_id != null ? `T:${r.ticket_id}` : `P:${r.pickup_request_id}`,
  ticket_id: r.ticket_id,
  ticket_no: r.ticket_no || null,
  ticket_status: r.ticket_status,
  pickup_request_id: r.pickup_request_id,
  guest_type: 'Trung chuyển', // kho giả chỉ mô phỏng khách Trung chuyển (backend trả ticket.guest_type; dòng chờ Rước liền = 'Trung chuyển')
  customer_name: r.customer_name,
  phone: r.phone,
  phone_extra: r.phone_extra,
  guest_count: r.guest_count,
  seat_codes: r.seat_codes,
  trip_id: r.trip_id,
  trip_name: r.trip_name || null,
  depart_date: r.depart_date || null,
  depart_time: r.depart_time || null,
  from_place: r.from_station_id != null ? STATIONS[r.from_station_id] : null,
  to_place: r.to_station_id != null ? STATIONS[r.to_station_id] : null,
  from_station_id: r.from_station_id,
  to_station_id: r.to_station_id,
  pickup_address: r.pickup_address,
  dropoff_address: r.dropoff_address || null,
  note: r.note || null,
  unit_price: r.unit_price,
  is_double_seat: r.is_double_seat,
  created_at: r.created_at,
  sold_at: r.sold_at,
  pickup_day: legDay(r, 'pickup'),
  dropoff_day: legDay(r, 'dropoff'),
  pickup: legJson(r.pickup),
  dropoff: legJson(r.dropoff),
});

/* ---------- luật ---------- */

/** TC-11: vé đã bán VÀ chặng đón đang "Đang trung chuyển" (có tài xế) → Đã đón, ghi giờ thật. */
function settlePickup(r: MockRec) {
  if (r.ticket_status === 'sold' && r.pickup.status === 'enroute' && r.pickup.driver_id != null) {
    r.pickup.status = 'done';
    r.pickup.completed_at = now();
  }
}

function find(b: Row): MockRec {
  const t = b.ticket_id == null ? null : Number(b.ticket_id);
  const p = b.pickup_request_id == null ? null : Number(b.pickup_request_id);
  const r = recs.find((x) => (t != null && x.ticket_id === t) || (t == null && p != null && x.pickup_request_id === p && x.ticket_id == null));
  if (!r) throw err(404, 'NOT_FOUND', 'Không tìm thấy khách / vé.');
  return r;
}
const legOf = (b: Row): Leg => (b.leg === 'dropoff' ? 'dropoff' : 'pickup');

/** Gán / đổi / bỏ tài xế và xe (TC-21): KHÔNG nhận trạng thái; trạng thái suy ra từ tài xế + vé. */
function updateLeg(r: MockRec, which: Leg, b: Row) {
  const l = r[which];
  const driverId = b.driver_id == null ? null : Number(b.driver_id);
  const vehicleId = b.vehicle_id == null ? null : Number(b.vehicle_id);
  if (b.clear_driver) {
    if (l.status === 'done') throw bad('Chặng đã hoàn tất — chỉ đổi được sang tài xế khác, không bỏ được tài xế.');
    l.driver_id = null;
    l.vehicle_id = null;
    l.started_at = null;
    l.status = 'waiting';
    return;
  }
  if (driverId == null && vehicleId == null) throw bad('Chọn tài xế hoặc xe để cập nhật.');
  if (driverId != null) l.driver_id = driverId;
  if (vehicleId != null) l.vehicle_id = vehicleId;
  if (l.driver_id == null) return; // chỉ gán xe, chưa có tài xế → vẫn Chờ điều phối
  if (which === 'dropoff') {
    l.status = 'done'; // chặng trả: Đã trả ngay khi chỉ định tài xế
    l.completed_at = l.completed_at ?? now();
  } else if (l.status === 'waiting') {
    l.status = 'enroute';
    l.started_at = now();
  }
  if (which === 'pickup') settlePickup(r);
}

/* ---------- handler ---------- */

/** Trả undefined nếu đường dẫn không thuộc module này (để request đi tiếp tới kho khác / backend thật). */
export function handleTransshipMock(path: string, method_: string, body: unknown): unknown {
  const b = (body ?? {}) as Row;
  const [p, query = ''] = path.split('?');
  const q = new URLSearchParams(query);
  const GET = method_ === 'GET';
  const POST = method_ === 'POST';
  const PATCH = method_ === 'PATCH';

  // Chuyển cả vé sang phơi khác (kho vé xử lý): ghi nhận lại phơi / ghế mới của dòng tương ứng rồi để request đi tiếp.
  const tm = /^\/booking\/trips\/(\d+)\/transfer$/.exec(p);
  if (tm && POST) {
    const codes = (b.seat_codes ?? []) as string[];
    const rec = recs.find(
      (x) => x.trip_id === Number(tm[1]) && x.ticket_id != null && codes.length === x.seat_codes.length && codes.every((c) => x.seat_codes.includes(c)),
    );
    const toTrip = Number(b.to_trip_id);
    if (rec && TRIPS[toTrip]) Object.assign(rec, onTrip(toTrip), { seat_codes: (b.to_seat_codes ?? rec.seat_codes) as string[] });
    return undefined;
  }

  if (!p.startsWith('/transship/')) return undefined;

  if (p === '/transship/rows' && GET) {
    const date = q.get('date') ?? '';
    return recs.map(toJson).filter((j) => !date || j.pickup_day === date || (j.dropoff_day !== '' && j.dropoff_day === date));
  }
  if (p === '/transship/print-banner' && GET) {
    // v_print_banner: đợt chưa ẩn mới nhất, không lọc ngày.
    const latest = [...batches].sort((x, y) => Date.parse(y.printed_at) - Date.parse(x.printed_at))[0];
    return latest ? deepClone({ print_batch_id: latest.print_batch_id, printed_at: latest.printed_at, label_time: latest.label_time }) : null;
  }
  if (p === '/transship/notices' && GET) return deepClone([...notices].sort((x, y) => Date.parse(y.created_at) - Date.parse(x.created_at)));
  const nm = /^\/transship\/notices\/(\d+)\/dismiss$/.exec(p);
  if (nm && POST) {
    const i = notices.findIndex((x) => x.notice_id === Number(nm[1]));
    if (i >= 0) notices.splice(i, 1); // ERD ghi shuttle_notice_dismissal riêng từng người; mock chỉ có một người dùng
    return null;
  }
  if (p === '/transship/options' && GET) {
    return deepClone({
      drivers: DRIVERS,
      vehicles: VEHICLES,
      stations: Object.entries(STATIONS).map(([id, name]) => ({ id: Number(id), name })),
      driver_vehicles: driverVehicles,
    });
  }
  const dv = /^\/transship\/driver-vehicles\/(\d+)$/.exec(p);
  if (dv && (method_ === 'PUT' || method_ === 'DELETE')) {
    const driverId = Number(dv[1]);
    const i = driverVehicles.findIndex((x) => x.driver_id === driverId);
    if (method_ === 'DELETE') {
      if (i >= 0) driverVehicles.splice(i, 1);
      return null;
    }
    if (!DRIVERS.some((d) => d.id === driverId) || !VEHICLES.some((v) => v.id === Number(b.vehicle_id))) throw bad('Tài xế hoặc xe không hợp lệ.');
    if (i >= 0) driverVehicles[i].vehicle_id = Number(b.vehicle_id);
    else driverVehicles.push({ driver_id: driverId, vehicle_id: Number(b.vehicle_id) });
    return null;
  }

  if (p === '/transship/pickups' && POST) {
    const name = String(b.customer_name ?? '').trim();
    const phone = String(b.phone ?? '').trim();
    if (!name || !phone) throw bad('Nhập họ tên và số điện thoại khách.');
    if (b.from_station_id == null || b.to_station_id == null) throw bad('Chọn trạm đi và trạm đến của khách.');
    if (!String(b.pickup_address ?? '').trim()) throw bad('Nhập địa chỉ đón.');
    const count = Number(b.ticket_count);
    if (!Number.isInteger(count) || count < 1) throw bad('Số lượng vé không hợp lệ.');
    addPickup({
      customer_name: name,
      phone,
      phone_extra: ((b.phone_extra ?? []) as string[]).map((x) => String(x).trim()).filter(Boolean),
      guest_count: count,
      pickup_date: String(b.pickup_date || iso(0)),
      from_station_id: Number(b.from_station_id),
      to_station_id: Number(b.to_station_id),
      pickup_address: String(b.pickup_address).trim(),
      pickup_stop_id: b.pickup_stop_id == null ? null : Number(b.pickup_stop_id),
      dropoff_address: String(b.dropoff_address ?? '').trim(),
      dropoff_stop_id: b.dropoff_stop_id == null ? null : Number(b.dropoff_stop_id),
      note: String(b.note ?? '').trim(),
    });
    return { pickup_request_id: pickupSeq };
  }

  // Sửa khách Rước liền còn chờ (nút "Chi tiết", BACKEND_TODO C14): SĐT chính + ngày rước không đổi, SĐT phụ chỉ được thêm (TC-21).
  const em = /^\/transship\/pickups\/(\d+)$/.exec(p);
  if (em && PATCH) {
    const rec = recs.find((x) => x.pickup_request_id === Number(em[1]));
    if (!rec) throw err(404, 'NOT_FOUND', 'Không tìm thấy khách chờ.');
    // Đã có vé: sửa được khi vé trung chuyển chưa in; không đổi trạm, số khách bỏ qua (FRONTEND_TODO 0).
    const ticketed = rec.ticket_id != null;
    if (ticketed && rec.ticket_status === 'cancelled') throw err(409, 'PICKUP_CHANGED', 'Vé của khách đã bị hủy hoặc đổi. Hãy tải lại danh sách.');
    if (ticketed && rec.pickup.ticket_printed_at != null)
      throw err(409, 'PICKUP_PRINTED', 'Vé trung chuyển đã in — sửa thông tin vé ở màn Đặt vé.');
    if (ticketed && (Number(b.from_station_id) !== rec.from_station_id || Number(b.to_station_id) !== rec.to_station_id))
      throw bad('Khách đã có vé: không đổi được trạm đi / trạm đến.');
    if (ticketed) b.ticket_count = rec.guest_count;
    const name = String(b.customer_name ?? '').trim();
    if (!name) throw bad('Nhập họ tên khách.');
    if (b.from_station_id == null || b.to_station_id == null) throw bad('Chọn trạm đi và trạm đến của khách.');
    if (!String(b.pickup_address ?? '').trim()) throw bad('Nhập địa chỉ đón.');
    const count = Number(b.ticket_count);
    if (!Number.isInteger(count) || count < 1) throw bad('Số lượng vé không hợp lệ.');
    const extra = ((b.phone_extra ?? []) as string[]).map((x) => String(x).trim()).filter(Boolean);
    if (rec.phone_extra.some((x) => !extra.includes(x))) throw bad('SĐT phụ chỉ được thêm, không sửa / xóa số đã có.');
    Object.assign(rec, {
      customer_name: name,
      phone_extra: extra,
      guest_count: count,
      from_station_id: Number(b.from_station_id),
      to_station_id: Number(b.to_station_id),
      pickup_address: String(b.pickup_address).trim(),
      pickup_stop_id: b.pickup_stop_id == null ? null : Number(b.pickup_stop_id),
      dropoff_address: String(b.dropoff_address ?? '').trim(),
      dropoff_stop_id: b.dropoff_stop_id == null ? null : Number(b.dropoff_stop_id),
      note: String(b.note ?? '').trim(),
    });
    return null;
  }

  const pm = /^\/transship\/pickups\/(\d+)\/assign$/.exec(p);
  if (pm && POST) {
    const rec = recs.find((x) => x.pickup_request_id === Number(pm[1]));
    if (!rec) throw err(404, 'NOT_FOUND', 'Không tìm thấy khách chờ.');
    // assign (fn_assign_pickup)
    if ((b.expect_ticket_id ?? null) !== rec.ticket_id) throw err(409, 'PICKUP_CHANGED', 'Khách vừa được người khác chỉ định xe. Hãy tải lại danh sách.');
    const trip = TRIPS[Number(b.trip_id)];
    const seats = (b.seat_codes ?? []) as string[];
    if (!trip || !seats.length) throw bad('Chọn phơi xe và ghế.');
    const guests = seats.length * (b.is_double_seat ? 2 : 1);
    if (guests !== rec.guest_count) throw bad(`Khách đi ${rec.guest_count} người nhưng đang chọn ${guests} chỗ.`);
    const price = Number(b.unit_price);
    if (!(price >= 0)) throw bad('Giá vé không hợp lệ.');
    if (price === 0 && !String(b.zero_price_reason ?? '').trim()) throw bad('Giá vé 0đ phải nhập lý do.');
    Object.assign(rec, onTrip(Number(b.trip_id)), {
      ticket_id: ++ticketSeq,
      ticket_no: `SGCD-${ticketSeq}`,
      ticket_status: 'sold' as const,
      sold_at: now(),
      seat_codes: seats,
      unit_price: price,
      is_double_seat: !!b.is_double_seat,
    });
    settlePickup(rec);
    return { ticket_id: rec.ticket_id, ticket_no: rec.ticket_no, tickets: [{ ticket_id: rec.ticket_id, ticket_no: rec.ticket_no, seat_codes: seats }] };
  }

  if (p === '/transship/legs/update' && POST) {
    const items = (b.items ?? []) as Row[];
    if (!items.length) throw bad('Chưa chọn khách.');
    // Một giao dịch: thử trên bản sao, lỗi thì không dòng nào đổi.
    const before = deepClone(recs);
    try {
      items.forEach((it) => updateLeg(find(it), legOf(it), b));
    } catch (e) {
      recs.splice(0, recs.length, ...before);
      throw e;
    }
    return null;
  }
  if (p === '/transship/legs/print-tickets' && POST) {
    // Nút "In vé trung chuyển": ghi giờ in mới nhất cho chặng đón (in lại thì ghi đè). Vé đã hủy bỏ qua.
    const items = (b.items ?? []) as Row[];
    if (!items.length) throw bad('Chưa chọn khách.');
    items.forEach((it) => {
      const r = find(it);
      if (legOf(it) === 'pickup' && r.ticket_status !== 'cancelled') r.pickup.ticket_printed_at = now();
    });
    return null;
  }
  if (PATCH && (p === '/transship/legs/driver-note' || p === '/transship/legs/office-note')) {
    const rec = find(b);
    const col = p.endsWith('driver-note') ? 'driver_note' : 'office_note';
    const l = rec[legOf(b)];
    l[col] = String(b[col] ?? '').trim();
    l[`${col}_edit` as 'driver_note_edit' | 'office_note_edit'] = { at: now(), by: 'Bạn' }; // activity_logs shuttle_edit_note (TC-21)
    return null;
  }

  if (p === '/transship/print-batches' && POST) {
    // TC-24: chỉ ghi giờ hiện ở đầu trang, không chọn khách, không đụng cột "In lúc".
    batches.push({ print_batch_id: ++batchSeq, print_date: iso(0), printed_at: now(), label_time: String(b.label_time ?? '') });
    return { print_batch_id: batchSeq };
  }
  const dm = /^\/transship\/print-batches\/(\d+)\/dismiss$/.exec(p);
  if (dm && POST) {
    const i = batches.findIndex((x) => x.print_batch_id === Number(dm[1]));
    if (i >= 0) batches.splice(i, 1); // ERD chỉ ghi dismissed_at; mock bỏ khỏi danh sách "chưa ẩn"
    return null;
  }

  return undefined;
}
