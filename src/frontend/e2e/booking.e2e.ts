import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { gotoReady, mockApi } from './support/api';
import { rootSession, session, tripAdminData } from './support/fixtures';

/**
 * Khu Đặt vé (Plan/ERD_DatVe giai đoạn 1): route /dat-ve/* trong khung widgets/booking-layout, đặt vé tra giá theo cặp trạm (B5),
 * khoá nút theo quyền (B16), mở thẳng phơi / vé bằng ?trip=&date=&ticket=, tab Lịch sử (B34) + Ghế hủy + Đặt lại vé (B22, C21).
 * Dữ liệu tĩnh theo hợp đồng ở entities/ticket/api/ticketApi.ts; kiểm request ghi gửi đúng hình dạng.
 */

const TODAY = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);

const trip = (id: number, time: string, t: Record<string, unknown> = {}) => ({
  id,
  code: `PX0000${id}`,
  name: `Bến xe Miền Đông - Bến xe Long Xuyên`,
  depart_date: TODAY,
  depart_time: `${time}:00`,
  direction_id: 1,
  direction_label: 'Sài Gòn - An Giang',
  route_id: 1,
  route_label: 'Sài Gòn - Long Xuyên',
  vehicle_type_name: 'Giường nằm 34',
  vehicle_type_id: 1,
  from_station_id: 2,
  to_station_id: 5,
  board_station_ids: [2, 1],
  alight_station_ids: [5],
  plate: '67B-012.34',
  vehicle_id: 1, // phơi đã chỉ định xe — chưa có xe thì nút Bán vé bị khoá
  driver_name: 'Lê Văn Cường',
  helper_name: null,
  status: 'open',
  sell_locked: false,
  seat_total: 4,
  seat_booked: 1,
  ...t,
});

const seat = (code: string, order: number, ticketId: number | null = null) => ({
  seat_code: code,
  label: '',
  floor_type: 'down',
  is_hidden: false,
  sort_order: order,
  price: 280000,
  ticket_id: ticketId,
});

const ticket = {
  ticket_id: 10,
  ticket_no: 'SGCD-0010',
  status: 'hold',
  group_ticket_id: null,
  customer_name: 'Trần Thị Mai',
  phone: '0912345678',
  phone_extra: [],
  guest_type: 'Khách trạm',
  first_stop: 'Bến xe Miền Đông',
  last_stop: 'Bến xe Long Xuyên',
  from_station_id: 2,
  to_station_id: 5,
  pickup_address: null,
  dropoff_address: null,
  has_luggage: false,
  luggage_note: null,
  note: null,
  unit_price: 270000,
  is_double_seat: false,
  zero_price_reason: null,
  agent_id: null,
  agent_name: null,
  seat_codes: ['A1'],
  deposit_amount: 0,
  deposit_method: null,
  paid_amount: 0,
  total_amount: 270000,
  remaining_amount: 270000,
  booked_by_name: 'Nguyễn Thị Hoa',
  sold_by_name: null,
};

/** Vé giữ chỗ 2 ghế (A5, A6) — bán 1 ghế từ thanh nổi thì tách vé (B21). */
const ticket2 = {
  ...ticket,
  ticket_id: 11,
  ticket_no: 'SGCD-0011',
  customer_name: 'Phạm Quốc Bảo',
  phone: '0987654321',
  seat_codes: ['A5', 'A6'],
  total_amount: 540000,
  remaining_amount: 540000,
};

const seatMap = (t: ReturnType<typeof trip>) => ({
  trip: t,
  cols_per_row: 2,
  seats: [
    seat('A1', 1, t.id === 1 ? 10 : null),
    seat('A2', 2),
    seat('A3', 3),
    seat('A4', 4),
    seat('A5', 5, t.id === 1 ? 11 : null),
    seat('A6', 6, t.id === 1 ? 11 : null),
  ],
  tickets: t.id === 1 ? [ticket, ticket2] : [],
  // Ghế hủy của vé ĐÃ ĐẶT (prev_status = hold) → hiện ở "DANH SÁCH GHẾ HỦY (đặt lại được)" của sơ đồ ghế.
  cancellations:
    t.id === 1
      ? [
          {
            cancellation_id: 3,
            ticket_id: 9,
            ticket_no: 'SGCD-0009',
            seat_code: 'A9',
            prev_status: 'hold',
            unit_price: 280000,
            reason: 'Khách đổi ngày đi',
            cancelled_at: '2026-10-28T08:00:00Z',
            cancelled_by_name: 'Nguyễn Thị Hoa',
            customer_name: 'Lý Gia Hân',
            phone: '0966555444',
            guest_type: 'Khách trạm',
            first_stop: '508 Kinh Dương Vương',
            last_stop: 'Bến xe Long Xuyên',
            pickup_address: null,
            dropoff_address: null,
            note: null,
            refund_amount: 0,
          },
        ]
      : [],
  from_stations: [
    { id: 2, name: 'Bến xe Miền Đông' },
    { id: 1, name: '508 Kinh Dương Vương' },
  ],
  to_stations: [{ id: 5, name: 'Bến xe Long Xuyên' }],
  fares: [{ from_station_id: 2, to_station_id: 5, price: 270000, double_seat_price: 0 }],
  route_stops: [
    { station_id: 2, name: 'Bến xe Miền Đông', kind: 'start' },
    { station_id: 1, name: '508 Kinh Dương Vương', kind: 'pickup' },
    { station_id: 5, name: 'Bến xe Long Xuyên', kind: 'end' },
  ],
});

const historyRow = {
  ticket_id: 10,
  ticket_no: 'SGCD-0010',
  status: 'sold',
  trip_id: 1,
  trip_name: 'Bến xe Miền Đông - Bến xe Long Xuyên',
  route_label: 'Sài Gòn - Long Xuyên',
  depart_date: '2026-10-25',
  depart_time: '19:30:00',
  plate: '67B-012.34',
  vehicle_type_name: 'Giường nằm 34',
  driver_name: 'Lê Văn Cường',
  helper_name: null,
  customer_name: 'Trần Thị Mai',
  phone: '0912345678',
  phone_extra: [],
  guest_type: 'Trung chuyển',
  first_stop: 'Bến xe Miền Đông',
  last_stop: 'Bến xe Long Xuyên',
  pickup_address: '88 Hậu Giang, Q6',
  dropoff_address: null,
  note: 'Khách quen',
  zero_price_reason: null,
  seat_codes: ['B2'],
  seat_count: 1,
  sub_seat_count: 0,
  total_amount: 320000,
  booked_by_name: 'Nguyễn Thị Hoa',
  booked_by_code: 'NV00002',
  booked_station_name: 'Bến xe Miền Đông',
  sold_by_name: 'Nguyễn Thị Hoa',
  sold_by_code: 'NV00002',
  acted_at: '2026-10-25T10:00:00Z',
};

