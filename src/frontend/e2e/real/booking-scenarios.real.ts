import { expect, request as pwRequest, test } from '@playwright/test';
import type { Browser, Page } from '@playwright/test';
import { adminApi, login } from './support';

/**
 * Kịch bản Đặt vé trên giao diện thật (hai máy cùng lúc, đặt / bán / hủy / đặt lại / chuyển ghế, kiểm lỗi form, quyền hiển thị nút, tìm khách).
 * Chạy: `npx playwright test -c playwright.real.config.ts booking-scenarios --headed` (cần backend 8091 chạy trên DB test, SINGLE_DEVICE_LOGIN=off).
 * Mỗi test dùng ghế riêng trên một phơi tạo mới ở ngày xa; cuối cùng hủy hết vé + hủy phơi.
 */

type Api = Awaited<ReturnType<typeof adminApi>>;

/** Chỉ các trường của API thật mà kịch bản này đọc (không phải toàn bộ phản hồi của backend). */
interface SeatRow {
  seat_code: string;
  ticket_id: number | null;
  is_hidden: boolean;
  floor_type: string;
}
interface TicketRow {
  ticket_id: number;
  status: string;
  paid_amount: number;
}
interface CancellationRow {
  seat_code: string;
  prev_status: string | null;
}
interface SeatMapResponse {
  seats: SeatRow[];
  tickets: TicketRow[];
  cancellations: CancellationRow[];
}
interface DirectionRow {
  id: number;
  active: boolean;
  from_region_id: number;
  to_region_id: number;
}
interface RouteRow {
  id: number;
  direction_id: number;
  active: boolean;
}
interface StationRow {
  id: number;
  name: string;
  active: boolean;
  region_id: number;
}
interface VehicleTypeRow {
  id: number;
  scope: string;
  is_passenger: boolean;
  is_active: boolean;
  deleted_at: string | null;
  default_layout_id: number | null;
}
interface VehicleRow {
  id: number;
  is_active: boolean;
  vehicle_type_id: number;
}
const API = process.env.REAL_API ?? 'http://localhost:8091/api';
let admin: Api;
let trip: { id: number; depart_date: string };
let stFrom: { id: number; name: string };
let stTo: { id: number; name: string };
let seats: string[] = [];
const sfx = Date.now().toString().slice(-6);
let phoneN = 0;
const phone = () => `09${sfx}${String(++phoneN).padStart(2, '0')}`.slice(0, 10);
const users: Record<string, { username: string; password: string }> = {};

