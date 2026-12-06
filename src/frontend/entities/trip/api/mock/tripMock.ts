import { mockApiError, mockTripCrew } from '@/shared/api';
import { deepClone } from '@/shared/lib';
import { dateRange, sortTripsByDay, TRIP_DISPLAY_KEYS, tripDisplayKey } from '../../model/lib';
import type { TripStatus } from '../../model/types';

/**
 * Dữ liệu giả CHO MODULE PHƠI XE khi chạy dev không có backend (VITE_DEV_MOCK_DATA=true). Tầng `app` nạp và đăng ký qua
 * `setRequestInterceptor`. Lưu trong bộ nhớ trang (F5 là về ban đầu); JSON bám hợp đồng ở entities/trip/api/tripApi.ts.
 * Id trạm / tuyến / hướng theo dữ liệu giả của entity network, id loại xe / xe / nhân viên theo dữ liệu giả của entity transport
 * (không import chéo entity) nên KHÔNG kiểm "trạm thuộc tỉnh của hướng", "tài xế đúng loại" — phần đó backend làm.
 */

type Row = Record<string, unknown>;

const err = mockApiError;
const bad = (m: string) => err(422, 'VALIDATION_ERROR', m);
const now = () => new Date().toISOString();
const iso = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);
const audit = (): Row => ({ created_at: now(), created_by_name: 'Quản trị', updated_at: now(), updated_by_name: 'Quản trị' });

/* ---------- seed ---------- */

const reasons: Row[] = [
  ['XE_HONG', 'Xe hỏng, không thay được'],
  ['IT_KHACH', 'Ít khách, gộp chuyến'],
  ['THOI_TIET', 'Thời tiết / đường cấm'],
  ['KHAC', 'Lý do khác'],
].map(([code, label], i) => ({ id: i + 1, code, label, applies_to: 'trip', sort_order: i, is_active: true }));

const templates: Row[] = [
  {
    id: 1,
    code: 'PM001',
    direction_id: 1,
    route_id: 1,
    from_station_id: 2,
    to_station_id: 5,
    depart_time: '07:30:00',
    vehicle_type_id: 1,
    name: 'Bến xe Miền Đông - Bến xe Long Xuyên',
    note: null,
    is_active: true,
    pickup_station_ids: [5],
  },
  {
    id: 2,
    code: 'PM002',
    direction_id: 1,
    route_id: 2,
    from_station_id: 2,
    to_station_id: 6,
    depart_time: '21:00:00',
    vehicle_type_id: 2,
    name: 'Bến xe Miền Đông - Bến xe Tân Châu',
    note: 'Chuyến đêm',
    is_active: true,
    pickup_station_ids: [],
  },
  {
    id: 3,
    code: 'PM003',
    direction_id: 2,
    route_id: 3,
    from_station_id: 3,
    to_station_id: 6,
    depart_time: '13:00:00',
    vehicle_type_id: 1,
    name: 'Bến xe Bình Dương - Bến xe Tân Châu',
    note: null,
    is_active: true,
    pickup_station_ids: [5, 6],
  },
].map((t) => ({ ...t, ...audit() }));

const trip = (id: number, t: Row): Row => ({
  id,
  code: `PX${String(id).padStart(5, '0')}`,
  template_id: null,
  layout_id: null,
  note: null,
  status: 'open',
  vehicle_id: null,
  driver_id: null,
  helper_id: null,
  pickup_station_ids: [],
  departed_at: null,
  cancelled_at: null,
  cancel_reason_id: null,
  cancel_note: null,
  seat_total: 34,
  seat_empty: 34,
  ...audit(),
  ...t,
});