function bookingData(sess: unknown = rootSession()) {
  const t1 = trip(1, '07:30');
  const t2 = trip(2, '21:00', { seat_booked: 0, plate: '', vehicle_id: null });
  return {
    '/auth/session': sess,
    '/booking/trips': [t1, t2],
    '/booking/trips/1/seat-map': seatMap(t1),
    '/booking/trips/2/seat-map': seatMap(t2),
    '/booking/agents': [],
    '/booking/settings': { require_phone: true, require_name: false },
    '/booking/history': { items: [historyRow], total: 1 },
    '/booking/history/cancellations': {
      items: [
        {
          cancellation_id: 3,
          ticket_no: 'SGCD-0009',
          prev_status: 'hold',
          trip_id: 1,
          trip_name: 'Bến xe Miền Đông - Bến xe Long Xuyên',
          route_label: 'Sài Gòn - Long Xuyên',
          depart_date: TODAY,
          depart_time: '07:30:00',
          customer_name: 'Lý Gia Hân',
          phone: '0966555444',
          guest_type: 'Khách trạm',
          first_stop: '508 Kinh Dương Vương',
          last_stop: 'Bến xe Long Xuyên',
          seat_code: 'A9',
          unit_price: 280000,
          reason: 'Khách đổi ngày đi',
          cancelled_by_name: 'Nguyễn Thị Hoa',
          cancelled_at: '2026-10-28T08:00:00Z',
        },
      ],
      total: 1,
    },
    '/booking/history/filters': {
      directions: [{ id: 1, label: 'Sài Gòn - An Giang' }],
      routes: [{ id: 1, label: 'Sài Gòn - Long Xuyên', direction_id: 1 }],
      staff: [{ id: 'u-hoa', code: 'NV00002', name: 'Nguyễn Thị Hoa' }],
      stations: [{ id: 2, name: 'Bến xe Miền Đông' }],
    },
  };
}

const onWrite = () => ({ status: 200, body: { ticket_id: 99, ticket_no: 'SGCD-0099' } });

// Danh sách phơi xếp phơi quá giờ chạy 2 tiếng xuống cuối (sortTripsForList) → cố định giờ trình duyệt ở 06:00 sáng hôm nay để phơi 07:30
// luôn là phơi đầu tiên (được tự chọn), bất kể chạy test lúc mấy giờ.
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(`${TODAY}T06:00:00`));
});

test('danh sách phơi: phơi quá giờ chạy 2 tiếng chưa khởi hành xuống cuối, phơi còn bán đầu tiên được tự chọn', async ({ page }) => {
  await page.clock.setFixedTime(new Date(`${TODAY}T10:00:00`)); // phơi 07:30 đã quá 2 tiếng 30 phút
  await mockApi(page, bookingData());
  await gotoReady(page, '/dat-ve');
  const list = page.getByRole('complementary', { name: 'Danh sách phơi xe' });
  await expect(list.getByText(/^(07:30|21:00)$/)).toHaveText(['21:00', '07:30']);
  await expect(page.getByRole('button', { name: 'Ghế A1 — trống' })).toBeVisible(); // sơ đồ phơi 21:00 (chưa có vé)
});

/** Thẻ ghế trống `code` → nút chân "ĐẶT VÉ". */
const bookSeat = (page: Page, code: string) =>
  page
    .getByRole('button', { name: `Ghế ${code} — trống` })
    .getByRole('button', { name: 'ĐẶT VÉ' })
    .click();

