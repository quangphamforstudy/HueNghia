import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { gotoReady, mockApi } from './support/api';
import { rootSession } from './support/fixtures';

/**
 * Màn Đặt vé > tab "Rước đường": cột ô chọn → thanh thao tác "In vé rước đường" (mỗi khách một tờ, y mẫu vé trung chuyển, tên "VÉ RƯỚC
 * ĐƯỜNG"); "In danh sách" có chọn một phần thì chỉ in khách đã chọn, không chọn / chọn hết thì in cả danh sách. Cửa sổ in được giả lập
 * (ghi lại HTML) để kiểm nội dung.
 */

const TODAY = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
const trip = {
  id: 1,
  code: 'PX00001',
  name: 'Bến xe Miền Đông - Bến xe Long Xuyên',
  depart_date: TODAY,
  depart_time: '07:30:00',
  direction_id: 1,
  direction_label: 'Sài Gòn - An Giang',
  route_id: 1,
  route_label: 'Sài Gòn - Long Xuyên',
  vehicle_type_name: 'Giường nằm 34',
  vehicle_type_id: 1,
  from_station_id: 2,
  to_station_id: 5,
  board_station_ids: [2],
  alight_station_ids: [5],
  plate: '67B-012.34',
  vehicle_id: 1,
  driver_name: 'Lê Văn Cường',
  helper_name: null,
  status: 'open',
  sell_locked: false,
  seat_total: 6,
  seat_booked: 5,
};
const ticket = (id: number, name: string, guest: string, seats: string[], pickup: string | null) => ({
  ticket_id: id,
  ticket_no: `SGCD-00${id}`,
  status: 'sold',
  group_ticket_id: null,
  customer_name: name,
  phone: `09000000${id}`,
  phone_extra: [],
  guest_type: guest,
  first_stop: 'Bến xe Miền Đông',
  last_stop: 'Bến xe Long Xuyên',
  from_station_id: 2,
  to_station_id: 5,
  pickup_address: pickup,
  dropoff_address: null,
  has_luggage: false,
  luggage_note: null,
  note: null,
  unit_price: 250000,
  is_double_seat: false,
  zero_price_reason: null,
  agent_id: null,
  agent_name: null,
  seat_codes: seats,
  deposit_amount: 0,
  deposit_method: null,
  paid_amount: 250000 * seats.length,
  total_amount: 250000 * seats.length,
  remaining_amount: 0,
  booked_by_name: 'Nguyễn Thị Hoa',
  sold_by_name: 'Nguyễn Thị Hoa',
});
const seat = (code: string, order: number, ticketId: number | null) => ({
  seat_code: code,
  label: '',
  floor_type: 'down',
  is_hidden: false,
  sort_order: order,
  price: 250000,
  ticket_id: ticketId,
});
const data = {
  '/auth/session': rootSession(),
  '/booking/trips': [trip],
  '/booking/trips/1/seat-map': {
    trip,
    cols_per_row: 2,
    seats: [seat('A1', 1, 11), seat('A2', 2, 12), seat('A3', 3, 12), seat('A4', 4, 13), seat('A5', 5, 14), seat('A6', 6, null)],
    tickets: [
      ticket(11, 'Khách Rước Một', 'Rước đường', ['A1'], 'Ngã ba Lộ Tẻ'),
      ticket(12, 'Khách Rước Hai', 'Rước đường', ['A2', 'A3'], 'Cầu Vàm Cống'),
      ticket(13, 'Khách Rước Ba', 'Rước đường', ['A4'], 'Chợ Thốt Nốt'),
      ticket(14, 'Khách Trạm', 'Khách trạm', ['A5'], null),
    ],
    cancellations: [],
    from_stations: [{ id: 2, name: 'Bến xe Miền Đông' }],
    to_stations: [{ id: 5, name: 'Bến xe Long Xuyên' }],
    fares: [{ from_station_id: 2, to_station_id: 5, price: 250000, double_seat_price: 0 }],
    route_stops: [
      { station_id: 2, name: 'Bến xe Miền Đông', kind: 'start' },
      { station_id: 5, name: 'Bến xe Long Xuyên', kind: 'end' },
    ],
  },
  '/booking/agents': [],
  '/booking/settings': { require_phone: true, require_name: false },
  '/booking/history/filters': { directions: [], routes: [], staff: [], stations: [] },
};

