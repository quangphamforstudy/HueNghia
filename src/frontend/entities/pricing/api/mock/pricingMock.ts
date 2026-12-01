import { mockApiError, mockCheckFresh } from '@/shared/api';
import { deepClone } from '@/shared/lib';
import { framePairs, validateFare } from '../../model/lib';

/**
 * Dữ liệu giả CHO MODULE QUẢN LÝ GIÁ khi chạy dev không có backend (VITE_DEV_MOCK_DATA=true). Tầng `app` nạp và đăng ký qua
 * `setRequestInterceptor`. Lưu trong bộ nhớ trang (F5 là về ban đầu); JSON bám hợp đồng ở entities/pricing/api/pricingApi.ts.
 * Trạm / tuyến lấy id theo dữ liệu giả của entity network (không import chéo entity) nên KHÔNG kiểm "trạm thuộc tuyến" — phần đó backend làm.
 */

type Row = Record<string, unknown>;
interface MockVehicle {
  vehicle_type: string;
  pending_price: number | null;
  pending_double_seat_price: number | null;
}
interface MockFrame {
  route_id: number;
  frame_id: string;
  from_station_ids: number[];
  to_station_ids: number[];
  vehicles: MockVehicle[];
  updated_at?: string;
  updated_by_code?: string;
  updated_by_name?: string;
}
interface MockPrice {
  price: number;
  double_seat_price: number;
}

const err = mockApiError;
const key = (from: number, to: number, vt: string) => `${from}>${to}>${vt}`;
const noPending = (vehicle_type: string): MockVehicle => ({ vehicle_type, pending_price: null, pending_double_seat_price: null });

/* ---------- seed (id trạm / tuyến theo entities/network/api/mock) ---------- */

/** Audit lần sửa cuối của khung (bản thật: backend ghi theo người đăng nhập). */
const touch = () => ({ updated_at: new Date().toISOString(), updated_by_code: 'NV00001', updated_by_name: 'Quản trị' });
const SEED_AT = { updated_at: '2026-10-20T08:30:00+07:00', updated_by_code: 'NV00001', updated_by_name: 'Quản trị' };

const frames: MockFrame[] = [
  {
    route_id: 1,
    frame_id: 'pf1',
    from_station_ids: [2, 1],
    to_station_ids: [5],
    vehicles: [noPending('Giường nằm 34'), noPending('Giường nằm 36')],
    ...SEED_AT,
  },
  { route_id: 1, frame_id: 'pf2', from_station_ids: [2], to_station_ids: [4], vehicles: [noPending('Giường nằm 34')], ...SEED_AT },
  {
    route_id: 2,
    frame_id: 'pf3',
    from_station_ids: [],
    to_station_ids: [],
    vehicles: [{ vehicle_type: 'Giường nằm 34', pending_price: 280000, pending_double_seat_price: 0 }],
    ...SEED_AT,
  },
];
const prices = new Map<string, MockPrice>();
const put = (from: number, to: number, vt: string, price: number, dbl: number) => prices.set(key(from, to, vt), { price, double_seat_price: dbl });
[2, 1].forEach((s) => {
  put(s, 5, 'Giường nằm 34', 250000, 450000);
  put(s, 5, 'Giường nằm 36', 230000, 0);
});
put(2, 4, 'Giường nằm 34', 180000, 0);

const pairsOf = (from: number[], to: number[], vts: string[]) => framePairs(from, to, vts);
const framePairsOf = (f: MockFrame) =>
  pairsOf(
    f.from_station_ids,
    f.to_station_ids,
    f.vehicles.map((v) => v.vehicle_type),
  );

/** Giá từng loại xe của khung (như FleetStore.frameFares): giá cặp có giá đầu tiên, không có thì giá chờ. */
function toRow(f: MockFrame): Row {
  return {
    ...deepClone(f),
    vehicles: f.vehicles.map((v) => {
      const first = pairsOf(f.from_station_ids, f.to_station_ids, [v.vehicle_type])
        .map((p) => prices.get(key(p.from, p.to, p.vehicleType)))
        .find(Boolean);
      if (first) return { vehicle_type: v.vehicle_type, price: first.price, double_seat_price: first.double_seat_price, pending: false };
      return { vehicle_type: v.vehicle_type, price: v.pending_price, double_seat_price: v.pending_double_seat_price ?? 0, pending: v.pending_price != null };
    }),
  };
}

