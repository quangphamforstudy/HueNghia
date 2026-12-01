import { mockApiError } from '@/shared/api';

/**
 * Dữ liệu giả CHO TRANG KHÁCH HÀNG khi chạy dev không có backend (VITE_DEV_MOCK_DATA=true). Lưu trong bộ nhớ trang (F5 là về ban đầu);
 * JSON bám hợp đồng ở entities/storefront/api/storefrontApi.ts. Mô phỏng: lọc chuyến theo điểm đón / trả, ghế đã bán theo công thức cố định
 * (kết quả lặp lại được), ghế vừa đặt thành "đã có người" (409 SEAT_TAKEN khi đặt trùng) và tra cứu vé theo mã + SĐT. Backend là nơi quyết định.
 */

type Row = Record<string, unknown>;

const REGIONS = [
  { id: 1, name: 'TP. Hồ Chí Minh' },
  { id: 2, name: 'An Giang' },
  { id: 3, name: 'Cần Thơ' },
];
const regionName = (id: number) => REGIONS.find((r) => r.id === id)?.name ?? '';

interface MockStation {
  id: number;
  regionId: number;
  name: string;
  address: string;
  /** shuttle = trạm đón qua trung chuyển (chỉ làm điểm đón). */
  shuttle?: boolean;
}
const STATIONS: MockStation[] = [
  { id: 1, regionId: 1, name: '508 Kinh Dương Vương', address: '508 Kinh Dương Vương, P. An Lạc, Q. Bình Tân' },
  { id: 2, regionId: 1, name: 'Bến xe Miền Tây - Quầy 29', address: '395 Kinh Dương Vương, P. An Lạc, Q. Bình Tân' },
  { id: 3, regionId: 1, name: 'Ngã tư Bình Phú', address: 'Ngã tư Bình Phú, Q. 6', shuttle: true },
  { id: 4, regionId: 2, name: 'Trạm Long Xuyên', address: '12 Trần Hưng Đạo, P. Mỹ Long, TP. Long Xuyên' },
  { id: 5, regionId: 2, name: 'Trạm Châu Đốc', address: '86 Lê Lợi, P. Châu Phú B, TP. Châu Đốc' },
  { id: 6, regionId: 2, name: 'Ngã ba Mỹ Hội Đông', address: 'QL91, H. Chợ Mới', shuttle: true },
  { id: 7, regionId: 3, name: 'Bến xe Cần Thơ', address: '91B Nguyễn Văn Linh, Q. Ninh Kiều' },
];

const SITE: Row = {
  hotline: '1900 6067',
  email: 'hotro@huenghia.vn',
  company_name: 'Nhà xe Huệ Nghĩa',
  slogan: 'Đặt vé xe khách Sài Gòn – An Giang nhanh chóng',
  offices: [
    { name: 'Văn phòng TP. Hồ Chí Minh', address: STATIONS[0].address },
    { name: 'Văn phòng Long Xuyên', address: STATIONS[3].address },
    { name: 'Văn phòng Châu Đốc', address: STATIONS[4].address },
  ],
};

const AMENITIES = ['Wifi miễn phí', 'Nước uống', 'Chăn đắp', 'Sạc USB'];

interface VehicleKind {
  name: string;
  seats: number;
  /** Số ghế tầng dưới (còn lại ở tầng trên); bằng `seats` = một tầng. */
  down: number;
  prefix: [string, string];
}
const VEHICLES: Record<string, VehicleKind> = {
  'Limousine 24 Phòng': { name: 'Limousine 24 Phòng', seats: 24, down: 12, prefix: ['A', 'B'] },
  'Giường nằm 34 chỗ': { name: 'Giường nằm 34 chỗ', seats: 34, down: 17, prefix: ['A', 'B'] },
  'Ghế ngồi 45 chỗ': { name: 'Ghế ngồi 45 chỗ', seats: 45, down: 45, prefix: ['A', 'B'] },
};