const seatBtn = (page: Page, code: string) => page.getByLabel(new RegExp(`^Ghế ${code}(?![A-Za-z0-9])`));
const waitLabel = async (page: Page, code: string, re: RegExp, ms = 6_000) => {
  const t0 = Date.now();
  await expect(seatBtn(page, code)).toHaveAttribute('aria-label', re, { timeout: ms });
  return Date.now() - t0;
};
const openTrip = async (page: Page) => {
  await page.goto(`/dat-ve?trip=${trip.id}&date=${trip.depart_date}`);
  await expect(seatBtn(page, seats[0])).toBeVisible({ timeout: 20_000 });
};
const newPage = async (browser: Browser, user = 'admin') => {
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => { window.print = () => undefined; }); // bán vé mở cửa sổ in: bỏ hộp thoại in của trình duyệt (kể cả ở cửa sổ in mới) để test không bị treo
  const page = await ctx.newPage();
  const u = users[user];
  await login(page, u?.username ?? 'admin', u?.password ?? 'Admin12345');
  await openTrip(page);
  return { ctx, page };
};
/** Chọn ghế trống → "Đặt vé" (thanh nổi) → điền form → bấm Đặt vé trong panel. Trả panel để kiểm tiếp. */
const bookViaUi = async (page: Page, codes: string[], o: { phone?: string; name?: string; price?: string } = {}) => {
  for (const c of codes) await seatBtn(page, c).click();
  await page.getByRole('button', { name: /^Đặt vé/ }).first().click();
  const dlg = page.getByRole('dialog', { name: /Đặt vé - Ghế/ });
  await expect(dlg).toBeVisible();
  await dlg.locator('#bkPhone').fill(o.phone ?? phone());
  await dlg.locator('#bkName').fill(o.name ?? 'Khách giao diện');
  if (!(await dlg.locator('#bkFrom').inputValue())) await dlg.locator('#bkFrom').fill(stFrom.name);
  if (!(await dlg.locator('#bkTo').inputValue())) await dlg.locator('#bkTo').fill(stTo.name);
  // Cặp trạm chưa có bảng giá thì ô giá trống (ô nhập theo nghìn: 250 = 250.000đ).
  if (o.price !== undefined) await dlg.locator('#bkPrice').fill(o.price);
  else if (!(await dlg.locator('#bkPrice').inputValue())) await dlg.locator('#bkPrice').fill('250');
  await dlg.getByRole('button', { name: /^Đặt vé$/ }).click();
  return dlg;
};
const seatMap = async (): Promise<SeatMapResponse> => (await admin.get(`booking/trips/${trip.id}/seat-map`)).json();
const apiSeat = async (code: string): Promise<SeatRow> => {
  const seat = (await seatMap()).seats.find((s) => s.seat_code === code);
  if (!seat) throw new Error(`Không thấy ghế ${code} trong sơ đồ phơi ${trip.id}`);
  return seat;
};
const info = (o: object = {}) => ({ customer_name: 'Khách API', phone: phone(), phone_extra: [], guest_type: 'Khách trạm', from_station_id: stFrom.id, to_station_id: stTo.id, first_stop: stFrom.name, last_stop: stTo.name, pickup_address: null, dropoff_address: null, has_luggage: false, luggage_note: null, note: null, agent_id: null, unit_price: 250000, is_double_seat: false, zero_price_reason: null, ...o });
const apiBook = async (code: string, o: object = {}, deposit: object | null = null) => (await admin.post('booking/tickets', { data: { trip_id: trip.id, seat_codes: [code], ...info(o), deposit, rebook: false } })).json();
const apiSell = async (code: string, o: object = {}) => (await admin.post('booking/tickets/sell', { data: { trip_id: trip.id, seat_codes: [code], ...info(o), payment_method: 'Tiền mặt', rebook: false } })).json();

test.beforeAll(async () => {
  admin = await adminApi();
  const j = async <T>(p: string): Promise<T> => (await admin.get(p)).json();
  const must = <T>(v: T | undefined, what: string): T => {
    if (v === undefined) throw new Error(`Backend thử nghiệm thiếu dữ liệu nền: ${what}`);
    return v;
  };
  const [dirs, routes, stations, types, vehicles] = await Promise.all([
    j<DirectionRow[]>('admin/directions'),
    j<RouteRow[]>('admin/routes'),
    j<StationRow[]>('admin/stations'),
    j<VehicleTypeRow[]>('admin/vehicle-types'),
    j<VehicleRow[]>('admin/vehicles'),
  ]);
  const dir = must(dirs.find((d) => d.active && routes.some((x) => x.direction_id === d.id && x.active)), 'hướng đang bật có tuyến đang bật');
  const route = must(routes.find((x) => x.direction_id === dir.id && x.active), 'tuyến đang bật của hướng đó');
  stFrom = must(stations.find((s) => s.active && s.region_id === dir.from_region_id), 'trạm đi đang bật');
  stTo = must(stations.find((s) => s.active && s.region_id === dir.to_region_id), 'trạm đến đang bật');
  const type = must(types.find((t) => t.scope === 'line' && t.is_passenger && t.is_active && !t.deleted_at && t.default_layout_id != null), 'loại xe tuyến có sơ đồ ghế mặc định');
  const veh = must(vehicles.find((v) => v.is_active && v.vehicle_type_id === type.id), 'xe đang bật của loại xe đó');
  const date = new Date(Date.now() + (700 + Math.floor(Math.random() * 600)) * 86_400_000).toISOString().slice(0, 10);
  trip = await (await admin.post('admin/trips', { data: { direction_id: dir.id, route_id: route.id, from_station_id: stFrom.id, to_station_id: stTo.id, depart_time: '06:00', vehicle_type_id: type.id, name: `Phơi UI ${sfx}`, note: null, pickup_station_ids: [], depart_date: date, vehicle_id: veh.id, driver_id: null, helper_id: null } })).json();
  seats = (await seatMap()).seats.filter((s) => !s.is_hidden && s.floor_type !== 'extra' && s.floor_type !== 'sub').map((s) => s.seat_code);
  const mk = async (tag: string, permissions: string[]) => {
    const et = await (await admin.post('admin/employee-types', { data: { name: `ui_${tag} ${sfx}`, requires_license: false, is_active: true, note: null, permissions, grantable_permissions: [] } })).json();
    const e = await (await admin.post('admin/employees', { data: { employee_type_id: et.id, full_name: `UI ${tag} ${sfx}`, phone_number: '0909000000', status_code: 'working', hired_date: '2026-01-01', station_ids: [stFrom.id], primary_station_id: stFrom.id, region_keys: [] } })).json();
    const username = `ui${tag}${sfx}`;
    await admin.post('admin/users', { data: { employee_id: e.id, username, password: 'Pass12345' } });
    const own = await pwRequest.newContext({ baseURL: API + '/' });
    await own.post('auth/login', { data: { username, password: 'Pass12345' } });
    await own.post('auth/change-password', { data: { current_password: 'Pass12345', new_password: 'Pass54321' } });
    await own.dispose();
    users[tag] = { username, password: 'Pass54321' };
  };
  await mk('view', ['view_tickets']);
  await mk('book', ['book_ticket', 'view_tickets']);
  await mk('sell', ['sell_ticket', 'book_ticket', 'view_tickets']);
  await mk('cancel', ['sell_ticket', 'book_ticket', 'view_tickets', 'cancel_sold_ticket']);
});