/** Giả lập window.open: ghi HTML mỗi lần mở cửa sổ in vào window.__prints. */
async function stubPrint(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __prints: string[] };
    w.__prints = [];
    window.open = (() => {
      let html = '';
      w.__prints.push('');
      const i = w.__prints.length - 1;
      return {
        document: { write: (h: string) => ((html += h), (w.__prints[i] = html)), close: () => undefined },
        focus: () => undefined,
        print: () => undefined,
        close: () => undefined,
        addEventListener: () => undefined,
        onload: null,
      };
    }) as unknown as typeof window.open;
  });
}
const prints = (page: Page) => page.evaluate(() => (window as unknown as { __prints: string[] }).__prints);

async function openRoadside(page: Page) {
  await stubPrint(page);
  await mockApi(page, data);
  await gotoReady(page, `/dat-ve?trip=1&date=${TODAY}`);
  await page.getByRole('tab', { name: /^Rước đường/ }).click();
  await expect(page.getByRole('row', { name: /Khách Rước Ba/ })).toBeVisible();
}

test('chọn khách → thanh thao tác; In vé rước đường in đúng các khách đã chọn, mỗi khách một tờ, mẫu vé trung chuyển tên "VÉ RƯỚC ĐƯỜNG"', async ({ page }) => {
  await openRoadside(page);
  const bar = page.getByRole('region', { name: 'Thao tác khách rước đường đã chọn' });
  await expect(bar).toHaveCount(0);

  await page.getByRole('checkbox', { name: 'Chọn Khách Rước Một' }).check();
  await page.getByRole('checkbox', { name: 'Chọn Khách Rước Hai' }).check();
  await expect(bar).toContainText('Đã chọn 2 khách (3 ghế)');
  // Bấm ô chọn không mở panel vé.
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await bar.getByRole('button', { name: 'In vé rước đường (2)' }).click();
  const [html] = await prints(page);
  expect(html.match(/VÉ RƯỚC ĐƯỜNG/g)).toHaveLength(2);
  expect(html).not.toContain('VÉ TRUNG CHUYỂN');
  expect(html).toContain('Khách Rước Một');
  expect(html).toContain('Khách Rước Hai');
  expect(html).not.toContain('Khách Rước Ba');
  expect(html).toContain('ĐÓN KHÁCH');
  expect(html).toContain('Cầu Vàm Cống');
  expect(html).toContain('2 khách'); // vé 2 ghế

  await bar.getByRole('button', { name: 'Bỏ chọn' }).click();
  await expect(bar).toHaveCount(0);
});

test('In danh sách: chọn một phần → chỉ in khách đã chọn; không chọn hoặc chọn hết → in cả danh sách', async ({ page }) => {
  await openRoadside(page);
  const printList = () => page.getByRole('button', { name: /^In danh sách/ }).click();

  await printList(); // không chọn
  await page.getByRole('checkbox', { name: 'Chọn Khách Rước Ba' }).check();
  await expect(page.getByRole('button', { name: 'In danh sách (1 khách đã chọn)' })).toBeVisible();
  await printList(); // chọn một phần
  await page.getByRole('checkbox', { name: 'Chọn tất cả khách trong trang' }).check();
  await expect(page.getByRole('button', { name: 'In danh sách', exact: true })).toBeVisible();
  await printList(); // chọn hết

  const [none, part, full] = await prints(page);
  for (const h of [none, full]) {
    expect(h).toContain('Danh sách khách rước đường');
    expect(h).toContain('Khách Rước Một');
    expect(h).toContain('Khách Rước Hai');
    expect(h).toContain('Khách Rước Ba');
    expect(h).not.toContain('Khách Trạm');
  }
  expect(part).toContain('đã chọn 1/3');
  expect(part).toContain('Khách Rước Ba');
  expect(part).not.toContain('Khách Rước Một');
  expect(part).not.toContain('Khách Rước Hai');
});