/** [giờ đi, thời lượng (phút), loại xe, giá, trạm đi, trạm đến] theo cặp tỉnh "từ-đến". */
const TRIP_TABLE: Record<string, Array<[string, number, string, number, number, number]>> = {
  '1-2': [
    ['05:30', 330, 'Ghế ngồi 45 chỗ', 180_000, 2, 4],
    ['07:00', 360, 'Limousine 24 Phòng', 280_000, 1, 4],
    ['08:30', 330, 'Giường nằm 34 chỗ', 250_000, 2, 4],
    ['10:00', 360, 'Limousine 24 Phòng', 280_000, 1, 5],
    ['13:15', 300, 'Ghế ngồi 45 chỗ', 180_000, 2, 4],
    ['21:00', 390, 'Giường nằm 34 chỗ', 250_000, 1, 5],
  ],
  '2-1': [
    ['06:00', 360, 'Limousine 24 Phòng', 280_000, 4, 1],
    ['09:15', 330, 'Giường nằm 34 chỗ', 250_000, 4, 2],
    ['11:00', 300, 'Ghế ngồi 45 chỗ', 180_000, 5, 2],
    ['14:00', 360, 'Limousine 24 Phòng', 280_000, 4, 1],
    ['16:00', 390, 'Giường nằm 34 chỗ', 250_000, 5, 1],
    ['22:30', 360, 'Limousine 24 Phòng', 280_000, 5, 1],
  ],
  '1-3': [
    ['06:30', 210, 'Limousine 24 Phòng', 160_000, 2, 7],
    ['12:00', 210, 'Ghế ngồi 45 chỗ', 120_000, 2, 7],
    ['17:30', 210, 'Limousine 24 Phòng', 160_000, 1, 7],
  ],
  '3-1': [
    ['07:30', 210, 'Limousine 24 Phòng', 160_000, 7, 2],
    ['15:00', 210, 'Ghế ngồi 45 chỗ', 120_000, 7, 1],
  ],
};

const tripId = (key: string, index: number, date: string) => Number(`${key.replace('-', '')}${index}${date.replace(/-/g, '')}`.slice(0, 15));

interface MockTrip {
  id: number;
  date: string;
  row: [string, number, string, number, number, number];
  key: string;
}
function tripsFor(key: string, date: string): MockTrip[] {
  return (TRIP_TABLE[key] ?? []).map((row, i) => ({ id: tripId(key, i + 1, date), date, row, key }));
}
function findTrip(id: number): MockTrip | undefined {
  for (const key of Object.keys(TRIP_TABLE)) {
    // id mã hoá ngày ở cuối (8 chữ số) — thử từng ngày xuất hiện trong id.
    const s = String(id);
    const date = s.slice(-8);
    const iso = `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`;
    const hit = tripsFor(key, iso).find((t) => t.id === id);
    if (hit) return hit;
  }
  return undefined;
}

/** Ghế đã bán theo công thức cố định — không random để mỗi lần mở cùng một chuyến ra cùng kết quả. */
const seededTaken = (index: number, seed: number) => (index * 7 + seed * 13) % 5 === 0;
const justBooked = new Map<number, Set<string>>();

function seatsOf(t: MockTrip): Array<{ code: string; floor: 'down' | 'up'; taken: boolean; price: number }> {
  const v = VEHICLES[t.row[2]];
  const seed = Number(String(t.id).slice(-9, -8)) || 1;
  const taken = justBooked.get(t.id) ?? new Set<string>();
  return Array.from({ length: v.seats }, (_, i) => {
    const down = i < v.down;
    const code = down ? `${v.prefix[0]}${i + 1}` : `${v.prefix[1]}${i - v.down + 1}`;
    return { code, floor: down ? ('down' as const) : ('up' as const), taken: seededTaken(i, seed) || taken.has(code), price: t.row[3] };
  });
}

interface MockTicket extends Row {
  ticket_no: string;
  phone: string;
}
const tickets: MockTicket[] = [];
let ticketSeq = 1000;

const pad = (n: number) => String(n).padStart(2, '0');

const stationRow = (s: MockStation, kind: 'main' | 'shuttle') => ({ id: s.id, name: s.name, address: s.address, kind });