test.afterAll(async () => {
  const m = await seatMap();
  const live = [...new Set<string>(m.seats.filter((s) => s.ticket_id).map((s) => s.seat_code))];
  if (live.length) await admin.post(`booking/trips/${trip.id}/cancel-seats`, { data: { seat_codes: live, reason: 'dọn kịch bản UI' } });
  await admin.post(`admin/trips/${trip.id}/cancel`, { data: { cancel_reason_id: 4, cancel_note: 'dọn kịch bản UI' } });
});

test('U1 hai máy: A đặt vé trên giao diện → B thấy "đã đặt" trong ≤ 3 giây', async ({ browser }) => {
  test.setTimeout(120_000);
  const A = await newPage(browser);
  const B = await newPage(browser);
  const code = seats[0];
  await expect(seatBtn(B.page, code)).toHaveAttribute('aria-label', /trống/);
  await bookViaUi(A.page, [code], { name: 'Khách U1' });
  const t0 = Date.now();
  await expect(A.page.getByRole('dialog', { name: /Đặt vé - Ghế/ })).toBeHidden({ timeout: 15_000 });
  const ms = await waitLabel(B.page, code, /đã đặt/, 8_000);
  console.log(`U1: panel A đóng → B thấy "đã đặt" sau ${Date.now() - t0} ms (đợi riêng ${ms} ms)`);
  expect(Date.now() - t0).toBeLessThan(3_000);
  await B.page.screenshot({ path: 'test-results/bk-u1-B-thay-da-dat.png' });
  await A.ctx.close();
  await B.ctx.close();
});

test('U2 hai máy: A đang chọn ghế → B thấy "đang chọn" (≤ 3 giây); A bỏ chọn → trống lại', async ({ browser }) => {
  test.setTimeout(120_000);
  const A = await newPage(browser);
  const B = await newPage(browser, 'sell');
  const code = seats[1];
  await seatBtn(A.page, code).click();
  const ms = await waitLabel(B.page, code, /đang chọn/, 8_000);
  console.log(`U2: A chọn ghế → B thấy "đang chọn" sau ${ms} ms`);
  expect(ms).toBeLessThan(3_000);
  await B.page.screenshot({ path: 'test-results/bk-u2-B-thay-dang-chon.png' });
  await seatBtn(B.page, code).click();
  await expect(B.page.getByRole('button', { name: /^Đặt vé/ })).toHaveCount(0);
  await seatBtn(A.page, code).click();
  await waitLabel(B.page, code, /trống/, 8_000);
  await A.ctx.close();
  await B.ctx.close();
});

