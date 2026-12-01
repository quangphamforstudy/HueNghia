import { expect, test } from '@playwright/test';
import { gotoReady, mockApi } from './support/api';
import { rootSession } from './support/fixtures';

/**
 * NỐI TUYẾN (BACKEND_TODO C13): một ghế bán cho nhiều vé theo chặng không chồng nhau. Phơi chạy Trạm A → B → C → D (seq 0..3).
 * Dữ liệu theo HỢP ĐỒNG MỚI của seat-map (mỗi ghế `tickets: [{ ticket_id, from_seq, to_seq }]`) — frontend tự bật giao diện nối tuyến;
 * dạng cũ (chỉ `ticket_id`) thì giữ nguyên như trước.
 */

const TODAY = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
const STOPS = [
  { station_id: 1, name: 'Trạm A', kind: 'start' },
  { station_id: 2, name: 'Trạm B', kind: 'pickup' },
  { station_id: 3, name: 'Trạm C', kind: 'pickup' },
  { station_id: 4, name: 'Trạm D', kind: 'end' },
];
const trip = {
  id: 1,
  code: 'PX00001',
  name: 'Trạm A - Trạm D',
  depart_date: TODAY,
  depart_time: '07:30:00',
  direction_id: 1,
  direction_label: 'A - D',
  route_id: 1,
  route_label: 'A - D',
  vehicle_type_name: 'Giường nằm 34',
  vehicle_type_id: 1,
  from_station_id: 1,
  to_station_id: 4,
  board_station_ids: [1, 2, 3],
  alight_station_ids: [2, 3, 4],
  plate: '67B-012.34',
  vehicle_id: 1,
  driver_name: 'Lê Văn Cường',
  helper_name: null,
  status: 'open',
  sell_locked: false,
  seat_total: 4,
  seat_booked: 2,
};
const ticket = (id: number, name: string, from: number, to: number, status: 'hold' | 'sold' = 'hold') => ({
  ticket_id: id,
  ticket_no: `SGCD-00${id}`,
  status,
  group_ticket_id: null,
  customer_name: name,
  phone: `09000000${id}`,
  phone_extra: [],
  guest_type: 'Khách trạm',
  first_stop: STOPS[from - 1].name,
  last_stop: STOPS[to - 1].name,
  from_station_id: from,
  to_station_id: to,
  pickup_address: null,
  dropoff_address: null,
  has_luggage: false,
  luggage_note: null,
  note: null,
  unit_price: 200000,
  is_double_seat: false,
  zero_price_reason: null,
  agent_id: null,
  agent_name: null,
  seat_codes: [] as string[],
  deposit_amount: 0,
  deposit_method: null,
  paid_amount: status === 'sold' ? 200000 : 0,
  total_amount: 200000,
  remaining_amount: status === 'sold' ? 0 : 200000,
  booked_by_name: 'Nguyễn Thị Hoa',
  sold_by_name: status === 'sold' ? 'Nguyễn Thị Hoa' : null,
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

/** `segmented` = backend đã hỗ trợ nối tuyến (ghế có tickets[]); false = dạng cũ. */
function data(segmented = true) {
  const t10 = { ...ticket(10, 'Trần Thị Mai', 1, 2), seat_codes: ['A1'] };
  const t11 = { ...ticket(11, 'Lê Văn Một', 1, 2), seat_codes: ['A2'] };
  const t12 = { ...ticket(12, 'Phạm Văn Hai', 2, 4, 'sold'), seat_codes: ['A2'] };
  return {
    '/auth/session': rootSession(),
    '/booking/trips': [trip],
    '/booking/trips/1/seat-map': {
      trip,
      cols_per_row: 2,
      seats: segmented
        ? [
            seat('A1', 1, [[10, 0, 1]]),
            seat('A2', 2, [
              [11, 0, 1],
              [12, 1, 3],
            ]),
            seat('A3', 3, []),
            seat('A4', 4, []),
          ]
        : [seat('A1', 1, null), seat('A2', 2, null), seat('A3', 3, null), seat('A4', 4, null)].map((x, i) => (i === 0 ? { ...x, ticket_id: 10 } : x)),
      tickets: segmented ? [t10, t11, t12] : [t10],
      cancellations: [],
      from_stations: STOPS.slice(0, 3).map((x) => ({ id: x.station_id, name: x.name })),
      to_stations: STOPS.slice(1).map((x) => ({ id: x.station_id, name: x.name })),
      fares: [
        { from_station_id: 2, to_station_id: 4, price: 150000, double_seat_price: 0 },
        { from_station_id: 2, to_station_id: 3, price: 100000, double_seat_price: 0 },
      ],
      route_stops: STOPS,
    },
    '/booking/agents': [],
    '/booking/settings': { require_phone: true, require_name: false },
    '/booking/history/filters': { directions: [], routes: [], staff: [], stations: [] },
  };
}
const onWrite = () => ({ status: 200, body: { ticket_id: 99, ticket_no: 'SGCD-0099' } });

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(`${TODAY}T06:00:00`));
});

