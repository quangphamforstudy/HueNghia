import { mockApiError, mockCheckFresh } from '@/shared/api';
import { chargedDays, normalizePlate, quote } from '../../model/pricing';
import { PLATE_REQUIRED_TYPES } from '../../model/types';

/**
 * Dữ liệu giả CHO MODULE GIỮ XE khi chạy dev không có backend (VITE_DEV_MOCK_DATA=true). Lưu trong bộ nhớ trang (F5 là về ban đầu);
 * JSON bám hợp đồng ở entities/parking/api/parkingApi.ts. Mô phỏng các luật chính của Plan/ERD_GiuXe: phiếu chụp bảng giá lúc nhận xe,
 * không nhận khi chưa có giá, một biển số chỉ có một phiếu đang giữ, trả xe tính từ bản chụp và lệch số ngày thì 409.
 * Mock KHÔNG kiểm quyền — backend kiểm. Backend là nơi quyết định.
 */

type Row = Record<string, unknown>;
interface MBand {
  from_day: number;
  through_day: number;
  daily_rate_vnd: number;
  discount_vnd: number;
}
interface MTicket {
  ticket_code: string;
  vehicle_type: string;
  license_plate: string;
  customer_name: string;
  phone: string;
  note: string;
  received_at_epoch_ms: number;
  received_by_name: string;
  checkout_at_epoch_ms: number | null;
  returned_by_name: string;
  charged_days: number | null;
  subtotal_vnd: number | null;
  discount_vnd: number | null;
  total_vnd: number | null;
  bands: MBand[];
}

const err = mockApiError;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const WHO = 'Quản trị viên';
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

const asBands = (rows: MBand[]) => rows.map((b, i) => ({ band_order: i + 1, ...b }));
const toQuoteBands = (rows: MBand[]) => rows.map((b) => ({ fromDay: b.from_day, throughDay: b.through_day, dailyRate: b.daily_rate_vnd, discount: b.discount_vnd }));

let rates: { bands: MBand[]; updated_at: string | null; updated_by_name: string } = {
  bands: [
    { from_day: 1, through_day: 7, daily_rate_vnd: 20_000, discount_vnd: 0 },
    { from_day: 7, through_day: 30, daily_rate_vnd: 15_000, discount_vnd: 30_000 },
    { from_day: 30, through_day: 365, daily_rate_vnd: 12_000, discount_vnd: 100_000 },
  ],
  updated_at: new Date(Date.now() - 12 * DAY).toISOString(),
  updated_by_name: WHO,
};

const tickets: MTicket[] = [];
let seq = 0x1a2b00;
const nextCode = () => `GX-${(seq++).toString(16).toUpperCase().padStart(8, '0')}`;

function seed(type: string, plate: string, name: string, phone: string, note: string, ageMs: number, stayMs: number | null) {
  const received = Date.now() - ageMs;
  const t: MTicket = {
    ticket_code: nextCode(),
    vehicle_type: type,
    license_plate: plate,
    customer_name: name,
    phone,
    note,
    received_at_epoch_ms: received,
    received_by_name: WHO,
    checkout_at_epoch_ms: null,
    returned_by_name: '',
    charged_days: null,
    subtotal_vnd: null,
    discount_vnd: null,
    total_vnd: null,
    bands: rates.bands.map((b) => ({ ...b })),
  };
  if (stayMs !== null) finish(t, received + stayMs);
  tickets.unshift(t);
}

function finish(t: MTicket, at: number) {
  const q = quote(toQuoteBands(t.bands), chargedDays(t.received_at_epoch_ms, at));
  if (!q) throw err(422, 'VALIDATION_ERROR', 'Bản chụp bảng giá không có khoảng nào phủ số ngày gửi.');
  Object.assign(t, { checkout_at_epoch_ms: at, returned_by_name: WHO, charged_days: q.days, subtotal_vnd: q.subtotal, discount_vnd: q.discount, total_vnd: q.total });
}

seed('Xe máy', '59X1-123.45', 'Nguyễn Văn An', '0903111222', 'Dãy A, vị trí 3', 9 * DAY, null);
seed('Ô tô', '51H-678.90', 'Trần Thị Mai', '0903333444', 'Bãi sau', 3 * DAY + 2 * HOUR, null);
seed('Xe máy', '67B2-555.55', 'Lê Hoàng Phúc', '', '', 5 * HOUR, null);
seed('Xe đạp', '', 'Phạm Quốc Bảo', '0912345678', 'Xe đạp điện, có giỏ', 2 * DAY, null);
seed('Xe máy', '65C1-246.80', 'Võ Thanh Tùng', '0987654321', '', 20 * DAY, 11 * DAY + 4 * HOUR);
seed('Ô tô', '29A-135.79', 'Đặng Hoài Nam', '0909000111', 'Gửi đi công tác', 40 * DAY, 33 * DAY);
seed('Xe máy', '59P1-808.08', 'Bùi Thu Hà', '', '', 6 * DAY, 20 * HOUR);