/** Đọc + kiểm vehicles của body. `allowNull` = cho phép price null (loại xe chưa có giá — chỉ ở PATCH). */
function readVehicles(body: Row, allowNull: boolean): { vehicle_type: string; price: number | null; dbl: number }[] {
  const list = Array.isArray(body.vehicles) ? (body.vehicles as Row[]) : [];
  if (!list.length) throw err(422, 'VALIDATION_ERROR', 'Chọn ít nhất 1 loại xe.');
  const seen = new Set<string>();
  return list.map((v) => {
    const vt = String(v.vehicle_type ?? '').trim();
    if (!vt) throw err(422, 'VALIDATION_ERROR', 'Chọn loại xe.');
    if (seen.has(vt)) throw err(422, 'VALIDATION_ERROR', `Loại xe "${vt}" bị lặp.`);
    seen.add(vt);
    const dbl = Number(v.double_seat_price ?? 0);
    if (v.price == null) {
      if (!allowNull) throw err(422, 'VALIDATION_ERROR', `${vt}: Nhập giá ghế đơn.`);
      return { vehicle_type: vt, price: null, dbl };
    }
    const why = validateFare(Number(v.price), dbl);
    if (why) throw err(422, 'VALIDATION_ERROR', `${vt}: ${why}`);
    return { vehicle_type: vt, price: Number(v.price), dbl };
  });
}

/** Cặp không còn khung nào giữ → xoá station_price (releasePairPrices của source cũ). */
function releaseOrphans() {
  const live = new Set(frames.flatMap(framePairsOf).map((p) => key(p.from, p.to, p.vehicleType)));
  [...prices.keys()].forEach((k) => {
    if (!live.has(k)) prices.delete(k);
  });
}

/** Trả undefined nếu đường dẫn không thuộc module này (để request đi tiếp tới backend thật). */
export function handlePricingMock(path: string, method: string, body: unknown): unknown {
  const m = /^\/admin\/price-frames(?:\/(\d+)\/([^/]+))?$/.exec(path);
  if (!m) return undefined;
  const b = (body ?? {}) as Row;

  if (!m[1]) {
    if (method === 'GET') return frames.map(toRow);
    if (method !== 'POST') throw err(405, 'METHOD_NOT_ALLOWED', 'Phương thức không được hỗ trợ.');
    const routeId = Number(b.route_id);
    if (!Number.isInteger(routeId) || routeId <= 0) throw err(422, 'VALIDATION_ERROR', 'Chọn tuyến.');
    const vehicles = readVehicles(b, false);
    frames.push({
      route_id: routeId,
      frame_id: `pf${Date.now().toString(36)}`,
      from_station_ids: [],
      to_station_ids: [],
      vehicles: vehicles.map((v) => ({ vehicle_type: v.vehicle_type, pending_price: v.price, pending_double_seat_price: v.dbl })),
      ...touch(),
    });
    return null;
  }

  const frame = frames.find((f) => f.route_id === Number(m[1]) && f.frame_id === decodeURIComponent(m[2]));
  if (!frame) throw err(404, 'NOT_FOUND', 'Không tìm thấy khung giá.');

  if (method === 'DELETE') {
    frames.splice(frames.indexOf(frame), 1);
    releaseOrphans();
    return null;
  }
  if (method !== 'PATCH') throw err(405, 'METHOD_NOT_ALLOWED', 'Phương thức không được hỗ trợ.');
  mockCheckFresh(frame.updated_at, b); // C1: khung giá kiểm expected_updated_at

  const from = [...new Set((b.from_station_ids as number[] | undefined) ?? [])];
  const to = [...new Set((b.to_station_ids as number[] | undefined) ?? [])];
  const vehicles = readVehicles(b, true);
  // DUY NHẤT: 1 (cặp, loại xe) chỉ thuộc 1 khung trên toàn hệ thống (mọi tuyến).
  const mine = pairsOf(
    from,
    to,
    vehicles.map((v) => v.vehicle_type),
  );
  const want = new Set(mine.map((p) => key(p.from, p.to, p.vehicleType)));
  for (const f of frames) {
    if (f === frame) continue;
    const hit = framePairsOf(f).find((p) => want.has(key(p.from, p.to, p.vehicleType)));
    if (hit)
      throw err(
        409,
        'PAIR_CLASH',
        `Cặp trạm #${hit.from} → #${hit.to} (${hit.vehicleType}) đã thuộc khung giá của tuyến #${f.route_id} — mỗi cặp + loại xe chỉ có 1 giá, hãy sửa ở khung đó.`,
      );
  }
  const hasPairs = mine.length > 0;
  vehicles.forEach((v) => {
    if (hasPairs && v.price != null) pairsOf(from, to, [v.vehicle_type]).forEach((p) => put(p.from, p.to, p.vehicleType, v.price as number, v.dbl));
  });
  frame.from_station_ids = from;
  frame.to_station_ids = to;
  frame.vehicles = vehicles.map((v) =>
    hasPairs || v.price == null ? noPending(v.vehicle_type) : { vehicle_type: v.vehicle_type, pending_price: v.price, pending_double_seat_price: v.dbl },
  );
  Object.assign(frame, touch());
  releaseOrphans();
  return null;
}