test('thẻ ghế nối tuyến: mỗi chặng một dòng; "+ Nối tuyến" ở chặng trống → đặt vé đúng chặng, trạm khoá trong chặng trống', async ({ page }) => {
  const api = await mockApi(page, data(), { onWrite });
  await gotoReady(page, '/dat-ve');
  // Thẻ ghế thường hiện vé đầu (A → B); khối "Nối tuyến" ở cuối thẻ liệt kê chặng còn lại (tên trạm rút gọn: "Trạm A" → "A").
  await expect(page.getByRole('button', { name: /^Ghế A1 — Trần Thị Mai/ })).toBeVisible();
  const a1 = page.getByRole('group', { name: 'Nối tuyến ghế A1' });
  await expect(a1).toContainText('Nối tuyến · 1 vé');
  await expect(a1).toContainText('B → D');
  await expect(a1).toContainText('Trống');
  // Ghế trống hẳn / vé cả tuyến vẫn là thẻ ghế thường.
  await expect(page.getByRole('button', { name: 'Ghế A3 — trống' })).toBeVisible();

  await a1.getByRole('button', { name: '+ Nối tuyến' }).click();
  const panel = page.getByRole('dialog', { name: /Nối tuyến - Ghế A1/ });
  await expect(panel).toContainText('Chặng trống: Trạm B → Trạm D');
  await expect(panel.locator('#bkFrom')).toHaveValue('Trạm B');
  // Trạm đi điền sẵn vẫn mở ra ĐỦ các trạm đi trong chặng (B, C) để đổi — không bị lọc còn mỗi "Trạm B".
  await panel.locator('#bkFrom').click();
  await expect(page.getByRole('option', { name: 'Trạm C' })).toBeVisible();
  await expect(page.getByRole('option', { name: 'Trạm A' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  // Trạm đến chỉ gợi ý trong chặng trống (C, D) — không có B.
  await panel.locator('#bkTo').click();
  await expect(page.getByRole('option', { name: 'Trạm D' })).toBeVisible();
  await expect(page.getByRole('option', { name: 'Trạm B', exact: true })).toHaveCount(0);
  await page.getByRole('option', { name: 'Trạm D' }).click();
  await panel.locator('#bkPhone').fill('0911222333');
  await expect(panel.locator('#bkPrice')).toHaveValue('150');
  await panel.getByRole('button', { name: 'Đặt vé' }).click();
  await expect(panel).toHaveCount(0);
  const w = api.writes.find((x) => x.method === 'POST' && x.path === '/booking/tickets');
  expect(w?.body).toMatchObject({ trip_id: 1, seat_codes: ['A1'], from_station_id: 2, to_station_id: 4, unit_price: 150000 });
});

test('ghế có 2 vé: hủy / chuyển ĐÚNG một vé (gửi kèm ticket_id), vé còn lại không đụng tới', async ({ page }) => {
  const api = await mockApi(page, data(), { onWrite });
  await gotoReady(page, '/dat-ve');
  // Thân thẻ = vé đầu (Lê Văn Một, A → B); khối cuối thẻ = vé thứ hai (Phạm Văn Hai, B → D).
  const a2card = page.getByRole('button', { name: /^Ghế A2 — Lê Văn Một/ });
  const a2 = page.getByRole('group', { name: 'Nối tuyến ghế A2' });
  await expect(a2).toContainText('Nối tuyến · 2 vé');
  await expect(a2).toContainText('Phạm Văn Hai');

  await a2.getByRole('button', { name: 'Hủy vé SGCD-0012' }).click();
  const dlg = page.getByRole('dialog', { name: /Hủy vé — Ghế A2/ });
  await expect(dlg).toContainText('SGCD-0012');
  await dlg.locator('#cancelReason').fill('Khách đổi chuyến');
  await dlg.getByRole('button', { name: 'Xác nhận hủy' }).click();
  await expect(dlg).toHaveCount(0);
  expect(api.writes.find((x) => x.path === '/booking/trips/1/cancel-seats')?.body).toMatchObject({ seat_codes: ['A2'], ticket_id: 12 });

  // Bấm thân thẻ ghế nối tuyến = chọn đúng vé đầu (SGCD-0011) để chuyển.
  await a2card.click({ position: { x: 12, y: 12 } });
  await page.getByRole('button', { name: 'Ghế A3 — trống' }).click({ position: { x: 12, y: 12 } });
  await page.getByRole('button', { name: 'Chuyển ghế' }).click();
  await page.getByRole('dialog', { name: 'Chuyển ghế' }).getByRole('button', { name: 'Xác nhận chuyển' }).click();
  await expect
    .poll(() => api.writes.find((x) => x.path === '/booking/trips/1/transfer')?.body)
    .toMatchObject({ seat_codes: ['A2'], to_trip_id: 1, to_seat_codes: ['A3'], ticket_id: 11 });
});

test('chặng trống kết thúc ở trạm nhận thêm khách (không có trong to_stations): vẫn chọn được trạm đến theo lộ trình', async ({ page }) => {
  const d = data();
  const sm = d['/booking/trips/1/seat-map'];
  // A1 chỉ có vé B → D (chặng A → B trống); Trạm B là trạm nhận thêm khách, KHÔNG nằm trong to_stations.
  sm.seats[0] = seat('A1', 1, [[12, 1, 3]]);
  sm.seats[1] = seat('A2', 2, []);
  sm.tickets = [{ ...ticket(12, 'Phạm Văn Hai', 2, 4, 'sold'), seat_codes: ['A1'] }];
  sm.to_stations = sm.to_stations.filter((x) => x.name !== 'Trạm B');
  const api = await mockApi(page, d, { onWrite });
  await gotoReady(page, '/dat-ve');
  await page.getByRole('group', { name: 'Nối tuyến ghế A1' }).getByRole('button', { name: '+ Nối tuyến' }).click();
  const panel = page.getByRole('dialog', { name: /Nối tuyến - Ghế A1/ });
  await expect(panel).toContainText('Chặng trống: Trạm A → Trạm B');
  await expect(panel.locator('#bkFrom')).toHaveValue('Trạm A');
  await panel.locator('#bkTo').click();
  await page.getByRole('option', { name: 'Trạm B' }).click();
  await expect(panel.locator('#bkTo')).toHaveValue('Trạm B');
  await panel.locator('#bkPhone').fill('0911222333');
  await panel.locator('#bkPrice').fill('100');
  await panel.getByRole('button', { name: 'Đặt vé' }).click();
  await expect(panel).toHaveCount(0);
  const w = api.writes.find((x) => x.method === 'POST' && x.path === '/booking/tickets');
  expect(w?.body).toMatchObject({ seat_codes: ['A1'], from_station_id: 1, to_station_id: 2 });
});

test('backend cũ (ghế chỉ có ticket_id): không có thẻ nối tuyến — vé A → B vẫn là thẻ ghế thường như trước', async ({ page }) => {
  await mockApi(page, data(false));
  await gotoReady(page, '/dat-ve');
  await expect(page.getByRole('button', { name: /^Ghế A1 — Trần Thị Mai/ })).toBeVisible();
  await expect(page.getByRole('group', { name: /Nối tuyến ghế/ })).toHaveCount(0);
  await expect(page.getByText('Nối tuyến — Ghế nhiều chặng')).toHaveCount(0);
});

/** Chuyển vé vào CHẶNG TRỐNG của ghế đã có vé (ghép nối tuyến): ghế A3 đã có vé 13 chặng `seg`; vé 10 ở A1 chặng A → B (seq 0..1). */
function transferData(seg: [number, number]) {
  const d = data();
  const m = d['/booking/trips/1/seat-map'] as { seats: Array<Record<string, unknown>>; tickets: Array<Record<string, unknown>> };
  m.tickets = [...m.tickets, { ...ticket(13, 'Khách Ba', seg[0] + 1, seg[1] + 1), seat_codes: ['A3'] }];
  m.seats = m.seats.map((x) => (x.seat_code === 'A3' ? seat('A3', 3, [[13, seg[0], seg[1]]]) : x));
  return d;
}

test('chuyển vé vào chặng trống của ghế đã có vé: hiện "Chuyển vào đây", gửi transfer đúng ghế đích', async ({ page }) => {
  const api = await mockApi(page, transferData([1, 3]), { onWrite }); // A3 đã có vé B → D, còn trống A → B; vé 10 đi A → B
  await gotoReady(page, '/dat-ve');
  const a3 = page.getByRole('group', { name: 'Nối tuyến ghế A3' });
  // Chưa chọn vé nào để chuyển → chưa có nút.
  await expect(a3.getByRole('button', { name: 'Chuyển vào đây' })).toHaveCount(0);
  await page.getByRole('button', { name: /^Ghế A1 — Trần Thị Mai/ }).click();
  const move = a3.getByRole('button', { name: 'Chuyển vào đây' });
  await expect(move).toBeVisible();
  await move.click();
  await expect(a3.getByRole('button', { name: /✓ Chuyển vào đây/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('region', { name: 'Thao tác ghế đã chọn' })).toContainText('Ghế đích: A3');
  await page.getByRole('region', { name: 'Thao tác ghế đã chọn' }).getByRole('button', { name: 'Chuyển ghế' }).click();
  const dlg = page.getByRole('dialog', { name: 'Chuyển ghế' });
  await expect(dlg).toContainText('Ghép nối tuyến vào ghế A3');
  await dlg.getByRole('button', { name: 'Xác nhận chuyển' }).click();
  await expect(dlg).toHaveCount(0);
  const w = api.writes.find((x) => x.method === 'POST' && x.path === '/booking/trips/1/transfer');
  expect(w?.body).toEqual({ seat_codes: ['A1'], to_trip_id: 1, to_seat_codes: ['A3'], scope: 'ticket' });
});

test('chuyển vé: ghế đích có vé CHỒNG chặng của vé chuyển thì không có nút "Chuyển vào đây"', async ({ page }) => {
  // A3 đã có vé A → B (trùng chặng của vé 10): chặng trống của A3 là B → D, không chứa A → B.
  await mockApi(page, transferData([0, 1]), { onWrite });
  await gotoReady(page, '/dat-ve');
  await page.getByRole('button', { name: /^Ghế A1 — Trần Thị Mai/ }).click();
  await expect(page.getByRole('group', { name: 'Nối tuyến ghế A3' }).getByRole('button', { name: 'Chuyển vào đây' })).toHaveCount(0);
});

test('chuyển vé vào chặng trống: bỏ chọn ghế đích bằng cách bấm lại', async ({ page }) => {
  await mockApi(page, transferData([1, 3]), { onWrite });
  await gotoReady(page, '/dat-ve');
  await page.getByRole('button', { name: /^Ghế A1 — Trần Thị Mai/ }).click();
  const a3 = page.getByRole('group', { name: 'Nối tuyến ghế A3' });
  await a3.getByRole('button', { name: 'Chuyển vào đây' }).click();
  await a3.getByRole('button', { name: /✓ Chuyển vào đây/ }).click();
  await expect(a3.getByRole('button', { name: 'Chuyển vào đây' })).toHaveAttribute('aria-pressed', 'false');
});