const toTicketRow = (t: MTicket): Row => ({ ...t, bands: asBands(t.bands) });
const parked = (t: MTicket) => t.checkout_at_epoch_ms === null;

function matches(t: MTicket, kw: string): boolean {
  if (!kw) return true;
  const plate = normalizePlate(kw);
  return [t.ticket_code, t.license_plate, t.customer_name, t.phone].some((v) => v.toLowerCase().includes(kw.toLowerCase())) || (!!plate && normalizePlate(t.license_plate).includes(plate));
}

export function handleParkingMock(path: string, method: string, body: unknown): unknown {
  if (!path.startsWith('/admin/parking/')) return undefined;
  const [pathname, query = ''] = path.split('?');
  const q = new URLSearchParams(query);
  const b = (body ?? {}) as Row;

  if (pathname === '/admin/parking/rates') {
    if (method === 'GET') return { updated_at: rates.updated_at, updated_by_name: rates.updated_by_name, bands: asBands(rates.bands) };
    mockCheckFresh(rates.updated_at, b);
    const bands = (Array.isArray(b.bands) ? b.bands : []) as MBand[];
    if (!bands.length) throw err(422, 'VALIDATION_ERROR', 'Cần ít nhất một khoảng giá.');
    bands.forEach((x, i) => {
      const from = i === 0 ? 1 : bands[i - 1].through_day;
      if (x.from_day !== from) throw err(422, 'VALIDATION_ERROR', i === 0 ? 'Khoảng đầu tiên phải bắt đầu từ ngày 1.' : 'Mỗi khoảng phải bắt đầu đúng mốc kết thúc của khoảng trước.');
      if (i === 0 ? x.through_day < from : x.through_day <= from) throw err(422, 'VALIDATION_ERROR', 'Ngày kết thúc của khoảng không hợp lệ.');
    });
    rates = { bands: bands.map((x) => ({ from_day: x.from_day, through_day: x.through_day, daily_rate_vnd: x.daily_rate_vnd, discount_vnd: x.discount_vnd })), updated_at: new Date().toISOString(), updated_by_name: WHO };
    return null;
  }

  if (pathname === '/admin/parking/tickets') {
    if (method === 'GET') {
      const kw = (q.get('q') ?? '').trim();
      const inScope = tickets.filter((t) => matches(t, kw));
      const status = q.get('status');
      const rows = inScope.filter((t) => (status === 'parked' ? parked(t) : status === 'returned' ? !parked(t) : true));
      const limit = Number(q.get('limit')) || 50;
      const offset = Number(q.get('offset')) || 0;
      return {
        items: rows.slice(offset, offset + limit).map(toTicketRow),
        total: rows.length,
        parked_count: inScope.filter(parked).length,
        returned_count: inScope.filter((t) => !parked(t)).length,
      };
    }
    if (!rates.bands.length) throw err(409, 'RATES_NOT_SET', 'Chưa thiết lập bảng giá giữ xe.');
    const vehicle_type = str(b.vehicle_type);
    const license_plate = str(b.license_plate).toUpperCase();
    const plate = normalizePlate(license_plate);
    if (!vehicle_type) throw err(422, 'VALIDATION_ERROR', 'Vui lòng chọn loại xe.');
    if (PLATE_REQUIRED_TYPES.includes(vehicle_type) && !plate) throw err(422, 'VALIDATION_ERROR', 'Vui lòng nhập biển số.');
    if (plate && tickets.some((t) => parked(t) && normalizePlate(t.license_plate) === plate)) throw err(409, 'PLATE_PARKED', 'Biển số này đang có phiếu giữ xe.');
    const t: MTicket = {
      ticket_code: nextCode(),
      vehicle_type,
      license_plate,
      customer_name: str(b.customer_name),
      phone: str(b.phone),
      note: str(b.note),
      received_at_epoch_ms: Date.now(),
      received_by_name: WHO,
      checkout_at_epoch_ms: null,
      returned_by_name: '',
      charged_days: null,
      subtotal_vnd: null,
      discount_vnd: null,
      total_vnd: null,
      bands: rates.bands.map((x) => ({ ...x })),
    };
    tickets.unshift(t);
    return toTicketRow(t);
  }

  const m = /^\/admin\/parking\/tickets\/([^/]+)\/return$/.exec(pathname);
  if (m) {
    const t = tickets.find((x) => x.ticket_code === decodeURIComponent(m[1]));
    if (!t) throw err(404, 'NOT_FOUND', 'Không tìm thấy phiếu giữ xe.');
    if (!parked(t)) throw err(409, 'ALREADY_RETURNED', 'Phiếu này đã được trả xe.');
    const at = Math.max(Date.now(), t.received_at_epoch_ms);
    if (Number(b.expected_charged_days) !== chargedDays(t.received_at_epoch_ms, at))
      throw err(409, 'DAYS_CHANGED', 'Số ngày tính phí vừa thay đổi. Hãy kiểm tra lại số tiền rồi xác nhận.');
    finish(t, at);
    return toTicketRow(t);
  }
  return undefined;
}