test('U3 form đặt vé: báo lỗi khi thiếu SĐT / SĐT sai / giá 0 thiếu lý do; không tạo vé', async ({ browser }) => {
  test.setTimeout(120_000);
  const { ctx, page } = await newPage(browser);
  const code = seats[2];
  await seatBtn(page, code).click();
  await page.getByRole('button', { name: /^Đặt vé/ }).first().click();
  const dlg = page.getByRole('dialog', { name: /Đặt vé - Ghế/ });
  await expect(dlg).toBeVisible();
  await dlg.getByRole('button', { name: /^Đặt vé$/ }).click();
  await expect(dlg).toBeVisible();
  await expect(dlg.getByText(/số điện thoại/i).first()).toBeVisible();
  await page.screenshot({ path: 'test-results/bk-u3-1-thieu-sdt.png' });
  await dlg.locator('#bkPhone').fill('12345');
  await dlg.getByRole('button', { name: /^Đặt vé$/ }).click();
  await expect(dlg.getByText(/không hợp lệ/i).first()).toBeVisible();
  await page.screenshot({ path: 'test-results/bk-u3-2-sdt-sai.png' });
  await dlg.locator('#bkPhone').fill(phone());
  await dlg.locator('#bkPrice').fill('0');
  await dlg.getByRole('button', { name: /^Đặt vé$/ }).click();
  await expect(dlg).toBeVisible();
  await page.screenshot({ path: 'test-results/bk-u3-3-gia-0.png' });
  expect((await apiSeat(code)).ticket_id ?? null).toBeNull();
  await dlg.getByRole('button', { name: 'Hủy', exact: true }).click();
  await expect(dlg).toBeHidden();
  await ctx.close();
});

test('U4 bán vé trên giao diện: vé đặt có cọc → chọn ghế → Bán vé → xác nhận thu tiền → "đã bán", đủ 250.000', async ({ browser }) => {
  test.setTimeout(120_000);
  const code = seats[3];
  const v = await apiBook(code, { customer_name: 'Khách U4' }, { amount: 50000, method: 'Tiền mặt' });
  const { ctx, page } = await newPage(browser);
  await waitLabel(page, code, /đã đặt/);
  await seatBtn(page, code).click();
  await page.getByRole('button', { name: /^Bán vé/ }).first().click();
  await page.screenshot({ path: 'test-results/bk-u4-1-modal-ban.png' });
  await expect(page.getByText(/Cần thu:/)).toBeVisible();
  await page.getByRole('button', { name: 'Xác nhận & In vé' }).click();
  await waitLabel(page, code, /đã bán/, 10_000);
  await page.screenshot({ path: 'test-results/bk-u4-2-da-ban.png' });
  const m = await seatMap();
  const t = m.tickets.find((x) => x.ticket_id === v.ticket_id);
  expect(t?.status).toBe('sold');
  expect(t?.paid_amount).toBe(250000);
  await ctx.close();
});

test('U5 hủy vé trên giao diện: thiếu lý do báo lỗi; nhập lý do → ghế trống + B thấy trống + có dòng hủy', async ({ browser }) => {
  test.setTimeout(120_000);
  const code = seats[4];
  await apiSell(code, { customer_name: 'Khách U5' });
  const A = await newPage(browser);
  const B = await newPage(browser);
  await waitLabel(A.page, code, /đã bán/);
  await seatBtn(A.page, code).click();
  await A.page.getByRole('button', { name: /^Hủy vé/ }).first().click();
  const dlg = A.page.getByRole('dialog').last();
  await dlg.getByRole('button', { name: 'Xác nhận hủy' }).click();
  await expect(dlg.getByText(/chưa nhập lý do/i)).toBeVisible();
  await A.page.screenshot({ path: 'test-results/bk-u5-1-thieu-ly-do.png' });
  await dlg.locator('#cancelReason').fill('Khách đổi lịch');
  await dlg.getByRole('button', { name: 'Xác nhận hủy' }).click();
  await waitLabel(A.page, code, /trống/, 10_000);
  const ms = await waitLabel(B.page, code, /trống/, 8_000);
  console.log(`U5: A hủy → B thấy trống sau ${ms} ms`);
  await A.page.screenshot({ path: 'test-results/bk-u5-2-da-huy.png' });
  const m = await seatMap();
  expect(m.cancellations.some((c) => c.seat_code === code && c.prev_status === 'sold')).toBeTruthy();
  await A.ctx.close();
  await B.ctx.close();
});