test.describe('Quản lý vé (/dat-ve)', () => {
  test('đặt vé ghế trống: giá tra theo cặp trạm khách chọn, gửi đúng trạm / ghế / giá', async ({ page }) => {
    const api = await mockApi(page, bookingData(), { onWrite });
    await gotoReady(page, '/dat-ve');
    await bookSeat(page, 'A2');
    const panel = page.getByRole('dialog', { name: /Đặt vé - Ghế A2/ });
    await expect(panel).toBeVisible();
    await panel.locator('#bkPhone').fill('0901234567');
    await panel.locator('#bkTo').fill('Bến xe Long Xuyên');
    // Trạm đi mặc định = trạm đi đầu tiên của phơi; cặp (2 → 5) có giá 270.000đ ở bảng giá.
    await expect(panel.locator('#bkPrice')).toHaveValue('270');
    await panel.getByRole('button', { name: 'Đặt vé' }).click();
    await expect(panel).toHaveCount(0);
    const w = api.writes.find((x) => x.method === 'POST' && x.path === '/booking/tickets');
    expect(w?.body).toMatchObject({
      trip_id: 1,
      seat_codes: ['A2'],
      phone: '0901234567',
      from_station_id: 2,
      to_station_id: 5,
      unit_price: 270000,
      rebook: false,
    });
  });

  test('luật trạm (15/11/2026): mọi trạm trên lộ trình nhận và trả khách — ghế trống đặt được Miền Đông → 508 (trạm nhận thêm làm trạm trả)', async ({
    page,
  }) => {
    // seat-map trả to_stations chỉ có Long Xuyên; lộ trình Miền Đông → 508 → Long Xuyên → frontend cho 508 làm trạm đến.
    const api = await mockApi(page, bookingData(), { onWrite });
    await gotoReady(page, '/dat-ve');
    await bookSeat(page, 'A2');
    const panel = page.getByRole('dialog', { name: /Đặt vé - Ghế A2/ });
    await panel.locator('#bkPhone').fill('0901234567');
    await panel.locator('#bkTo').fill('508 Kinh Dương Vương');
    await panel.locator('#bkPrice').fill('50');
    await panel.getByRole('button', { name: 'Đặt vé' }).click();
    await expect(panel).toHaveCount(0);
    expect(api.writes.find((x) => x.method === 'POST' && x.path === '/booking/tickets')?.body).toMatchObject({
      from_station_id: 2,
      to_station_id: 1,
      first_stop: 'Bến xe Miền Đông',
      last_stop: '508 Kinh Dương Vương',
    });
  });

  test('giữ ghế: ghế người khác đang chọn có nhãn và bị chặn; chọn ghế trống → POST /holds, bỏ chọn → DELETE /holds', async ({ page }) => {
    const data = bookingData();
    Object.assign(data['/booking/trips/1/seat-map'], { holds: [{ seat_code: 'A3', mine: false, by_name: 'Lan', expires_at: null }] });
    const api = await mockApi(page, data);
    await gotoReady(page, '/dat-ve');
    const held = page.getByRole('button', { name: 'Ghế A3 — Lan đang chọn' });
    await expect(held).toContainText('Lan đang chọn');
    await held.click({ position: { x: 12, y: 12 } });
    await expect(page.getByRole('status').filter({ hasText: 'Ghế A3 đang được Lan chọn' })).toBeVisible();
    expect(api.writes.filter((w) => w.path.endsWith('/holds'))).toHaveLength(0);

    await page.getByRole('button', { name: 'Ghế A2 — trống' }).click({ position: { x: 12, y: 12 } });
    await expect.poll(() => api.writes.find((w) => w.method === 'POST' && w.path === '/booking/trips/1/holds')?.body).toEqual({ seat_codes: ['A2'] });
    await page.keyboard.press('Escape');
    await expect.poll(() => api.writes.find((w) => w.method === 'DELETE' && w.path === '/booking/trips/1/holds')?.body).toEqual({ seat_codes: ['A2'] });
  });

  test('chỉ có book_ticket: panel không có Bán vé, thanh trên không có Phơi xe; gõ URL Phơi xe → 403', async ({ page }) => {
    await mockApi(page, bookingData(session('pv', ['book_ticket'])));
    await gotoReady(page, '/dat-ve');
    await expect(page.getByRole('link', { name: 'Lịch sử' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Phơi xe' })).toHaveCount(0);
    await bookSeat(page, 'A2');
    const panel = page.getByRole('dialog', { name: /Đặt vé - Ghế A2/ });
    await expect(panel.getByRole('button', { name: 'Đặt vé' })).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Bán vé' })).toHaveCount(0);
    await gotoReady(page, '/dat-ve/phoi-xe');
    await expect(page.getByText('Không có quyền truy cập')).toBeVisible();
  });

  test('?trip=&date=&ticket= (ô tìm khách, Lịch sử, nút Bán vé trên thẻ phơi) mở đúng phơi + vé rồi xoá tham số', async ({ page }) => {
    await mockApi(page, bookingData());
    await gotoReady(page, `/dat-ve?trip=1&date=${TODAY}&ticket=10`);
    await expect(page.getByRole('dialog', { name: /Sửa thông tin ghế - Ghế A1/ })).toBeVisible();
    await expect(page).toHaveURL(/\/dat-ve$/);
    await page.keyboard.press('Escape');
    await gotoReady(page, `/dat-ve?trip=2&date=${TODAY}`);
    await expect(page.getByRole('button', { name: /21:00/ }).first()).toHaveAttribute('aria-pressed', 'true');
  });

  test('mọi thẻ ghế trên sơ đồ cao bằng nhau (cả hai tầng), kể cả khi có thẻ thêm dòng', async ({ page }) => {
    await mockApi(page, bookingData());
    await gotoReady(page, '/dat-ve');
    const heights = await page.locator('[data-seat-card]').evaluateAll((els) => els.map((e) => (e as HTMLElement).offsetHeight));
    expect(heights.length).toBeGreaterThan(1);
    expect(new Set(heights).size).toBe(1);
  });

  test('?focus= (mã ghế ở trang Trung chuyển) mở đúng phơi, đánh dấu ghế của vé, KHÔNG mở panel; bấm ghế thì bỏ đánh dấu', async ({ page }) => {
    await mockApi(page, bookingData());
    await gotoReady(page, `/dat-ve?trip=1&date=${TODAY}&focus=10`);
    const a1 = page.getByRole('button', { name: /^Ghế A1 — Trần Thị Mai/ });
    await expect(a1).toHaveAttribute('data-focus', 'true');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).toHaveURL(/\/dat-ve$/);
    await page.getByRole('button', { name: 'Ghế A2 — trống' }).click();
    await expect(a1).not.toHaveAttribute('data-focus', 'true');
  });

  test('thanh thao tác ghế chỉ ở tab Sơ đồ ghế: sang tab khác của cùng phơi thì bỏ lượt chọn, quay lại không còn thanh', async ({ page }) => {
    await mockApi(page, bookingData());
    await gotoReady(page, '/dat-ve');
    const bar = page.getByRole('region', { name: 'Thao tác ghế đã chọn' });
    await page.getByRole('button', { name: /^Ghế A1 — Trần Thị Mai/ }).click();
    await expect(bar).toBeVisible();
    await page.getByRole('tab', { name: /Hành khách/ }).click();
    await expect(bar).toHaveCount(0);
    await page.getByRole('tab', { name: /Sơ đồ ghế/ }).click();
    await expect(bar).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Ghế A1 — Trần Thị Mai/ })).toHaveAttribute('aria-pressed', 'false');
  });
});

