import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { gotoReady, mockApi } from './support/api';
import { rootSession, session } from './support/fixtures';

/**
 * Trang Trung chuyển — form "Chỉ định xe rước" của khách Rước liền:
 *  - NỐI TUYẾN (BACKEND_TODO C13): ghế có vé ở chặng khác (không chồng chặng của khách) chọn được, ghế chồng chặng bị khóa; seat-map dạng cũ
 *    thì chỉ ghế trống hẳn. Đổi chỉ định: vé hiện tại của khách không tính là chồng.
 *  - KIỂM QUYỀN TRƯỚC: đổi chỉ định vé đã bán khi phơi Re-open cần edit_after_departure; chỉ định lần đầu vào phơi Re-open chỉ cần sell_ticket;
 *    giá 0đ cần change_price; không có change_price mà có bảng giá thì ô giá chỉ đọc.
 * Phơi chạy Trạm A → B → C → D (seq 0..3); khách đi B → D.
 */

const TODAY = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
const STOPS = [
  { station_id: 1, name: 'Trạm A', kind: 'start' },
  { station_id: 2, name: 'Trạm B', kind: 'pickup' },
  { station_id: 3, name: 'Trạm C', kind: 'pickup' },
  { station_id: 4, name: 'Trạm D', kind: 'end' },
];
const tripOf = (status: 'open' | 'reopened') => ({
  id: 1,
  code: 'PX00001',
  name: 'Trạm A - Trạm D',
  depart_date: TODAY,
  depart_time: '07:30:00',
  direction_id: 1,
  direction_label: 'A - D',
  route_id: 1,
  route_label: 'A - D',
  vehicle_type_name: 'Limousine 9',
  vehicle_type_id: 1,
  from_station_id: 1,
  to_station_id: 4,
  board_station_ids: [1, 2, 3],
  alight_station_ids: [2, 3, 4],
  plate: '51B-111.22',
  vehicle_id: 1,
  driver_name: 'Lê Văn Cường',
  helper_name: null,
  status,
  sell_locked: false,
  seat_total: 4,
  seat_booked: 3,
});
const seat = (code: string, order: number, tickets: Array<[id: number, from: number, to: number]> | null) => ({
  seat_code: code,
  label: '',
  floor_type: 'down',
  is_hidden: false,
  sort_order: order,
  price: 280000,
  ticket_id: tickets?.[0]?.[0] ?? null,
  ...(tickets ? { tickets: tickets.map(([ticket_id, from_seq, to_seq]) => ({ ticket_id, from_seq, to_seq })) } : {}),
});
const leg = { status: 'waiting' };
const rowBase = {
  guest_type: 'Trung chuyển',
  phone_extra: [],
  guest_count: 1,
  from_place: 'Trạm B',
  to_place: 'Trạm D',
  from_station_id: 2,
  to_station_id: 4,
  pickup_address: '12 Lê Lợi',
  dropoff_address: null,
  note: null,
  is_double_seat: false,
  created_at: `${TODAY}T00:30:00Z`,
  pickup_day: TODAY,
  dropoff_day: '',
  pickup: leg,
  dropoff: leg,
};
const waiting = {
  ...rowBase,
  key: 'P:5',
  ticket_id: null,
  ticket_no: null,
  ticket_status: null,
  pickup_request_id: 5,
  customer_name: 'Khách Chờ',
  phone: '0977000111',
  seat_codes: [],
  trip_id: null,
  trip_name: null,
  depart_date: null,
  depart_time: null,
  unit_price: 0,
  sold_at: null,
};
const assigned = {
  ...rowBase,
  key: 'T:20',
  ticket_id: 20,
  ticket_no: 'SGCD-0020',
  ticket_status: 'sold',
  pickup_request_id: 6,
  customer_name: 'Khách Đã Chỉ Định',
  phone: '0988000222',
  seat_codes: ['A4'],
  trip_id: 1,
  trip_name: 'Trạm A - Trạm D',
  depart_date: TODAY,
  depart_time: '07:30:00',
  unit_price: 150000,
  sold_at: `${TODAY}T01:00:00Z`,
};

