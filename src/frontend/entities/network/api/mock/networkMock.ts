import { mockApiError, mockCheckFresh } from '@/shared/api';
import { copyLabel, directionPath } from '../../model/lib';
import { deepClone, inUseMessage } from '@/shared/lib';

/**
 * Dữ liệu giả CHO MODULE MẠNG LƯỚI TUYẾN (Trạm xe + Tuyến xe) khi chạy dev không có backend (VITE_DEV_MOCK_DATA=true); backend thật: src/backend/src/modules/network.ts.
 * Thuộc entity `network`; tầng `app` nạp và đăng ký qua `setRequestInterceptor` (xem app/index.tsx). Lưu trong bộ nhớ trang: F5 là về
 * dữ liệu ban đầu. Hình dạng JSON bám hợp đồng ở entities/network/api/networkApi.ts (snake_case theo ERD); mã tự sinh như backend.
 */

type Row = Record<string, unknown>;
type Resource = 'regions' | 'stations' | 'stop-stations' | 'directions' | 'routes';

const AT = '2026-10-21T06:00:00.000Z';
const audit = (): Row => ({ created_at: AT, updated_at: AT, created_by_name: 'Quản trị', updated_by_name: 'Quản trị', updated_by_code: 'NV00001' });

/* ---------- seed ---------- */

const db: Record<Resource, Row[]> = {
  regions: [
    ['Sài Gòn', 'SG'],
    ['Bình Dương', 'BD'],
    ['Cần Thơ', 'CT'],
    ['An Giang', 'AG'],
  ].map(([name, code], i) => ({ id: i + 1, code, name, active: true, sort_order: i, ...audit() })),
  stations: [
    [1, 'SG01', '508 Kinh Dương Vương', 1, '508 Kinh Dương Vương, Bình Tân', '028 3750 1111', '028 3750 2222'],
    [2, 'SG02', 'Bến xe Miền Đông', 1, '292 Đinh Bộ Lĩnh, Bình Thạnh', '028 3899 1111', '028 3899 2222'],
    [3, 'BD01', 'Bến xe Bình Dương', 2, 'Đại lộ Bình Dương, Thủ Dầu Một', '0274 382 1111', '0274 382 2222'],
    [4, 'CT01', 'Bến xe Cần Thơ', 3, 'QL1A, Cái Răng', '0292 391 1111', '0292 391 2222'],
    [5, 'AG01', 'Bến xe Long Xuyên', 4, 'Trần Hưng Đạo, Long Xuyên', '0296 385 1111', '0296 385 2222'],
    [6, 'AG02', 'Bến xe Tân Châu', 4, 'Trần Hưng Đạo, Tân Châu', '0296 386 1111', '0296 386 2222'],
  ].map(([id, code, name, region_id, address, hotline_cargo, hotline_ticket], i) => ({
    id,
    code,
    name,
    region_id,
    address,
    hotline_cargo,
    hotline_ticket,
    active: true,
    sort_order: i,
    ...audit(),
  })),
  'stop-stations': [
    [1, 2, 'D001', 'Ngã tư Thủ Đức', 'Xa lộ Hà Nội, Thủ Đức'],
    [2, 5, 'D002', 'Chợ Long Xuyên', 'Nguyễn Huệ, Long Xuyên'],
    [3, 6, 'D003', 'Chợ Tân Châu', 'Nguyễn Văn Thạnh, Tân Châu'],
  ].map(([id, station_id, code, name, address], i) => ({ id, station_id, code, name, address, hotline: null, active: true, sort_order: i, ...audit() })),
  directions: [
    { id: 1, code: 'sg-ct-ag', label: 'Sài Gòn - An Giang', from_region_id: 1, to_region_id: 4, via_region_ids: [3], active: true, sort_order: 0 },
    { id: 2, code: 'bd-ag', label: 'Bình Dương - An Giang', from_region_id: 2, to_region_id: 4, via_region_ids: [], active: true, sort_order: 1 },
  ].map((d) => ({ ...d, ...audit() })),
  routes: [
    {
      id: 1,
      direction_id: 1,
      label: 'Sài Gòn - Long Xuyên',
      abbr: 'SG-LX',
      vehicle_type: null,
      from_station_ids: [2],
      to_station_ids: [5],
      pickup_station_ids: [1, 4, 5],
      active: true,
      sort_order: 0,
    },
    {
      id: 2,
      direction_id: 1,
      label: 'Sài Gòn - Tân Châu',
      abbr: 'SG-TC',
      vehicle_type: null,
      from_station_ids: [2],
      to_station_ids: [6],
      pickup_station_ids: [],
      active: true,
      sort_order: 1,
    },
    {
      id: 3,
      direction_id: 2,
      label: 'Bình Dương - Tân Châu',
      abbr: 'BD-TC',
      vehicle_type: null,
      from_station_ids: [3],
      to_station_ids: [6],
      pickup_station_ids: [],
      active: true,
      sort_order: 0,
    },
  ].map((r) => ({ ...r, ...audit() })),
};