test.describe('Bán / hủy / chuyển ghế (/dat-ve)', () => {
  test('bán vé đang giữ chỗ: chọn phương thức → gửi sell kèm thông tin vé, mở tờ vé in 80mm', async ({ page }) => {
    const api = await mockApi(page, bookingData(), { onWrite });
    await gotoReady(page, `/dat-ve?trip=1&date=${TODAY}&ticket=10`);
    const panel = page.getByRole('dialog', { name: /Sửa thông tin ghế - Ghế A1/ });
    await panel.getByRole('button', { name: 'Bán vé' }).click();
    const pay = page.getByRole('dialog', { name: 'Xác nhận thanh toán' });
    await pay.getByText('Chuyển khoản').click();
    const popup = page.waitForEvent('popup');
    await pay.getByRole('button', { name: 'Xác nhận & In vé' }).click();
    const ticketWin = await popup;
    await expect(ticketWin.getByText('VÉ XE KHÁCH')).toBeVisible();
    await expect(ticketWin.getByText('SỐ GHẾ: A1')).toBeVisible();
    await expect(ticketWin.getByText('Chuyển khoản')).toBeVisible();
    // SĐT trên vé in che 4 số giữa (maskPhoneForPrint của bản cũ).
    await expect(ticketWin.getByText('091****678')).toBeVisible();
    const w = api.writes.find((x) => x.method === 'POST' && x.path === '/booking/tickets/10/sell');
    expect(w?.body).toMatchObject({ seat_codes: ['A1'], payment_method: 'Chuyển khoản', edit: { customer_name: 'Trần Thị Mai', unit_price: 270000 } });
  });

  test('hủy ghế: nút Hủy trên thẻ ghế (rê chuột) → bắt buộc lý do → gửi cancel-seats', async ({ page }) => {
    const api = await mockApi(page, bookingData(), { onWrite });
    await gotoReady(page, '/dat-ve');
    const card = page.getByRole('button', { name: /^Ghế A1 — Trần Thị Mai/ });
    await card.hover();
    await card.getByRole('button', { name: 'Hủy', exact: true }).click();
    const dlg = page.getByRole('dialog', { name: /Hủy vé — Ghế A1/ });
    await dlg.getByRole('button', { name: 'Xác nhận hủy' }).click();
    expect(api.writes).toHaveLength(0);
    await dlg.locator('#cancelReason').fill('Khách báo hủy');
    await dlg.getByRole('button', { name: 'Xác nhận hủy' }).click();
    await expect(dlg).toHaveCount(0);
    const w = api.writes.find((x) => x.method === 'POST' && x.path === '/booking/trips/1/cancel-seats');
    expect(w?.body).toMatchObject({ seat_codes: ['A1'], reason: 'Khách báo hủy' });
  });

  for (const [name, perms, canCancel] of [
    ['chỉ có Bán vé', ['sell_ticket'], false],
    ['có thêm quyền Hủy vé đã bán', ['sell_ticket', 'cancel_sold_ticket'], true],
  ] as const) {
    test(`hủy vé đã bán — người ${name}: nút Hủy ${canCancel ? 'hiện' : 'ẩn'} (thẻ ghế và thanh nổi), vẫn chuyển ghế được`, async ({ page }) => {
      const data = bookingData(session('pv', [...perms]));
      (data['/booking/trips/1/seat-map'] as { tickets: unknown[] }).tickets = [{ ...ticket, status: 'sold', paid_amount: 270000, remaining_amount: 0 }];
      await mockApi(page, data);
      await gotoReady(page, '/dat-ve');
      const card = page.getByRole('button', { name: /^Ghế A1 — Trần Thị Mai/ });
      await card.hover();
      await expect(card.getByRole('button', { name: 'Hủy', exact: true })).toHaveCount(canCancel ? 1 : 0);
      await card.click();
      const bar = page.getByRole('region', { name: 'Thao tác ghế đã chọn' });
      await expect(bar.getByRole('button', { name: 'Chuyển ghế' })).toBeVisible();
      await expect(bar.getByRole('button', { name: 'Hủy vé', exact: true })).toHaveCount(canCancel ? 1 : 0);
    });
  }

  test('hủy vé đặt có cọc: người chỉ có Đặt vé vẫn nhập được số tiền hoàn và gửi kèm refund', async ({ page }) => {
    const data = bookingData(session('cc', ['book_ticket']));
    (data['/booking/trips/1/seat-map'] as { tickets: unknown[] }).tickets = [{ ...ticket, deposit_amount: 100000, paid_amount: 100000, remaining_amount: 170000 }];
    const api = await mockApi(page, data, { onWrite });
    await gotoReady(page, '/dat-ve');
    const card = page.getByRole('button', { name: /^Ghế A1 — Trần Thị Mai/ });
    await card.hover();
    await card.getByRole('button', { name: 'Hủy', exact: true }).click();
    const dlg = page.getByRole('dialog', { name: /Hủy vé — Ghế A1/ });
    await expect(dlg.locator('#refundAmount')).toBeVisible();
    await dlg.locator('#cancelReason').fill('Khách báo hủy');
    await dlg.getByRole('button', { name: 'Xác nhận hủy' }).click();
    await expect(dlg).toHaveCount(0);
    const w = api.writes.find((x) => x.path === '/booking/trips/1/cancel-seats');
    expect(w?.body).toMatchObject({ seat_codes: ['A1'], refund: { amount: 100000 } });
  });

  for (const [name, perms, canRestore] of [
    ['không có quyền Hủy vé đã bán', ['book_ticket', 'sell_ticket'], false],
    ['có quyền Hủy vé đã bán', ['book_ticket', 'sell_ticket', 'cancel_sold_ticket'], true],
  ] as const) {
    test(`đặt lại ghế hủy của vé đã bán — người ${name}: ${canRestore ? 'có' : 'không có'} nút đặt lại, vé đặt vẫn đặt lại được`, async ({ page }) => {
      const data = bookingData(session('pv', [...perms]));
      const map = data['/booking/trips/1/seat-map'] as { cancellations: Record<string, unknown>[] };
      map.cancellations.push({ ...map.cancellations[0], cancellation_id: 4, ticket_no: 'SGCD-0008', seat_code: 'B7', prev_status: 'sold', customer_name: 'Võ Minh Đã Bán' });
      await mockApi(page, data);
      await gotoReady(page, '/dat-ve');
      await expect(page.getByRole('button', { name: /Lý Gia Hân/ })).toBeVisible();
      await expect(page.getByRole('button', { name: /Võ Minh Đã Bán/ })).toHaveCount(canRestore ? 1 : 0);
      await page.getByRole('tab', { name: /Ghế hủy/ }).click();
      const row = page.locator('tr', { hasText: 'Võ Minh Đã Bán' });
      await expect(row.getByRole('button', { name: 'Đặt lại' })).toHaveCount(canRestore ? 1 : 0);
      await expect(page.locator('tr', { hasText: 'Lý Gia Hân' }).getByRole('button', { name: 'Đặt lại' })).toHaveCount(1);
    });
  }

  test('tab Ghế hủy của phơi: cột Loại vé phân biệt đã bán / đã đặt, lọc theo loại vé', async ({ page }) => {
    const data = bookingData();
    const map = data['/booking/trips/1/seat-map'] as { cancellations: Record<string, unknown>[] };
    map.cancellations.push({ ...map.cancellations[0], cancellation_id: 4, ticket_no: 'SGCD-0008', seat_code: 'B7', prev_status: 'sold', customer_name: 'Võ Minh Đã Bán', first_stop: 'Bến xe Miền Đông' });
    await mockApi(page, data);
    await gotoReady(page, '/dat-ve');
    await expect(page.getByRole('button', { name: /Lý Gia Hân/ }).getByText('Đã đặt')).toBeVisible();
    await page.getByRole('tab', { name: /Ghế hủy/ }).click();
    await expect(page.locator('tr', { hasText: 'Lý Gia Hân' })).toContainText('Đã đặt');
    await expect(page.locator('tr', { hasText: 'Võ Minh Đã Bán' })).toContainText('Đã bán');
    await page.getByLabel('Loại vé').selectOption({ label: 'Đã bán' });
    await expect(page.locator('tbody tr')).toHaveCount(1);
    await expect(page.locator('tbody tr')).toContainText('Võ Minh Đã Bán');
    await page.getByLabel('Loại vé').selectOption({ label: 'Đã đặt' });
    await expect(page.locator('tbody tr')).toHaveCount(1);
    await expect(page.locator('tbody tr')).toContainText('Lý Gia Hân');
    await page.getByRole('button', { name: 'Bỏ lọc' }).click();
    await expect(page.locator('tbody tr')).toHaveCount(2);
    await page.getByLabel('Trạm đi').selectOption({ label: 'Bến xe Miền Đông' });
    await expect(page.locator('tbody tr')).toHaveCount(1);
    await expect(page.locator('tbody tr')).toContainText('Võ Minh Đã Bán');
    await page.getByLabel('Trạm đến').selectOption({ label: 'Bến xe Long Xuyên' });
    await expect(page.locator('tbody tr')).toHaveCount(1);
  });

  test('chuyển ghế: chọn ghế có khách rồi ghế trống → thanh nổi "Chuyển ghế" → gửi transfer', async ({ page }) => {
    const api = await mockApi(page, bookingData(), { onWrite });
    await gotoReady(page, '/dat-ve');
    await page.getByRole('button', { name: /^Ghế A1 — Trần Thị Mai/ }).click();
    await page.getByRole('button', { name: 'Ghế A3 — trống' }).click();
    await page.getByRole('region', { name: 'Thao tác ghế đã chọn' }).getByRole('button', { name: 'Chuyển ghế' }).click();
    const dlg = page.getByRole('dialog', { name: 'Chuyển ghế' });
    await dlg.getByRole('button', { name: 'Xác nhận chuyển' }).click();
    await expect(dlg).toHaveCount(0);
    const w = api.writes.find((x) => x.method === 'POST' && x.path === '/booking/trips/1/transfer');
    expect(w?.body).toEqual({ seat_codes: ['A1'], to_trip_id: 1, to_seat_codes: ['A3'], scope: 'ticket' });
  });

  test('tab Phơi xe: trang Phơi xe Admin trong khung Đặt vé; nút Bán vé trên thẻ phơi mở sơ đồ ghế của đúng phơi', async ({ page }) => {
    await mockApi(page, { ...tripAdminData(rootSession()), ...bookingData() });
    await gotoReady(page, '/dat-ve');
    await page.getByRole('link', { name: 'Phơi xe' }).click();
    await expect(page).toHaveURL(/\/dat-ve\/phoi-xe$/);
    const card = page.getByRole('button', { name: 'Phơi đang bán', exact: true });
    await card.getByRole('button', { name: 'Bán vé' }).click();
    await expect(page).toHaveURL(/\/dat-ve$/);
    await expect(page.getByRole('button', { name: /^Ghế A1 — Trần Thị Mai/ })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Quản lý vé' })).toHaveAttribute('aria-current', 'page');
  });
});

test.describe('Cọc / nhóm / đặt lại vé hủy / bán một phần / in danh sách (/dat-ve)', () => {
  const panelOf = (page: Page, seats: string) => page.getByRole('dialog', { name: new RegExp(`Đặt vé - Ghế ${seats}`) });
  const fillCustomer = async (panel: ReturnType<typeof panelOf>) => {
    await panel.locator('#bkPhone').fill('0901234567');
    await panel.locator('#bkTo').fill('Bến xe Long Xuyên');
    await expect(panel.locator('#bkPrice')).toHaveValue('270');
  };
  const bar = (page: Page) => page.getByRole('region', { name: 'Thao tác ghế đã chọn' });

  test('đặt cọc: cọc vượt tiền vé bị chặn; cọc hợp lệ gửi kèm số tiền + phương thức', async ({ page }) => {
    const api = await mockApi(page, bookingData(), { onWrite });
    await gotoReady(page, '/dat-ve');
    await bookSeat(page, 'A2');
    const panel = panelOf(page, 'A2');
    await fillCustomer(panel);
    // Ô "Đặt cọc" chỉ tick sau khi xác nhận số tiền ở modal → bấm (không dùng check()).
    await panel.getByLabel('Đặt cọc').click();
    const dep = page.getByRole('dialog', { name: 'Đặt cọc' });
    await dep.locator('#depAmount').fill('300'); // ô nhập theo nghìn: 300 = 300.000đ
    await dep.getByRole('button', { name: 'Xác nhận' }).click();
    await expect(dep).toContainText('Tiền cọc không được vượt tiền vé (270.000đ)');
    await dep.locator('#depAmount').fill('100');
    await dep.getByText('Chuyển khoản').click();
    await dep.getByRole('button', { name: 'Xác nhận' }).click();
    await expect(dep).toHaveCount(0);
    await expect(panel).toContainText('100.000đ (Chuyển khoản)');
    await expect(panel.getByLabel('Đặt cọc')).toBeChecked();
    await panel.getByRole('button', { name: 'Đặt vé' }).click();
    await expect(panel).toHaveCount(0);
    const w = api.writes.find((x) => x.method === 'POST' && x.path === '/booking/tickets');
    expect(w?.body).toMatchObject({ seat_codes: ['A2'], deposit: { amount: 100000, method: 'Chuyển khoản' } });
  });

  test('đặt vé nhóm: bấm 2 ghế trống → "Đặt vé nhóm (2 ghế)" → MỘT lần gọi, backend tạo mỗi ghế một vé, báo đủ mã vé', async ({ page }) => {
    const api = await mockApi(page, bookingData(), {
      onWrite: () => ({
        status: 200,
        body: {
          ticket_id: 98,
          ticket_no: 'SGCD-0098',
          tickets: [
            { ticket_id: 98, ticket_no: 'SGCD-0098', seat_codes: ['A2'] },
            { ticket_id: 99, ticket_no: 'SGCD-0099', seat_codes: ['A3'] },
          ],
        },
      }),
    });
    await gotoReady(page, '/dat-ve');
    await page.getByRole('button', { name: 'Ghế A2 — trống' }).click();
    await page.getByRole('button', { name: 'Ghế A3 — trống' }).click();
    await bar(page).getByRole('button', { name: 'Đặt vé nhóm (2 ghế)' }).click();
    const panel = panelOf(page, 'A2, A3');
    await fillCustomer(panel);
    await expect(panel).toContainText('Tổng 540.000đ cho 2 ghế');
    await panel.getByRole('button', { name: 'Đặt vé' }).click();
    await expect(panel).toHaveCount(0);
    const w = api.writes.find((x) => x.method === 'POST' && x.path === '/booking/tickets');
    expect(w?.body).toMatchObject({ seat_codes: ['A2', 'A3'], unit_price: 270000 });
    expect(api.writes.filter((x) => x.path.endsWith('/group-add'))).toHaveLength(0);
    await expect(page.getByText('Đã đặt 2 vé SGCD-0098, SGCD-0099')).toBeVisible();
  });

  test('đặt thêm cho nhóm: chọn ghế của 1 vé + ghế trống → xác nhận → group-add vào vé đó', async ({ page }) => {
    const api = await mockApi(page, bookingData(), { onWrite });
    await gotoReady(page, '/dat-ve');
    await page.getByRole('button', { name: /^Ghế A1 — Trần Thị Mai/ }).click();
    await page.getByRole('button', { name: 'Ghế A3 — trống' }).click();
    await bar(page).getByRole('button', { name: 'Đặt thêm cho nhóm' }).click();
    const dlg = page.getByRole('dialog', { name: 'Đặt thêm cho nhóm' });
    await expect(dlg).toContainText('SGCD-0010');
    await dlg.getByRole('button', { name: 'Đặt thêm' }).click();
    await expect(dlg).toHaveCount(0);
    expect(api.writes).toContainEqual({ method: 'POST', path: '/booking/tickets/10/group-add', body: { seat_codes: ['A3'] } });
  });

  test('đặt lại vé hủy từ sơ đồ ghế: chọn thẻ ghế hủy + 1 ghế trống → restore sang ghế đó', async ({ page }) => {
    const api = await mockApi(page, bookingData(), { onWrite });
    await gotoReady(page, '/dat-ve');
    const cancelled = page.getByRole('button', { name: /GHẾ ĐÃ HỦY/ });
    await expect(cancelled).toContainText('Lý Gia Hân');
    await cancelled.click();
    await page.getByRole('button', { name: 'Ghế A3 — trống' }).click();
    await expect(bar(page)).toContainText('Đặt lại vé hủy: ghế A9 — Lý Gia Hân (0966555444) → ghế A3');
    await bar(page).getByRole('button', { name: 'Đặt lại vé' }).click();
    const dlg = page.getByRole('dialog', { name: 'Đặt lại vé hủy' });
    await dlg.getByRole('button', { name: 'Đặt lại vé' }).click();
    await expect(dlg).toHaveCount(0);
    expect(api.writes).toContainEqual({ method: 'POST', path: '/booking/cancellations/3/restore', body: { to_trip_id: 1, to_seat_code: 'A3' } });
  });

  test('bấm 1 ghế của vé nhiều ghế → chọn cả nhóm; bấm lại → bỏ chọn cả nhóm', async ({ page }) => {
    await mockApi(page, bookingData());
    await gotoReady(page, '/dat-ve');
    const a5 = page.getByRole('button', { name: /^Ghế A5 — Phạm Quốc Bảo/ });
    await a5.click();
    await expect(bar(page)).toContainText('Ghế đã chọn: A5, A6');
    await expect(page.getByRole('button', { name: /^Ghế A6 — Phạm Quốc Bảo/ })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: /^Ghế A6 — Phạm Quốc Bảo/ }).click();
    await expect(bar(page)).toHaveCount(0);
  });

  test('Ctrl + bấm 1 trong 2 ghế của vé giữ chỗ → bán riêng ghế đó: báo tách vé mới, gửi sell đúng ghế, in 1 tờ vé', async ({ page }) => {
    const api = await mockApi(page, bookingData(), { onWrite });
    await gotoReady(page, '/dat-ve');
    await page.getByRole('button', { name: /^Ghế A5 — Phạm Quốc Bảo/ }).click({ modifiers: ['Control'] });
    await bar(page).getByRole('button', { name: 'Bán vé' }).click();
    const pay = page.getByRole('dialog', { name: 'Xác nhận thanh toán' });
    await expect(pay).toContainText('Vé SGCD-0011: ghế A5 (tách vé mới)');
    const popup = page.waitForEvent('popup');
    await pay.getByRole('button', { name: 'Xác nhận & In vé' }).click();
    const win = await popup;
    await expect(win.getByText('SỐ GHẾ: A5')).toBeVisible();
    await expect(win.getByText('SỐ GHẾ: A6')).toHaveCount(0);
    expect(api.writes).toContainEqual({
      method: 'POST',
      path: '/booking/tickets/11/sell',
      body: { seat_codes: ['A5'], payment_method: 'Tiền mặt', edit: null },
    });
  });

  test('nhóm lẫn vé đã bán + vé đang đặt: bấm 1 ghế chọn cả nhóm → "Bán vé" chỉ bán vé đang đặt, bỏ qua vé đã bán', async ({ page }) => {
    const data = bookingData();
    const map: { tickets: unknown[] } = data['/booking/trips/1/seat-map'];
    // Cùng nhóm 100: vé SGCD-0010 (A1) đã bán từ trước, vé SGCD-0011 (A5, A6) còn đang đặt.
    map.tickets = [
      { ...ticket, status: 'sold', group_ticket_id: 100, paid_amount: 270000, remaining_amount: 0 },
      { ...ticket2, group_ticket_id: 100 },
    ];
    const api = await mockApi(page, data, { onWrite });
    await gotoReady(page, '/dat-ve');
    await page.getByRole('button', { name: /^Ghế A5 — Phạm Quốc Bảo/ }).click();
    await expect(bar(page)).toContainText('A1, A5, A6');
    await bar(page).getByRole('button', { name: 'Bán vé', exact: true }).click();
    const pay = page.getByRole('dialog', { name: 'Xác nhận thanh toán' });
    await expect(pay).toContainText('Vé SGCD-0011: ghế A5, A6');
    await expect(pay).not.toContainText('SGCD-0010');
    const popup = page.waitForEvent('popup');
    await pay.getByRole('button', { name: 'Xác nhận & In vé' }).click();
    const win = await popup;
    await expect(win.getByText('SỐ GHẾ: A5')).toBeVisible();
    await expect(win.getByText('SỐ GHẾ: A1')).toHaveCount(0);
    expect(api.writes.filter((w) => w.path.endsWith('/sell'))).toEqual([
      { method: 'POST', path: '/booking/tickets/11/sell', body: { seat_codes: ['A5', 'A6'], payment_method: 'Tiền mặt', edit: null } },
    ]);
  });

  test('tab Hành khách: cột Loại khách phân biệt khách trạm / trung chuyển, lọc theo loại khách', async ({ page }) => {
    const data = bookingData();
    const map = data['/booking/trips/1/seat-map'] as { tickets: Record<string, unknown>[] };
    map.tickets = [ticket, { ...ticket2, guest_type: 'Trung chuyển', pickup_address: '12 Lê Lợi' }];
    await mockApi(page, data);
    await gotoReady(page, '/dat-ve');
    await page.getByRole('tab', { name: /Hành khách/ }).click();
    await expect(page.locator('tr', { hasText: 'Trần Thị Mai' })).toContainText('Khách trạm');
    await expect(page.locator('tr', { hasText: 'Phạm Quốc Bảo' })).toContainText('Trung chuyển');
    await page.getByLabel('Loại khách').selectOption({ label: 'Trung chuyển' });
    await expect(page.locator('tbody tr')).toHaveCount(1);
    await expect(page.locator('tbody tr')).toContainText('Phạm Quốc Bảo');
    await page.getByRole('button', { name: 'Bỏ lọc' }).click();
    await expect(page.locator('tbody tr')).toHaveCount(2);
  });

  test('in danh sách hành khách: mở cửa sổ in có tiêu đề, dòng phơi và mỗi vé một dòng', async ({ page }) => {
    await mockApi(page, bookingData());
    await gotoReady(page, '/dat-ve');
    await page.getByRole('tab', { name: /Hành khách/ }).click();
    const popup = page.waitForEvent('popup');
    await page.getByRole('button', { name: 'In danh sách' }).click();
    const win = await popup;
    await expect(win.getByRole('heading', { name: 'Danh sách hành khách' })).toBeVisible();
    await expect(win.getByText(/^07:30 - Sài Gòn - Long Xuyên/)).toBeVisible();
    await expect(win.locator('tbody tr')).toHaveCount(2);
    await expect(win.locator('tbody tr', { hasText: 'Phạm Quốc Bảo' })).toContainText('A5, A6');
  });
});