const trips: Row[] = [
  trip(1, {
    template_id: 1,
    direction_id: 1,
    route_id: 1,
    from_station_id: 2,
    to_station_id: 5,
    depart_date: iso(0),
    depart_time: '07:30:00',
    vehicle_type_id: 1,
    name: 'Bến xe Miền Đông - Bến xe Long Xuyên',
    vehicle_id: 1,
    driver_id: 101,
    helper_id: 201,
    pickup_station_ids: [5],
    seat_empty: 12,
  }),
  trip(2, {
    template_id: 2,
    direction_id: 1,
    route_id: 2,
    from_station_id: 2,
    to_station_id: 6,
    depart_date: iso(0),
    depart_time: '21:00:00',
    vehicle_type_id: 2,
    name: 'Bến xe Miền Đông - Bến xe Tân Châu',
    note: 'Chuyến đêm',
    seat_total: 36,
    seat_empty: 36,
  }),
  trip(3, {
    direction_id: 1,
    route_id: 1,
    from_station_id: 1,
    to_station_id: 5,
    depart_date: iso(-1),
    depart_time: '09:00:00',
    vehicle_type_id: 1,
    name: '508 Kinh Dương Vương - Bến xe Long Xuyên',
    status: 'departed',
    vehicle_id: 2,
    driver_id: 102,
    helper_id: 202,
    departed_at: now(),
    seat_empty: 0,
  }),
  trip(4, {
    direction_id: 2,
    route_id: 3,
    from_station_id: 3,
    to_station_id: 6,
    depart_date: iso(-1),
    depart_time: '13:00:00',
    vehicle_type_id: 1,
    name: 'Bến xe Bình Dương - Bến xe Tân Châu',
    status: 'reopened',
    vehicle_id: 3,
    driver_id: 103,
    departed_at: now(),
    seat_empty: 4,
  }),
  trip(5, {
    direction_id: 1,
    route_id: 2,
    from_station_id: 2,
    to_station_id: 6,
    depart_date: iso(1),
    depart_time: '15:00:00',
    vehicle_type_id: 2,
    name: 'Bến xe Miền Đông - Bến xe Tân Châu',
    status: 'cancelled',
    cancelled_at: now(),
    cancel_reason_id: 2,
    cancel_note: 'Gộp sang chuyến 21:00',
    seat_total: 36,
    seat_empty: 36,
  }),
  // Cùng phơi 6 của kho giả Đặt vé (ngày mai, chưa có xe) — để "Chỉ định xe" ở màn Đặt vé lưu được.
  trip(6, {
    template_id: 1,
    direction_id: 1,
    route_id: 1,
    from_station_id: 2,
    to_station_id: 5,
    depart_date: iso(1),
    depart_time: '07:30:00',
    vehicle_type_id: 1,
    name: 'Bến xe Miền Đông - Bến xe Long Xuyên',
    pickup_station_ids: [5],
  }),
];
/** Báo xe / tài xế / phụ xe của phơi cho kho giả Đặt vé (mockTripCrew). */
const syncCrew = (t: Row) =>
  mockTripCrew.set(Number(t.id), {
    vehicle_id: t.vehicle_id == null ? null : Number(t.vehicle_id),
    driver_id: t.driver_id == null ? null : Number(t.driver_id),
    helper_id: t.helper_id == null ? null : Number(t.helper_id),
  });
trips.forEach(syncCrew);

/* ---------- kiểm tra ---------- */

const nextId = (list: Row[]) => list.reduce((m, r) => Math.max(m, Number(r.id)), 0) + 1;
const PLAN = ['direction_id', 'route_id', 'from_station_id', 'to_station_id', 'depart_time', 'vehicle_type_id', 'name', 'note', 'pickup_station_ids'];
const CREW = ['vehicle_id', 'driver_id', 'helper_id'];
const pick = (b: Row, keys: string[]): Row => Object.fromEntries(keys.filter((k) => k in b).map((k) => [k, b[k]]));

function checkPlan(row: Row) {
  for (const k of ['direction_id', 'route_id', 'from_station_id', 'to_station_id', 'vehicle_type_id']) if (row[k] == null) throw bad(`Thiếu ${k}.`);
  if (row.from_station_id === row.to_station_id) throw bad('Trạm đến phải khác trạm đi.');
  if (!/^\d{2}:\d{2}/.test(String(row.depart_time ?? ''))) throw bad('Giờ khởi hành không hợp lệ.');
  if (!String(row.name ?? '').trim()) throw bad('Vui lòng nhập tên phơi.');
}
function checkTrip(row: Row) {
  checkPlan(row);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(row.depart_date ?? ''))) throw bad('Ngày khởi hành không hợp lệ.');
}
const normTime = (row: Row) => {
  if (typeof row.depart_time === 'string' && row.depart_time.length === 5) row.depart_time = `${row.depart_time}:00`;
  return row;
};