/* ---------- tiện ích ---------- */

const err = mockApiError;
const clone = deepClone;
const nextId = (list: Row[]) => list.reduce((m, r) => Math.max(m, Number(r.id)), 0) + 1;
const nextOrder = (list: Row[]) => list.reduce((m, r) => Math.max(m, Number(r.sort_order)), -1) + 1;
const touch = (): Row => ({ updated_at: new Date().toISOString(), updated_by_name: 'Quản trị', updated_by_code: 'NV00001' });
const slug = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd');
const same = (a: unknown, b: unknown) =>
  String(a ?? '')
    .trim()
    .toLowerCase() ===
  String(b ?? '')
    .trim()
    .toLowerCase();

/** Mã tỉnh = chữ cái đầu mỗi từ ("Sài Gòn" → SG); trùng thì thêm số. */
function regionCode(name: string): string {
  const base =
    slug(name)
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w[0])
      .join('')
      .toUpperCase() || 'T';
  let code = base;
  for (let n = 2; db.regions.some((r) => r.code === code); n++) code = base + n;
  return code;
}

/** Mã trạm = mã tỉnh + số thứ tự (SG03). */
function stationCode(regionId: unknown): string {
  const prefix = String(db.regions.find((r) => r.id === regionId)?.code ?? '');
  const max = db.stations.filter((s) => String(s.code).startsWith(prefix)).reduce((m, s) => Math.max(m, Number(String(s.code).slice(prefix.length)) || 0), 0);
  return `${prefix}${String(max + 1).padStart(2, '0')}`;
}

const stopCode = () => `D${String(db['stop-stations'].reduce((m, s) => Math.max(m, Number(String(s.code).slice(1)) || 0), 0) + 1).padStart(3, '0')}`;
const directionCode = (b: Row) =>
  directionPath({ fromRegionId: Number(b.from_region_id), viaRegionIds: b.via_region_ids as number[], toRegionId: Number(b.to_region_id) })
    .map((id) => String(db.regions.find((r) => r.id === id)?.code ?? id).toLowerCase())
    .join('-');