test.describe('Lịch sử (/dat-ve/lich-su)', () => {
  test('mỗi nút một route, F5 giữ trang; cột Mã NV hiện mã nhân viên; lọc nhân viên gửi staff_id', async ({ page }) => {
    await mockApi(page, bookingData());
    await gotoReady(page, '/dat-ve');
    await page.getByRole('link', { name: 'Lịch sử' }).click();
    await expect(page).toHaveURL(/\/dat-ve\/lich-su$/);
    const row = page.locator('tr', { hasText: 'Trần Thị Mai' });
    await expect(row).toContainText('NV00002');
    await expect(row).toContainText('Đón: 88 Hậu Giang, Q6');
    await page.reload();
    await expect(page).toHaveURL(/\/dat-ve\/lich-su$/);
    await expect(page.locator('tr', { hasText: 'Trần Thị Mai' })).toBeVisible();
    const req = page.waitForRequest((r) => r.url().includes('/api/booking/history?') && r.url().includes('staff_id=u-hoa'));
    await page.getByLabel('Nhân viên').selectOption({ label: 'NV00002 - Nguyễn Thị Hoa' });
    await req;
  });

  test('nút Ghế hủy đổi sang danh sách ghế hủy mọi phơi; bấm lại thì về bảng lịch sử', async ({ page }) => {
    await mockApi(page, bookingData());
    await gotoReady(page, '/dat-ve/lich-su');
    await page.getByRole('button', { name: 'Ghế hủy' }).click();
    const row = page.locator('tr', { hasText: 'Lý Gia Hân' });
    await expect(row).toContainText('Khách đổi ngày đi');
    await expect(row).toContainText('A9');
    await page.getByRole('button', { name: 'Ghế hủy' }).click();
    await expect(page.locator('tr', { hasText: 'Trần Thị Mai' })).toBeVisible();
  });

  test('Ghế hủy: cột Loại vé hiện huy hiệu, bộ lọc Loại vé gửi kind', async ({ page }) => {
    await mockApi(page, bookingData());
    await gotoReady(page, '/dat-ve/lich-su');
    await page.getByRole('button', { name: 'Ghế hủy' }).click();
    await expect(page.locator('tr', { hasText: 'Lý Gia Hân' })).toContainText('Đã đặt');
    const req = page.waitForRequest((r) => r.url().includes('/api/booking/history/cancellations?') && r.url().includes('kind=sold'));
    await page.getByLabel('Loại vé').selectOption({ label: 'Đã bán' });
    await req;
  });

  test('Đặt lại vé: điền sẵn khách / chặng / điểm đón, không mang hành lý; chọn phơi + ghế → vé mới gửi rebook = true', async ({ page }) => {
    const api = await mockApi(page, bookingData(), { onWrite });
    await gotoReady(page, '/dat-ve/lich-su');
    await page.getByRole('button', { name: 'Đặt lại vé SGCD-0010' }).click();
    const dlg = page.getByRole('dialog', { name: 'Đặt lại vé' });
    await expect(dlg.locator('#rbName')).toHaveValue('Trần Thị Mai');
    await expect(dlg.locator('#rbPickup')).toHaveValue('88 Hậu Giang, Q6');
    await expect(dlg.getByRole('button', { name: 'Đặt vé' })).toBeDisabled();
    await dlg.getByRole('button', { name: /21:00/ }).click();
    await dlg.getByRole('button', { name: 'Ghế A2', exact: true }).click();
    await expect(dlg.locator('#rbPrice')).toHaveValue('270');
    await dlg.getByRole('button', { name: 'Đặt vé' }).click();
    await expect(dlg).toHaveCount(0);
    const w = api.writes.find((x) => x.method === 'POST' && x.path === '/booking/tickets');
    expect(w?.body).toMatchObject({
      trip_id: 2,
      seat_codes: ['A2'],
      customer_name: 'Trần Thị Mai',
      guest_type: 'Trung chuyển',
      pickup_address: '88 Hậu Giang, Q6',
      has_luggage: false,
      agent_id: null,
      unit_price: 270000,
      deposit: null,
      rebook: true,
    });
  });

  test('Đặt lại vé: dòng "Phơi đi được (n)" gọn; ghế người khác đang giữ bị khóa kèm tên; phơi chưa có xe thì không Bán vé được', async ({ page }) => {
    const data = bookingData();
    Object.assign(data['/booking/trips/2/seat-map'], { holds: [{ seat_code: 'A3', mine: false, by_name: 'Lan', expires_at: null }] });
    await mockApi(page, data, { onWrite });
    await gotoReady(page, '/dat-ve/lich-su');
    await page.getByRole('button', { name: 'Đặt lại vé SGCD-0010' }).click();
    const dlg = page.getByRole('dialog', { name: 'Đặt lại vé' });
    await expect(dlg.getByText(/^Phơi đi được \(\d+\)$/)).toBeVisible();
    await expect(dlg.getByText(/Phơi đi được:/)).toHaveCount(0);

    await dlg.getByRole('button', { name: /21:00/ }).click(); // phơi 21:00 chưa có xe
    await expect(dlg.getByRole('button', { name: 'Ghế A3 — Ghế đang được Lan chọn' })).toBeDisabled();
    await dlg.getByRole('button', { name: 'Ghế A2', exact: true }).click();
    const sell = dlg.getByRole('button', { name: 'Bán vé' });
    await expect(sell).toBeDisabled();
    await expect(sell).toHaveAttribute('title', 'Phơi chưa có xe — chỉ định xe trước khi bán vé');
    await expect(dlg.getByRole('button', { name: 'Đặt vé' })).toBeEnabled(); // đặt giữ chỗ vẫn được

    await dlg.getByRole('button', { name: /07:30/ }).click(); // phơi 07:30 đã có xe
    await dlg.getByRole('button', { name: 'Ghế A2', exact: true }).click();
    await expect(dlg.getByRole('button', { name: 'Bán vé' })).toBeEnabled();
  });

  test('Đặt lại vé: NỐI TUYẾN — ghế có vé chặng khác (không chồng chặng của khách) chọn được, ghế chồng chặng bị khóa', async ({ page }) => {
    const data = bookingData();
    // Khách đặt lại đi 508 Kinh Dương Vương → Long Xuyên (seq 1 → 2); A1 có vé Miền Đông → 508 (seq 0 → 1), A5 có vé Miền Đông → Long Xuyên.
    data['/booking/history'] = { items: [{ ...historyRow, first_stop: '508 Kinh Dương Vương' }], total: 1 };
    const segSeat = (code: string, order: number, tickets: Array<[number, number, number]>) => ({
      ...seat(code, order, tickets[0]?.[0] ?? null),
      tickets: tickets.map(([ticket_id, from_seq, to_seq]) => ({ ticket_id, from_seq, to_seq })),
    });
    Object.assign(data['/booking/trips/1/seat-map'], {
      seats: [
        segSeat('A1', 1, [[10, 0, 1]]),
        segSeat('A2', 2, []),
        segSeat('A3', 3, []),
        segSeat('A4', 4, []),
        segSeat('A5', 5, [[11, 0, 2]]),
        segSeat('A6', 6, [[11, 0, 2]]),
      ],
      fares: [
        { from_station_id: 2, to_station_id: 5, price: 270000, double_seat_price: 0 },
        { from_station_id: 1, to_station_id: 5, price: 250000, double_seat_price: 0 },
      ],
    });
    const api = await mockApi(page, data, { onWrite });
    await gotoReady(page, '/dat-ve/lich-su');
    await page.getByRole('button', { name: 'Đặt lại vé SGCD-0010' }).click();
    const dlg = page.getByRole('dialog', { name: 'Đặt lại vé' });
    await dlg.getByRole('button', { name: /07:30/ }).click();
    await expect(dlg.getByText('Nối tuyến (trống 508 Kinh Dương Vương → BX Long Xuyên)')).toBeVisible();
    const a1 = dlg.getByRole('button', {
      name: 'Ghế A1 — Nối tuyến — đã có vé BX Miền Đông → 508 Kinh Dương Vương, còn trống 508 Kinh Dương Vương → BX Long Xuyên',
    });
    await expect(a1).toBeEnabled();
    await expect(dlg.getByRole('button', { name: /^Ghế A5 — Ghế đã có khách/ })).toBeDisabled();
    await a1.click();
    await dlg.getByRole('button', { name: 'Đặt vé' }).click();
    await expect(dlg).toHaveCount(0);
    expect(api.writes.find((x) => x.method === 'POST' && x.path === '/booking/tickets')?.body).toMatchObject({
      trip_id: 1,
      seat_codes: ['A1'],
      from_station_id: 1,
      to_station_id: 5,
      rebook: true,
    });
  });
});

