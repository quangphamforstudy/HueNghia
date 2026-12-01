/**
 * Dữ liệu giả CHO TRANG PHÒNG VÉ (lịch sử phơi xe) khi chạy dev không có backend (VITE_DEV_MOCK_DATA=true). Chỉ đọc, lưu trong bộ nhớ trang.
 * JSON bám hợp đồng ở entities/trip-history/api/tripHistoryApi.ts. Mock KHÔNG kiểm khóa quyền — backend kiểm.
 */

type Row = Record<string, unknown>;
const NOW = Date.now();
const min = (m: number) => new Date(NOW - m * 60_000).toISOString();
const dateOf = (iso: string) => new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
const NAMES = ['Lê Văn Cường', 'Trần Văn Hải', 'Nguyễn Quang Minh', 'Phạm Đức Long'];
const HELPERS = ['Lê Quang Minh', 'Võ Thanh Tùng', ''];
const ROUTES = ['Bến xe Miền Đông - Bến xe Long Xuyên', '508 Kinh Dương Vương - Bến xe Cần Thơ', 'Bến xe Miền Đông - Bến xe Tân Châu'];
const USERS = ['Nguyễn Thị Hoa', 'Trần Diệu Lan', 'Quản trị viên'];
const STATUSES = ['DEPARTED', 'REOPEN_CLOSED', 'MANIFEST_CLOSED', 'REOPEN'];

const departures: Row[] = Array.from({ length: 34 }, (_, i) => {
  const departed = min(60 + i * 95);
  const route = ROUTES[i % 3];
  return {
    trip_id: 100 + i,
    trip_label: route,
    route_label: route.includes('Cần Thơ') ? 'Sài Gòn - Cần Thơ' : 'Sài Gòn - An Giang',
    trip_date: dateOf(departed),
    departure_time: `${String(5 + (i % 15)).padStart(2, '0')}:${i % 2 ? '30' : '00'}:00`,
    plate: `67B-0${10 + (i % 7)}.${30 + i}`,
    driver_name: NAMES[i % NAMES.length],
    helper_name: HELPERS[i % HELPERS.length],
    departed_at: departed,
    departed_by_name: USERS[i % USERS.length],
    orig_ticket_count: 12 + (i % 9),
    orig_passenger_count: 14 + (i % 9),
    status: STATUSES[i % STATUSES.length],
    frozen_at: i % 3 === 0 ? min(30 + i * 95) : null,
  };
});

const reopens: Row[] = Array.from({ length: 9 }, (_, i) => {
  const opened = min(120 + i * 210);
  const open = i === 0;
  return {
    reopen_event_id: `r${i + 1}`,
    trip_id: 100 + i * 2,
    trip_label: ROUTES[i % 3],
    seq: 1 + (i % 2),
    status: open ? 'OPEN' : 'CLOSED',
    reason: ['Khách đến muộn, xin thêm ghế', 'Bổ sung vé quên nhập', 'Đổi xe, nhập lại khách', 'Khách đặt trước thanh toán bổ sung'][i % 4],
    opened_at: opened,
    opened_by_name: USERS[i % USERS.length],
    closed_at: open ? null : min(100 + i * 210),
    closed_by_name: open ? '' : USERS[(i + 1) % USERS.length],
    tickets_added: open ? 0 : 1 + (i % 3),
    passengers_added: open ? 0 : 1 + (i % 3),
    amount_added: open ? 0 : (1 + (i % 3)) * 270000,
  };
});

const cancelled: Row[] = Array.from({ length: 7 }, (_, i) => {
  const at = min(300 + i * 420);
  return {
    trip_id: 200 + i,
    trip_label: ROUTES[i % 3],
    route_label: 'Sài Gòn - An Giang',
    trip_date: dateOf(at),
    departure_time: `${String(6 + i).padStart(2, '0')}:00:00`,
    cancel_reason: ['Không đủ khách', 'Xe hỏng', 'Trùng phơi, tạo nhầm', 'Thời tiết xấu'][i % 4],
    cancelled_at: at,
    cancelled_by_name: USERS[i % USERS.length],
  };
});

const EVENT_TYPES = ['create', 'update', 'depart', 'reopen', 'reopen_close', 'cancel', 'freeze', 'close'];
const dailyAll: Row[] = Array.from({ length: 16 }, (_, i) => ({
  event_id: `e${i + 1}`,
  occurred_at: min(15 + i * 37),
  trip_id: 100 + (i % 6),
  trip_label: ROUTES[i % 3],
  event: EVENT_TYPES[i % EVENT_TYPES.length],
  detail: [
    'Giờ 07:30, xe 67B-012.34',
    'Đổi tài xế: Lê Văn Cường → Trần Văn Hải',
    'Phơi gốc 14 vé',
    'Lần 1: khách đến muộn',
    'Thêm 2 vé, 540.000đ',
    'Không đủ khách',
    '',
    'Đã kết ca',
  ][i % 8],
  user_name: USERS[i % USERS.length],
}));

const kw = (q: URLSearchParams) => (q.get('q') ?? '').trim().toLowerCase();
const inRange = (d: string, q: URLSearchParams) => (!q.get('from') || d >= q.get('from')!) && (!q.get('to') || d <= q.get('to')!);
const dayOf = (v: unknown) => dateOf(new Date(String(v)).toISOString());
const slice = (rows: Row[], q: URLSearchParams) => {
  const limit = Number(q.get('limit')) || 50;
  const offset = Number(q.get('offset')) || 0;
  return { items: rows.slice(offset, offset + limit), total: rows.length };
};

export function handleTripHistoryMock(path: string, _method: string): unknown {
  if (!path.startsWith('/admin/trip-history/')) return undefined;
  const [pathname, query = ''] = path.split('?');
  const q = new URLSearchParams(query);
  const k = kw(q);
  const has = (r: Row, keys: string[]) =>
    !k ||
    keys
      .map((x) => String(r[x] ?? ''))
      .join(' ')
      .toLowerCase()
      .includes(k);

  if (pathname === '/admin/trip-history/departures')
    return slice(
      departures.filter((r) => inRange(String(r.trip_date), q) && has(r, ['trip_label', 'plate', 'driver_name', 'helper_name'])),
      q,
    );
  if (pathname === '/admin/trip-history/reopens')
    return slice(
      reopens.filter((r) => inRange(dayOf(r.opened_at), q) && has(r, ['trip_label', 'reason', 'opened_by_name'])),
      q,
    );
  if (pathname === '/admin/trip-history/cancelled')
    return slice(
      cancelled.filter((r) => inRange(String(r.trip_date), q) && has(r, ['trip_label', 'cancel_reason', 'cancelled_by_name'])),
      q,
    );
  if (pathname === '/admin/trip-history/daily') {
    const date = q.get('date') || dateOf(min(0));
    return dailyAll.filter((r) => dayOf(r.occurred_at) === date && has(r, ['trip_label', 'detail', 'user_name']));
  }
  return undefined;
}