test('U6 đặt lại vé đã hủy trên giao diện (admin): chọn dòng hủy → ghế trống → Đặt lại vé → vé đặt MỚI', async ({ browser }) => {
  test.setTimeout(120_000);
  const code = seats[5];
  const dst = seats[6];
  await apiBook(code, { customer_name: 'Khách U6' });
  await admin.post(`booking/trips/${trip.id}/cancel-seats`, { data: { seat_codes: [code], reason: 'U6' } });
  const { ctx, page } = await newPage(browser);
  await page.getByRole('tab', { name: /Ghế hủy/ }).click();
  const cancelled = page.getByRole('row').filter({ hasText: 'Khách U6' }).first();
  await expect(cancelled).toBeVisible({ timeout: 15_000 });
  await page.screenshot({ path: 'test-results/bk-u6-1-trang.png', fullPage: true });
  await cancelled.getByRole('button', { name: 'Đặt lại' }).click(); // tự chuyển về tab Sơ đồ ghế
  await seatBtn(page, dst).click();
  await page.getByRole('button', { name: /^Đặt lại vé/ }).first().click();
  await page.getByRole('button', { name: 'Đặt lại vé' }).last().click();
  await waitLabel(page, dst, /đã đặt/, 10_000);
  await page.screenshot({ path: 'test-results/bk-u6-2-da-dat-lai.png' });
  expect((await apiSeat(dst)).ticket_id).not.toBeNull();
  await ctx.close();
});

test('U7 chuyển ghế trên giao diện: chọn ghế nguồn + ghế đích → Chuyển ghế → xác nhận', async ({ browser }) => {
  test.setTimeout(120_000);
  const src = seats[7];
  const dst = seats[8];
  await apiBook(src, { customer_name: 'Khách U7' });
  const { ctx, page } = await newPage(browser);
  await seatBtn(page, src).click();
  await seatBtn(page, dst).click();
  await page.getByRole('button', { name: /^Chuyển ghế/ }).first().click();
  await page.screenshot({ path: 'test-results/bk-u7-1-modal-chuyen.png' });
  await page.getByRole('button', { name: 'Xác nhận chuyển' }).click();
  await waitLabel(page, dst, /đã đặt/, 10_000);
  await waitLabel(page, src, /trống/, 10_000);
  await page.screenshot({ path: 'test-results/bk-u7-2-da-chuyen.png' });
  await ctx.close();
});

test('U8 quyền hiển thị nút: chỉ xem không thấy Đặt/Bán/Hủy; chỉ đặt không thấy Bán vé; bán nhưng thiếu cancel_sold_ticket không thấy Hủy vé đã bán; đủ quyền hủy được', async ({ browser }) => {
  test.setTimeout(180_000);
  const hold = seats[9];
  const sold = seats[10];
  const free = seats[11];
  await apiBook(hold, { customer_name: 'Khách U8 đặt' });
  await apiSell(sold, { customer_name: 'Khách U8 bán' });

  // chỉ view_tickets: giao diện không cho vào /dat-ve (backend thì cho xem sơ đồ — xem FRONTEND_TODO)
  const vctx = await browser.newContext();
  const vpage = await vctx.newPage();
  await login(vpage, users.view.username, users.view.password);
  await vpage.goto(`/dat-ve?trip=${trip.id}&date=${trip.depart_date}`);
  await expect(vpage.getByText('Không có quyền truy cập')).toBeVisible({ timeout: 15_000 });
  await vpage.screenshot({ path: 'test-results/bk-u8-1-chi-xem.png' });
  await vctx.close();

  let u = await newPage(browser, 'book');
  await seatBtn(u.page, free).click();
  await expect(u.page.getByRole('button', { name: /^Đặt vé/ }).first()).toBeVisible();
  await seatBtn(u.page, free).click(); // bỏ chọn
  await seatBtn(u.page, hold).click();
  await expect(u.page.getByRole('button', { name: /^Bán vé/ })).toHaveCount(0);
  await expect(u.page.getByRole('button', { name: /^Hủy vé/ }).first()).toBeVisible();
  await u.page.screenshot({ path: 'test-results/bk-u8-2-chi-dat.png' });
  await u.ctx.close();

  u = await newPage(browser, 'sell');
  await seatBtn(u.page, sold).click();
  await expect(u.page.getByRole('button', { name: /^Hủy vé/ })).toHaveCount(0);
  await u.page.screenshot({ path: 'test-results/bk-u8-3-sell-khong-huy-ban.png' });
  await u.ctx.close();

  u = await newPage(browser, 'cancel');
  await seatBtn(u.page, sold).click();
  await expect(u.page.getByRole('button', { name: /^Hủy vé/ }).first()).toBeVisible();
  await u.page.getByRole('button', { name: /^Hủy vé/ }).first().click();
  const dlg = u.page.getByRole('dialog').last();
  await dlg.locator('#cancelReason').fill('Quyền hủy vé đã bán');
  await dlg.getByRole('button', { name: 'Xác nhận hủy' }).click();
  await waitLabel(u.page, sold, /trống/, 10_000);
  await u.page.screenshot({ path: 'test-results/bk-u8-4-co-quyen-huy-ban.png' });
  await u.ctx.close();
});