export function handleStorefrontMock(path: string, method: string, body: unknown): unknown {
  if (!path.startsWith('/public/')) return undefined;
  const [pathname, query = ''] = path.split('?');
  const q = new URLSearchParams(query);

  if (method === 'GET') {
    if (pathname === '/public/site') return SITE;
    if (pathname === '/public/regions') return REGIONS;
    if (pathname === '/public/popular-routes') {
      return Object.entries(TRIP_TABLE).map(([key, rows], i) => {
        const [from, to] = key.split('-').map(Number);
        return {
          id: i + 1,
          label: `${regionName(from)} – ${regionName(to)}`,
          from_region_id: from,
          to_region_id: to,
          from_name: regionName(from),
          to_name: regionName(to),
          min_price: Math.min(...rows.map((r) => r[3])),
          vehicle_types: [...new Set(rows.map((r) => r[2]))].slice(0, 2),
        };
      });
    }
    if (pathname === '/public/route-stations') {
      const from = Number(q.get('from_region_id'));
      const to = Number(q.get('to_region_id'));
      if (!TRIP_TABLE[`${from}-${to}`]) return { pickups: [], dropoffs: [] };
      const inRegion = (id: number) => STATIONS.filter((s) => s.regionId === id);
      return {
        pickups: inRegion(from).map((s) => stationRow(s, s.shuttle ? 'shuttle' : 'main')),
        dropoffs: inRegion(to)
          .filter((s) => !s.shuttle)
          .map((s) => stationRow(s, 'main')),
      };
    }
    if (pathname === '/public/trips') {
      const key = `${q.get('from_region_id')}-${q.get('to_region_id')}`;
      const date = q.get('date') ?? '';
      const pickup = STATIONS.find((s) => s.id === Number(q.get('pickup_station_id')));
      const dropoff = Number(q.get('dropoff_station_id'));
      return tripsFor(key, date)
        .filter((t) => (pickup?.shuttle ? true : t.row[4] === pickup?.id) && t.row[5] === dropoff)
        .map((t) => {
          const seats = seatsOf(t);
          return {
            id: t.id,
            depart_time: `${t.row[0]}:00`,
            duration_min: t.row[1],
            vehicle_type: t.row[2],
            amenities: AMENITIES.slice(0, t.row[2].startsWith('Ghế') ? 2 : 4),
            price: t.row[3],
            seats_empty: seats.filter((s) => !s.taken).length,
            seats_total: seats.length,
            from_station: STATIONS.find((s) => s.id === t.row[4])?.name ?? '',
            to_station: STATIONS.find((s) => s.id === t.row[5])?.name ?? '',
          };
        });
    }
    const seatsMatch = /^\/public\/trips\/(\d+)\/seats$/.exec(pathname);
    if (seatsMatch) {
      const t = findTrip(Number(seatsMatch[1]));
      if (!t) throw mockApiError(404, 'NOT_FOUND', 'Không tìm thấy chuyến xe.');
      return seatsOf(t);
    }
    if (pathname === '/public/tickets/lookup') {
      const no = (q.get('ticket_no') ?? '').toUpperCase();
      const phone = q.get('phone') ?? '';
      const hit = tickets.find((x) => x.ticket_no === no && x.phone === phone);
      if (!hit) throw mockApiError(404, 'NOT_FOUND', 'Không tìm thấy vé phù hợp. Kiểm tra lại mã vé và số điện thoại.');
      return hit;
    }
    return undefined;
  }

  if (method === 'POST' && pathname === '/public/bookings') {
    const b = body as Row;
    const t = findTrip(Number(b.trip_id));
    if (!t) throw mockApiError(404, 'NOT_FOUND', 'Không tìm thấy chuyến xe.');
    const codes = Array.isArray(b.seat_codes) ? (b.seat_codes as string[]) : [];
    const seats = seatsOf(t);
    const clash = codes.filter((c) => seats.find((s) => s.code === c)?.taken !== false);
    if (!codes.length || clash.length) throw mockApiError(409, 'SEAT_TAKEN', `Ghế ${clash.join(', ') || '—'} vừa có người đặt. Vui lòng chọn ghế khác.`);
    const taken = justBooked.get(t.id) ?? new Set<string>();
    codes.forEach((c) => taken.add(c));
    justBooked.set(t.id, taken);
    const pickup = STATIONS.find((s) => s.id === Number(b.pickup_station_id));
    const dropoff = STATIONS.find((s) => s.id === Number(b.dropoff_station_id));
    const raw = String(b.phone ?? '').replace(/\D/g, '');
    const ticket: MockTicket = {
      ticket_no: `HN${++ticketSeq}${pad(codes.length)}`,
      status: 'hold',
      route_label: `${regionName(Number(t.key.split('-')[0]))} – ${regionName(Number(t.key.split('-')[1]))}`,
      depart_date: t.date,
      depart_time: `${t.row[0]}:00`,
      vehicle_type: t.row[2],
      seat_codes: codes,
      pickup_name: pickup?.name ?? '',
      dropoff_name: dropoff?.name ?? '',
      passenger_name: String(b.passenger_name ?? ''),
      phone: raw.startsWith('84') ? `0${raw.slice(2)}` : raw,
      total: t.row[3] * codes.length,
      hold_until: new Date(Date.now() + 30 * 60_000).toISOString(),
    };
    tickets.push(ticket);
    return ticket;
  }
  return undefined;
}