/** CHECK / UNIQUE / ràng buộc "thuộc tỉnh" của ERD — backend thật trả 422 / 409 khi vi phạm. */
function check(res: Resource, row: Row, self?: Row) {
  const bad = (m: string) => err(422, 'VALIDATION_ERROR', m);
  const dup = (field: string, m: string) => {
    if (db[res].some((r) => r !== self && same(r[field], row[field]))) throw err(409, 'NAME_EXISTS', m);
  };
  if (res === 'regions') dup('name', 'Tên tỉnh đã tồn tại.');
  if (res === 'stations') {
    dup('name', 'Tên trạm đã tồn tại.');
    if (!db.regions.some((r) => r.id === row.region_id)) throw bad('Tỉnh không tồn tại.');
  }
  if (res === 'stop-stations') {
    if (!db.stations.some((s) => s.id === row.station_id)) throw bad('Trạm xe không tồn tại.');
    if (db['stop-stations'].some((s) => s !== self && s.station_id === row.station_id && same(s.name, row.name)))
      throw err(409, 'NAME_EXISTS', 'Điểm dừng đã tồn tại trong trạm này.');
  }
  if (res === 'directions') {
    if (row.from_region_id === row.to_region_id) throw bad('Tỉnh đến phải khác tỉnh đi.');
    const via = row.via_region_ids as number[];
    if (via.includes(row.from_region_id as number) || via.includes(row.to_region_id as number) || new Set(via).size !== via.length)
      throw bad('Tỉnh giữa không hợp lệ.');
    const path = [row.from_region_id, ...via, row.to_region_id].join();
    if (db.directions.some((d) => d !== self && [d.from_region_id, ...(d.via_region_ids as number[]), d.to_region_id].join() === path))
      throw err(409, 'ROUTE_EXISTS', 'Lộ trình này đã có hướng.');
  }
  if (res === 'routes') {
    dup('label', 'Tên tuyến đã tồn tại.');
    const d = db.directions.find((x) => x.id === row.direction_id);
    if (!d) throw bad('Hướng không tồn tại.');
    const regionOf = (id: unknown) => db.stations.find((s) => s.id === id)?.region_id;
    const path = [d.from_region_id, ...(d.via_region_ids as number[]), d.to_region_id];
    if ((row.from_station_ids as number[]).length !== 1) throw bad('Chọn đúng 1 trạm đi.');
    if ((row.to_station_ids as number[]).length !== 1) throw bad('Chọn đúng 1 trạm đến.');
    if ((row.from_station_ids as number[]).some((id) => regionOf(id) !== d.from_region_id)) throw bad('Trạm đi phải thuộc tỉnh đi của hướng.');
    if ((row.to_station_ids as number[]).some((id) => regionOf(id) !== d.to_region_id)) throw bad('Trạm đến phải thuộc tỉnh đến của hướng.');
    if ((row.pickup_station_ids as number[]).some((id) => !path.includes(regionOf(id)))) throw bad('Trạm nhận thêm phải nằm trên lộ trình của hướng.');
  }
}

/** Lý do không xóa được (cùng câu chữ với entities/network/model/usage.ts), hoặc null. */
function deleteBlock(res: Resource, row: Row): string | null {
  const names = (list: Row[], key: string) => list.map((r) => String(r[key]));
  const ids = (r: Row) => [...(r.from_station_ids as number[]), ...(r.to_station_ids as number[]), ...(r.pickup_station_ids as number[])];
  if (res === 'regions') {
    const st = db.stations.filter((s) => s.region_id === row.id);
    if (st.length) return inUseMessage(`tỉnh "${row.name}"`, `đang có ${st.length} trạm`, names(st, 'name'));
    const dirs = db.directions.filter((d) => [d.from_region_id, d.to_region_id, ...(d.via_region_ids as number[])].includes(row.id as number));
    return dirs.length ? inUseMessage(`tỉnh "${row.name}"`, `đang nằm trong ${dirs.length} hướng`, names(dirs, 'label')) : null;
  }
  if (res === 'stations') {
    const used = db.routes.filter((r) => ids(r).includes(row.id as number));
    return used.length ? inUseMessage(`trạm "${row.name}"`, `đang được ${used.length} tuyến dùng`, names(used, 'label')) : null;
  }
  if (res === 'directions') {
    const used = db.routes.filter((r) => r.direction_id === row.id);
    return used.length ? inUseMessage(`hướng "${row.label}"`, `đang có ${used.length} tuyến`, names(used, 'label')) : null;
  }
  return null;
}

/** Đổi chỗ sort_order với mục liền kề cùng nhóm (trạm trong tỉnh / điểm dừng trong trạm / tuyến trong hướng; tỉnh, hướng: toàn bảng). */
function moveRow(res: Resource, row: Row, delta: number) {
  const groupKey = res === 'stations' ? 'region_id' : res === 'stop-stations' ? 'station_id' : res === 'routes' ? 'direction_id' : null;
  const group = db[res].filter((r) => !groupKey || r[groupKey] === row[groupKey]).sort((a, b) => Number(a.sort_order) - Number(b.sort_order));
  const other = group[group.indexOf(row) + delta];
  if (!other) return;
  [row.sort_order, other.sort_order] = [other.sort_order, row.sort_order];
}