/** Điểm dừng gợi ý ở ô Địa điểm rước / Trung chuyển đến (ERD_DatVe C29): combobox tìm kiếm, lưu pickup_stop_id khi chọn, để trống khi gõ tay. */
test.describe('Điểm dừng gợi ý (C29)', () => {
  const STOPS = [
    { stop_station_id: 1, station_id: 2, name: 'Ngã tư Thủ Đức' },
    { stop_station_id: 2, station_id: 2, name: 'Bến xe Miền Đông (cổng 2)' },
    { stop_station_id: 3, station_id: 1, name: 'Ngã tư Bảy Hiền' },
  ];
  const open = async (page: Page, onWrite?: () => { status: number; body: unknown }) => {
    const api = await mockApi(
      page,
      { ...bookingData(), '/booking/stop-stations': STOPS },
      { onWrite: onWrite ?? (() => ({ status: 200, body: { ticket_id: 99, ticket_no: 'SGCD-0099' } })) },
    );
    await gotoReady(page, '/dat-ve');
    await bookSeat(page, 'A2');
    const panel = page.getByRole('dialog', { name: /Đặt vé - Ghế A2/ });
    await panel.locator('#bkType').selectOption('Rước đường');
    await panel.locator('#bkPhone').fill('0901234567');
    await panel.locator('#bkTo').fill('Bến xe Long Xuyên');
    return { api, panel };
  };
  const book = (api: Awaited<ReturnType<typeof mockApi>>) => api.writes.find((x) => x.method === 'POST' && x.path === '/booking/tickets')?.body;

  test('gợi ý đúng điểm dừng của Trạm đi; chọn thì gửi pickup_stop_id và tên điểm dừng', async ({ page }) => {
    const { api, panel } = await open(page);
    await panel.locator('#bkPickup').click();
    const list = page.getByRole('listbox');
    await expect(list.getByRole('option')).toHaveText(['Ngã tư Thủ Đức', 'Bến xe Miền Đông (cổng 2)']); // trạm đi = Bến xe Miền Đông (id 2): không có điểm dừng của trạm khác
    await panel.locator('#bkPickup').fill('thu duc'); // lọc không phân biệt dấu
    await expect(list.getByRole('option')).toHaveText(['Ngã tư Thủ Đức']);
    await list.getByRole('option', { name: 'Ngã tư Thủ Đức' }).click();
    await expect(panel.locator('#bkPickup')).toHaveValue('Ngã tư Thủ Đức');
    await panel.getByRole('button', { name: 'Đặt vé' }).click();
    await expect(panel).toHaveCount(0);
    expect(book(api)).toMatchObject({ guest_type: 'Rước đường', from_station_id: 2, pickup_address: 'Ngã tư Thủ Đức', pickup_stop_id: 1 });
  });

  test('gõ tay không khớp điểm dừng: vẫn đặt được, pickup_stop_id = null; không có gợi ý thì báo không tìm thấy', async ({ page }) => {
    const { api, panel } = await open(page);
    await panel.locator('#bkPickup').fill('đối diện cây xăng');
    await expect(page.getByRole('listbox')).toContainText('Không tìm thấy địa điểm');
    await panel.getByRole('button', { name: 'Đặt vé' }).click();
    await expect(panel).toHaveCount(0);
    expect(book(api)).toMatchObject({ pickup_address: 'đối diện cây xăng', pickup_stop_id: null });
  });

  test('chọn điểm dừng của trạm khác (Trạm đi để trống) thì tự điền Trạm đi theo trạm gắn với điểm dừng; Esc chỉ đóng danh sách', async ({ page }) => {
    const { panel } = await open(page);
    await panel.locator('#bkFrom').fill('');
    await panel.locator('#bkPickup').click();
    await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(3); // chưa biết trạm đi: gợi ý tất cả
    await page.keyboard.press('Escape');
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await expect(panel).toBeVisible(); // Esc không đóng panel khi đang mở danh sách
    await panel.locator('#bkPickup').click();
    await page.getByRole('listbox').getByRole('option', { name: 'Ngã tư Bảy Hiền' }).click();
    await expect(panel.locator('#bkFrom')).toHaveValue('508 Kinh Dương Vương');
  });
});
