/**
 * Dữ liệu giả CHO TRANG KHÁCH HÀNG khi chạy dev không có backend (VITE_DEV_MOCK_DATA=true). Chỉ đọc, lưu trong bộ nhớ trang.
 * JSON bám hợp đồng ở entities/customer/api/customerApi.ts. Mock KHÔNG kiểm khóa quyền — backend kiểm.
 */

import { mockApiError } from '@/shared/api';

type Row = Record<string, unknown>;
const NOW = Date.now();
const ago = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
const FIRST = ['Lê Thị Thu', 'Trần Thị Mai', 'Phạm Quốc Bảo', 'Nguyễn Văn An', 'Võ Thanh Tùng', 'Đặng Hoài Nam', 'Bùi Thu Hà', 'Hoàng Minh Khoa'];
const ROUTES: Array<[string, string]> = [
  ['Bến xe Miền Đông', 'Bến xe Long Xuyên'],
  ['508 Kinh Dương Vương', 'Bến xe Cần Thơ'],
  ['Bến xe Miền Đông', 'Bến xe Tân Châu'],
];

const customers: Row[] = Array.from({ length: 46 }, (_, i) => {
  const [first_stop, last_stop] = ROUTES[i % 3];
  return {
    customer_id: `c${i + 1}`,
    customer_code: `KH${String(i + 1).padStart(4, '0')}`,
    full_name: `${FIRST[i % FIRST.length]}${i >= FIRST.length ? ` ${Math.floor(i / FIRST.length)}` : ''}`,
    phone: `09${String(10000000 + i * 137_411).slice(0, 8)}`,
    trip_count: i % 7 === 0 ? 9 : i % 4 === 0 ? 4 : 1 + (i % 3),
    first_stop,
    last_stop,
    first_seen_at: ago(300 - i * 5),
    last_seen_at: ago(i % 20),
    sold_tickets_count: 1 + (i % 5),
    booked_tickets_count: i % 3,
    cancelled_tickets_count: i % 4 === 0 ? 1 : 0,
    sold_seats_count: 1 + (i % 5) + (i % 2),
    sold_amount: (1 + (i % 5)) * 250_000,
    cancelled_seats_count: i % 4 === 0 ? 1 : 0,
  };
});

/** Vé giả của một khách: khớp các số đếm ở trên. */
function ticketsOf(c: Row): Row[] {
  const mk = (n: number, status: string, seats: string[]): Row => ({
    ticket_id: `${c.customer_id}-${status}-${n}`,
    ticket_no: `SGCD-${String(c.customer_id).slice(1)}${status[0]}${n}`,
    status,
    trip_name: `${c.first_stop} - ${c.last_stop}`,
    depart_date: new Date(NOW - (n + 1) * 5 * 86_400_000).toISOString().slice(0, 10),
    depart_time: '07:30:00',
    first_stop: c.first_stop,
    last_stop: c.last_stop,
    seat_codes: seats,
    total_amount: seats.length * 250_000,
  });
  return [
    ...Array.from({ length: Number(c.sold_tickets_count) }, (_, n) => mk(n, 'sold', [`A${n + 1}`])),
    ...Array.from({ length: Number(c.booked_tickets_count) }, (_, n) => mk(n, 'hold', [`B${n + 1}`])),
    ...Array.from({ length: Number(c.cancelled_tickets_count) }, (_, n) => mk(n, 'cancelled', [`C${n + 1}`])),
  ];
}

const pickupAreas = {
  matched: [
    { station_name: 'Bến xe Miền Đông', stop_name: 'Ngã tư Thủ Đức', pickups: 41 },
    { station_name: '508 Kinh Dương Vương', stop_name: 'Ngã tư Bảy Hiền', pickups: 27 },
    { station_name: 'Bến xe Miền Đông', stop_name: 'Bến xe Miền Đông (cổng 2)', pickups: 12 },
    { station_name: 'Bến xe Cần Thơ', stop_name: 'Bến phà Cần Thơ', pickups: 5 },
  ],
  unmatched: [
    { text: 'đối diện cây xăng Phú Mỹ', pickups: 9 },
    { text: 'gần chợ Hóc Môn', pickups: 4 },
    { text: 'ngã ba Trung Lương', pickups: 2 },
  ],
};

export function handleCustomerMock(path: string): unknown {
  if (!path.startsWith('/admin/customers')) return undefined;
  const [pathname, query = ''] = path.split('?');
  const q = new URLSearchParams(query);
  if (pathname === '/admin/customers/pickup-areas') return pickupAreas;
  const one = /^\/admin\/customers\/([^/]+)$/.exec(pathname);
  if (one) {
    const c = customers.find((x) => x.customer_id === decodeURIComponent(one[1]));
    if (!c) throw mockApiError(404, 'NOT_FOUND', 'Không tìm thấy khách hàng.');
    return { ...c, tickets: ticketsOf(c) };
  }
  if (pathname !== '/admin/customers') return undefined;
  const kw = (q.get('q') ?? '').trim().toLowerCase();
  let rows = customers.filter((c) => !kw || `${c.customer_code} ${c.full_name} ${c.phone}`.toLowerCase().includes(kw));
  const min = Number(q.get('min_trips')) || 0;
  rows = rows.filter((c) => Number(c.trip_count) >= min);
  if (q.get('sort') === 'trips') rows = [...rows].sort((a, b) => Number(b.trip_count) - Number(a.trip_count));
  const limit = Number(q.get('limit')) || 50;
  const offset = Number(q.get('offset')) || 0;
  return { items: rows.slice(offset, offset + limit), total: rows.length };
}