/** GET /admin/trips — như backend: không có limit → mảng; có limit → lọc + sắp như trang Phơi xe + cắt trang. Không có danh mục xe nên q chỉ khớp tên / mã / giờ. */
function listTrips(q: URLSearchParams): unknown {
  if (!q.has('limit')) return deepClone(trips);
  const status = q.get('status') ?? '';
  if (status && !(TRIP_DISPLAY_KEYS as string[]).includes(status)) throw bad('Trạng thái lọc không hợp lệ.');
  const kw = (q.get('q') ?? '').trim().toLowerCase();
  const eq = (key: string, v: unknown) => !q.get(key) || String(v) === q.get(key);
  const keyed = trips.map((t) => ({
    row: t,
    id: Number(t.id),
    status: t.status as TripStatus,
    vehicleId: t.vehicle_id == null ? null : Number(t.vehicle_id),
    departDate: String(t.depart_date),
    departTime: String(t.depart_time).slice(0, 5),
  }));
  const hit = keyed.filter(
    (t) =>
      eq('date', t.departDate) &&
      eq('direction_id', t.row.direction_id) &&
      eq('route_id', t.row.route_id) &&
      (!status || tripDisplayKey(t, Date.now()) === status) &&
      (!kw || `${t.row.name} ${t.row.code} ${t.departTime}`.toLowerCase().includes(kw)),
  );
  const sorted = sortTripsByDay(hit, Date.now());
  const limit = Number(q.get('limit')) || 50;
  const offset = Number(q.get('offset')) || 0;
  return { items: deepClone(sorted.slice(offset, offset + limit).map((t) => t.row)), total: sorted.length };
}