function data(o: { sess?: unknown; status?: 'open' | 'reopened'; segmented?: boolean; fares?: boolean } = {}) {
  const trip = tripOf(o.status ?? 'open');
  const segmented = o.segmented ?? true;
  return {
    '/auth/session': o.sess ?? rootSession(),
    '/transship/rows': [waiting, assigned],
    '/transship/print-banner': null,
    '/transship/notices': [],
    '/transship/options': {
      drivers: [],
      vehicles: [],
      stations: STOPS.map((x) => ({ id: x.station_id, name: x.name })),
      driver_vehicles: [],
    },
    '/booking/stop-stations': [],
    '/booking/trips': [trip],
    '/booking/trips/1/seat-map': {
      trip,
      cols_per_row: 2,
      seats: segmented
        ? [seat('A1', 1, [[10, 0, 1]]), seat('A2', 2, [[11, 0, 2]]), seat('A3', 3, []), seat('A4', 4, [[20, 1, 3]])]
        : [{ ...seat('A1', 1, null), ticket_id: 10 }, seat('A2', 2, null), seat('A3', 3, null), { ...seat('A4', 4, null), ticket_id: 20 }],
      tickets: [],
      cancellations: [],
      from_stations: STOPS.slice(0, 3).map((x) => ({ id: x.station_id, name: x.name })),
      to_stations: STOPS.slice(1).map((x) => ({ id: x.station_id, name: x.name })),
      fares: o.fares === false ? [] : [{ from_station_id: 2, to_station_id: 4, price: 150000, double_seat_price: 0 }],
      route_stops: STOPS,
    },
  };
}
const onWrite = () => ({ status: 200, body: { ticket_id: 99, ticket_no: 'SGCD-0099' } });

async function openAssign(page: Page, name: string) {
  await page.getByRole('checkbox', { name: `Chọn ${name}` }).check();
  await page.getByRole('button', { name: 'Chỉ định', exact: true }).click();
  const dlg = page.getByRole('dialog', { name: 'Chỉ định xe rước' });
  await expect(dlg.getByRole('button', { name: /^Ghế A1/ })).toBeVisible();
  return dlg;
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(`${TODAY}T06:00:00`));
});

test('nối tuyến: ghế có vé chặng khác chọn được, ghế chồng chặng bị khóa; bán gửi đúng ghế', async ({ page }) => {
  const api = await mockApi(page, data(), { onWrite });
  await gotoReady(page, '/admin/quan-ly-van-tai/trung-chuyen');
  const dlg = await openAssign(page, 'Khách Chờ');

  await expect(dlg.getByText('Nối tuyến (trống B → D)')).toBeVisible();
  await expect(dlg.getByRole('button', { name: 'Ghế A1 nối tuyến — đã có vé A → B, còn trống B → D' })).toBeEnabled();
  await expect(dlg.getByRole('button', { name: 'Ghế A2 đã có khách (A → C)' })).toBeDisabled();
  await expect(dlg.getByRole('button', { name: 'Ghế A3', exact: true })).toBeEnabled();
  await expect(dlg.getByRole('button', { name: 'Ghế A4 đã có khách (B → D)' })).toBeDisabled();

  await dlg.getByRole('button', { name: /^Ghế A1/ }).click();
  await dlg.getByRole('button', { name: 'Bán vé' }).click();
  await page.getByRole('dialog', { name: 'Xác nhận thanh toán' }).getByRole('button', { name: 'Xác nhận & In vé' }).click();
  await expect
    .poll(() => api.writes.find((w) => w.path === '/transship/pickups/5/assign')?.body)
    .toMatchObject({
      trip_id: 1,
      seat_codes: ['A1'],
      unit_price: 150000,
      expect_ticket_id: null,
    });
});