const FIELDS: Record<Resource, string[]> = {
  regions: ['name', 'active'],
  stations: ['name', 'region_id', 'address', 'hotline_cargo', 'hotline_ticket', 'active'],
  'stop-stations': ['station_id', 'name', 'address', 'hotline', 'active'],
  directions: ['label', 'from_region_id', 'to_region_id', 'via_region_ids', 'active'],
  routes: ['direction_id', 'label', 'abbr', 'vehicle_type', 'from_station_ids', 'to_station_ids', 'pickup_station_ids', 'active'],
};
const pick = (res: Resource, b: Row): Row => Object.fromEntries(FIELDS[res].filter((k) => k in b).map((k) => [k, b[k]]));

/** GET /stations — trạm active cho các module khác (form nhân viên chọn trạm làm việc): sắp theo thứ tự tỉnh rồi thứ tự trạm. */
function activeStations(): Row[] {
  const order = (list: Row[]) => [...list].sort((a, c) => Number(a.sort_order) - Number(c.sort_order));
  return order(db.regions).flatMap((r) =>
    order(db.stations.filter((s) => s.region_id === r.id && s.active)).map((s) => ({ id: s.id, name: s.name, region: r.code, region_name: r.name })),
  );
}

/** Trả undefined nếu đường dẫn không thuộc module này (để request đi tiếp tới backend thật). */
export function handleNetworkMock(path: string, method: string, body: unknown): unknown {
  if (path === '/stations' && method === 'GET') return activeStations();
  const m = /^\/admin\/(regions|stations|stop-stations|directions|routes)(?:\/(\d+))?(?:\/(move|duplicate))?$/.exec(path);
  if (!m) return undefined;
  const res = m[1] as Resource;
  const list = db[res];
  const b = (body ?? {}) as Row;

  if (!m[2]) {
    if (method === 'GET') return clone([...list].sort((a, c) => Number(a.sort_order) - Number(c.sort_order)));
    if (method !== 'POST') throw err(405, 'METHOD_NOT_ALLOWED', 'Phương thức không được hỗ trợ.');
    const row: Row = {
      id: nextId(list),
      active: true,
      ...pick(res, b),
      sort_order: nextOrder(list),
      ...audit(),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    check(res, row);
    if (res === 'regions') row.code = regionCode(String(row.name));
    if (res === 'stations') row.code = stationCode(row.region_id);
    if (res === 'stop-stations') row.code = stopCode();
    if (res === 'directions') row.code = directionCode(row);
    list.push(row);
    return null;
  }

  const row = list.find((r) => String(r.id) === m[2]);
  if (!row) throw err(404, 'NOT_FOUND', 'Không tìm thấy.');
  if (method === 'GET' && !m[3] && res === 'routes') return clone(row); // A4: GET /admin/routes/:id

  if (m[3] === 'move' && method === 'POST') {
    moveRow(res, row, Number(b.delta) < 0 ? -1 : 1);
    return null;
  }
  if (m[3] === 'duplicate' && method === 'POST' && res === 'routes') {
    list.push({
      ...clone(row),
      id: nextId(list),
      label: copyLabel(String(row.label), list as { label: string }[]),
      sort_order: nextOrder(list),
      ...audit(),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
    return null;
  }
  if (method === 'PATCH') {
    mockCheckFresh(row.updated_at, b); // C1: mọi loại (tỉnh, trạm, điểm dừng, hướng, tuyến) kiểm expected_updated_at
    const next = { ...row, ...pick(res, b) };
    if (res === 'regions' && row.active && next.active === false) {
      const on = db.stations.filter((s) => s.region_id === row.id && s.active);
      if (on.length) throw err(409, 'IN_USE', `Không thể tắt tỉnh "${row.name}": còn ${on.length} trạm đang bật.`);
    }
    check(res, next, row);
    Object.assign(row, next, 'created_at' in row ? touch() : {});
    if (res === 'directions') row.code = directionCode(row);
    return null;
  }
  if (method === 'DELETE') {
    const blocked = deleteBlock(res, row);
    if (blocked) throw err(409, 'IN_USE', blocked);
    list.splice(list.indexOf(row), 1);
    if (res === 'stations') db['stop-stations'] = db['stop-stations'].filter((s) => s.station_id !== row.id); // ON DELETE CASCADE
    return null;
  }
  throw err(405, 'METHOD_NOT_ALLOWED', 'Phương thức không được hỗ trợ.');
}