/** Trả undefined nếu đường dẫn không thuộc module này (để request đi tiếp tới backend thật). */
export function handleTripMock(path: string, method: string, body: unknown): unknown {
  const b = (body ?? {}) as Row;

  if (/^\/admin\/cancel-reasons(\?.*)?$/.test(path)) {
    if (method !== 'GET') throw err(405, 'METHOD_NOT_ALLOWED', 'Phương thức không được hỗ trợ.');
    return deepClone(reasons);
  }

  if (path === '/admin/trip-templates/generate' && method === 'POST') {
    const ids = (b.template_ids as number[] | undefined) ?? [];
    const dates = dateRange(String(b.from_date ?? ''), String(b.to_date ?? ''));
    if (!ids.length) throw bad('Chọn ít nhất 1 phơi mẫu.');
    if (!dates.length) throw bad('Khoảng ngày không hợp lệ.');
    let created = 0;
    let skipped = 0;
    for (const d of dates)
      for (const id of ids) {
        const tpl = templates.find((t) => t.id === id);
        if (!tpl) throw err(404, 'NOT_FOUND', `Không tìm thấy phơi mẫu #${id}.`);
        if (trips.some((t) => t.template_id === id && t.depart_date === d)) {
          skipped++;
          continue;
        }
        trips.push(
          trip(nextId(trips), {
            ...pick(tpl, PLAN),
            template_id: id,
            depart_date: d,
            seat_total: tpl.vehicle_type_id === 2 ? 36 : 34,
            seat_empty: tpl.vehicle_type_id === 2 ? 36 : 34,
          }),
        );
        created++;
      }
    return { created, skipped };
  }

  const tm = /^\/admin\/trip-templates(?:\/(\d+))?$/.exec(path);
  if (tm) {
    if (!tm[1]) {
      if (method === 'GET') return deepClone(templates);
      if (method !== 'POST') throw err(405, 'METHOD_NOT_ALLOWED', 'Phương thức không được hỗ trợ.');
      const id = nextId(templates);
      const row = normTime({ id, code: `PM${String(id).padStart(3, '0')}`, is_active: true, ...pick(b, [...PLAN, 'is_active']), ...audit() });
      checkPlan(row);
      templates.push(row);
      return null;
    }
    const row = templates.find((t) => String(t.id) === tm[1]);
    if (!row) throw err(404, 'NOT_FOUND', 'Không tìm thấy phơi mẫu.');
    if (method === 'PATCH') {
      const next = normTime({ ...row, ...pick(b, [...PLAN, 'is_active']) });
      checkPlan(next);
      Object.assign(row, next, { updated_at: now(), updated_by_name: 'Quản trị' });
      return null;
    }
    if (method === 'DELETE') {
      if (trips.some((t) => t.template_id === row.id)) throw err(409, 'IN_USE', `Phơi mẫu "${row.name}" đã sinh phơi — chỉ có thể tắt.`);
      templates.splice(templates.indexOf(row), 1);
      return null;
    }
    throw err(405, 'METHOD_NOT_ALLOWED', 'Phương thức không được hỗ trợ.');
  }

  const [pathname, query = ''] = path.split('?');
  const m = /^\/admin\/trips(?:\/(\d+)(?:\/(crew|cancel))?)?$/.exec(pathname);
  if (!m) return undefined;
  if (!m[1]) {
    if (method === 'GET') return listTrips(new URLSearchParams(query));
    if (method !== 'POST') throw err(405, 'METHOD_NOT_ALLOWED', 'Phương thức không được hỗ trợ.');
    const row = normTime(trip(nextId(trips), pick(b, [...PLAN, ...CREW, 'depart_date'])));
    checkTrip(row);
    trips.push(row);
    syncCrew(row);
    return null;
  }
  const row = trips.find((t) => String(t.id) === m[1]);
  if (!row) throw err(404, 'NOT_FOUND', 'Không tìm thấy phơi xe.');
  const touch = () => Object.assign(row, { updated_at: now(), updated_by_name: 'Quản trị' });

  if (m[2] === 'crew' && method === 'PATCH') {
    if (row.status !== 'open' && row.status !== 'reopened') throw err(409, 'TRIP_LOCKED', 'Phơi đã khởi hành / đã hủy — không đổi xe, tài xế được.');
    Object.assign(row, pick(b, CREW));
    touch();
    syncCrew(row);
    return null;
  }
  if (m[2] === 'cancel' && method === 'POST') {
    if (row.status !== 'open') throw err(409, 'TRIP_LOCKED', 'Chỉ hủy được phơi chưa khởi hành.');
    if (Number(row.seat_empty) < Number(row.seat_total))
      throw err(409, 'TRIP_HAS_TICKETS', `Phơi còn ${Number(row.seat_total) - Number(row.seat_empty)} vé — chuyển hết khách sang phơi khác rồi mới hủy.`);
    if (!reasons.some((r) => r.id === b.cancel_reason_id)) throw bad('Vui lòng chọn lý do hủy.');
    Object.assign(row, { status: 'cancelled', cancelled_at: now(), cancel_reason_id: b.cancel_reason_id, cancel_note: b.cancel_note ?? null });
    touch();
    return null;
  }
  if (!m[2] && method === 'PATCH') {
    if (row.status !== 'open') throw err(409, 'TRIP_LOCKED', 'Phơi đã khởi hành / đã hủy — không sửa được.');
    // Đổi hướng được (form chỉ cho chọn hướng chứa hướng cũ, có vé thì cùng tỉnh đến — canSwitchDirection). Mock không có dữ liệu hướng
    // nên không kiểm lại lộ trình (backend: 422 DIRECTION_LOCKED); chỉ giữ ràng buộc phơi đã có vé: trạm đi cũ phải còn trong chuyến.
    if ('direction_id' in b && b.direction_id !== row.direction_id && Number(row.seat_empty) < Number(row.seat_total)) {
      const keep = [b.from_station_id ?? row.from_station_id, ...((b.pickup_station_ids ?? row.pickup_station_ids) as number[])];
      if (!keep.includes(row.from_station_id as number)) throw err(409, 'TRIP_HAS_TICKETS', 'Phơi đã có vé — trạm đi cũ phải giữ lại làm trạm nhận thêm khi đổi hướng.');
    }
    const next = normTime({ ...row, ...pick(b, [...PLAN, ...CREW, 'depart_date']) });
    checkTrip(next);
    Object.assign(row, next);
    touch();
    syncCrew(row);
    return null;
  }
  throw err(405, 'METHOD_NOT_ALLOWED', 'Phương thức không được hỗ trợ.');
}