test('seat-map dạng cũ (backend chưa nối tuyến): ghế đã có vé bị khóa như trước', async ({ page }) => {
  await mockApi(page, data({ segmented: false }));
  await gotoReady(page, '/admin/quan-ly-van-tai/trung-chuyen');
  const dlg = await openAssign(page, 'Khách Chờ');
  await expect(dlg.getByRole('button', { name: 'Ghế A1 đã có khách' })).toBeDisabled();
  await expect(dlg.getByRole('button', { name: 'Ghế A3', exact: true })).toBeEnabled();
  await expect(dlg.getByText(/^Nối tuyến/)).toHaveCount(0);
});

test('đổi chỉ định: ghế hiện tại của khách không bị khóa bởi chính vé của khách', async ({ page }) => {
  await mockApi(page, data());
  await gotoReady(page, '/admin/quan-ly-van-tai/trung-chuyen');
  const dlg = await openAssign(page, 'Khách Đã Chỉ Định');
  await expect(dlg.getByRole('heading', { name: 'Đổi chỉ định xe rước' })).toBeVisible();
  await expect(dlg.getByRole('button', { name: 'Ghế A4', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(dlg.getByRole('button', { name: /^Ghế A1 nối tuyến/ })).toBeEnabled();
});

test('phơi Re-open, chỉ có sell_ticket: chỉ định lần đầu được (ô giá chỉ đọc); đổi chỉ định vé đã bán bị chặn trước, không gửi request', async ({ page }) => {
  const api = await mockApi(page, data({ sess: session('pv', ['view_transship', 'sell_ticket']), status: 'reopened' }), { onWrite });
  await gotoReady(page, '/admin/quan-ly-van-tai/trung-chuyen');

  let dlg = await openAssign(page, 'Khách Chờ');
  await expect(dlg.getByRole('textbox', { name: 'Giá vé 1 ghế (nghìn đồng)' })).toHaveAttribute('readonly', '');
  await expect(dlg.getByRole('status').filter({ hasText: 'edit_after_departure' })).toHaveCount(0);
  await dlg.getByRole('button', { name: 'Đóng' }).last().click();
  await page.getByRole('checkbox', { name: 'Chọn Khách Chờ' }).uncheck();

  dlg = await openAssign(page, 'Khách Đã Chỉ Định');
  await expect(dlg.getByRole('status').filter({ hasText: 'cần quyền sửa vé sau khởi hành (edit_after_departure)' })).toBeVisible();
  await dlg.getByRole('button', { name: 'Bán vé' }).click();
  await expect(page.getByRole('dialog', { name: 'Xác nhận thanh toán' })).toHaveCount(0);
  expect(api.writes.filter((w) => w.path.startsWith('/transship/pickups/'))).toHaveLength(0);
});

test('giá 0đ không có change_price: báo trước và không cho bán', async ({ page }) => {
  const api = await mockApi(page, data({ sess: session('pv', ['view_transship', 'sell_ticket']), fares: false }), { onWrite });
  await gotoReady(page, '/admin/quan-ly-van-tai/trung-chuyen');
  const dlg = await openAssign(page, 'Khách Chờ');
  await dlg.getByRole('button', { name: 'Ghế A3', exact: true }).click();
  await dlg.getByRole('textbox', { name: 'Giá vé 1 ghế (nghìn đồng)' }).fill('0');
  await expect(dlg.getByRole('status').filter({ hasText: 'Giá vé 0đ cần quyền đổi giá (change_price).' })).toBeVisible();
  await dlg.getByRole('textbox', { name: 'Lý do giá 0đ' }).fill('khách quen');
  await dlg.getByRole('button', { name: 'Bán vé' }).click();
  await expect(page.getByRole('dialog', { name: 'Xác nhận thanh toán' })).toHaveCount(0);
  expect(api.writes.filter((w) => w.path.startsWith('/transship/pickups/'))).toHaveLength(0);
});