test('U9 tìm khách: gõ SĐT / tên → ra đúng vé', async ({ browser }) => {
  test.setTimeout(120_000);
  const code = seats[12];
  const ph = '0977' + sfx.slice(0, 6);
  await apiBook(code, { customer_name: `Zeta${sfx} Tìm`, phone: ph });
  const { ctx, page } = await newPage(browser);
  const box = page.getByPlaceholder(/Tìm|SĐT|tên khách|mã vé/i).first();
  await box.fill(ph);
  await expect(page.getByText(`Zeta${sfx}`).first()).toBeVisible({ timeout: 10_000 });
  await page.screenshot({ path: 'test-results/bk-u9-1-tim-sdt.png' });
  await box.fill(`Zeta${sfx}`);
  await expect(page.getByText(`Zeta${sfx}`).first()).toBeVisible({ timeout: 10_000 });
  await ctx.close();
});

test('U10 F5 sau khi đặt: ghế vẫn "đã đặt", đặt lại ghế đó báo 409', async ({ browser }) => {
  test.setTimeout(120_000);
  const code = seats[13];
  const { ctx, page } = await newPage(browser);
  await bookViaUi(page, [code], { name: 'Khách U10' });
  await waitLabel(page, code, /đã đặt/, 10_000);
  await page.reload();
  await expect(seatBtn(page, code)).toBeVisible({ timeout: 20_000 });
  await waitLabel(page, code, /đã đặt/, 10_000);
  const again = await admin.post('booking/tickets', { data: { trip_id: trip.id, seat_codes: [code], ...info(), deposit: null, rebook: false } });
  expect(again.status()).toBe(409);
  await page.screenshot({ path: 'test-results/bk-u10-sau-f5.png' });
  await ctx.close();
});

test('U11 A đang mở form đặt ghế X: B (API) đặt ghế X bị 409 SEAT_HELD; A đặt xong → đúng 1 vé', async ({ browser }) => {
  test.setTimeout(150_000);
  const code = seats[14];
  const A = await newPage(browser);
  const B = await newPage(browser, 'sell');
  await seatBtn(A.page, code).click();
  await A.page.getByRole('button', { name: /^Đặt vé/ }).first().click();
  const dA = A.page.getByRole('dialog', { name: /Đặt vé - Ghế/ });
  await dA.locator('#bkPhone').fill(phone());
  await dA.locator('#bkName').fill('Khách A');
  await waitLabel(B.page, code, /đang chọn/, 8_000);
  const viaApi = await pwRequest.newContext({ baseURL: API + '/' });
  await viaApi.post('auth/login', { data: { username: users.sell.username, password: users.sell.password } });
  const rb = await viaApi.post('booking/tickets', { data: { trip_id: trip.id, seat_codes: [code], ...info(), deposit: null, rebook: false } });
  expect(rb.status()).toBe(409);
  await viaApi.dispose();
  if (!(await dA.locator('#bkFrom').inputValue())) await dA.locator('#bkFrom').fill(stFrom.name);
  if (!(await dA.locator('#bkTo').inputValue())) await dA.locator('#bkTo').fill(stTo.name);
  if (!(await dA.locator('#bkPrice').inputValue())) await dA.locator('#bkPrice').fill('250');
  await dA.getByRole('button', { name: /^Đặt vé$/ }).click();
  await expect(dA).toBeHidden({ timeout: 15_000 });
  await waitLabel(B.page, code, /đã đặt/, 8_000);
  const owners = (await seatMap()).seats.filter((s) => s.seat_code === code && s.ticket_id);
  expect(owners.length).toBe(1);
  await B.page.screenshot({ path: 'test-results/bk-u11-B.png' });
  await A.ctx.close();
  await B.ctx.close();
});
