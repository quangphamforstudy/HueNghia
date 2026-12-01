import { expect, request as pwRequest, test } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';
import { API, adminApi, createActor, login, sfx } from './support';

/**
 * Kết phơi + Kết ca trên STACK THẬT (ERD_KetPhoi, ERD_KetCa): UI → backend → DB đã seed bằng `scripts/make-demo-db.sh` (tài khoản mẫu Demo12345:
 * hoa.phongve, dieuphoi.xe, reopen.nv, truong.phoi, và nhân viên bị khóa bich.phongve còn dòng chưa kết). Mỗi vai trò làm đúng flow của vai trò đó.
 * Chạy tuần tự: các bước chia sẻ một phơi thử tạo ở beforeAll. Backend phải chạy cổng 8091 trên DB test (không chạy trên DB dev).
 */
const PW = 'Demo12345';
const TRIP = `Phơi E2E ${sfx}`;
let tripId = 0;
const LOCKED_NAME = `NV Khóa E2E ${sfx}`;

async function asUser(username: string, password: string): Promise<APIRequestContext> {
  const ctx = await pwRequest.newContext({ baseURL: API + '/' });
  const r = await ctx.post('auth/login', { data: { username, password } });
  if (!r.ok()) throw new Error(`${username} không đăng nhập được (${r.status()})`);
  return ctx;
}
const json = async (r: Awaited<ReturnType<APIRequestContext['get']>>) => r.json();
const ymd = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  const admin = await adminApi();
  const [dirs, routes, stations, types, vehicles, emps] = await Promise.all(
    ['directions', 'routes', 'stations', 'vehicle-types', 'vehicles', 'employees'].map(async (p) => json(await admin.get(`admin/${p}`))),
  );
  const veh = vehicles.find(
    (v: { is_active: boolean; vehicle_type_id: number }) =>
      v.is_active &&
      types.find(
        (t: { id: number; scope: string; is_passenger: boolean; default_layout_id: number | null }) =>
          t.id === v.vehicle_type_id && t.scope === 'line' && t.is_passenger && t.default_layout_id != null,
      ),
  );
  const driver = emps.find((e: { license: string | null }) => e.license);
  const route = routes.find((x: { active: boolean }) => x.active);
  const dir = dirs.find((d: { id: number }) => d.id === route.direction_id);
  const from = stations.find((s: { active: boolean; region_id: number }) => s.active && s.region_id === dir.from_region_id);
  const to = stations.find((s: { active: boolean; region_id: number }) => s.active && s.region_id === dir.to_region_id);
  const created = await admin.post('admin/trips', {
    data: {
      direction_id: dir.id,
      route_id: route.id,
      from_station_id: from.id,
      to_station_id: to.id,
      depart_time: '23:30',
      vehicle_type_id: veh.vehicle_type_id,
      name: TRIP,
      note: null,
      pickup_station_ids: [],
      depart_date: ymd(),
      vehicle_id: veh.id,
      driver_id: driver.id,
      helper_id: null,
    },
  });
  expect(created.status()).toBe(201);
  tripId = (await created.json()).id;
  const seller = await asUser('hoa.phongve', PW);
  const form = (o: object = {}) => ({
    customer_name: 'Khách E2E',
    phone: `09${Math.floor(10_000_000 + Math.random() * 89_999_999)}`,
    phone_extra: [],
    guest_type: 'Khách trạm',
    from_station_id: from.id,
    to_station_id: to.id,
    first_stop: from.name,
    last_stop: to.name,
    pickup_address: null,
    dropoff_address: null,
    has_luggage: false,
    luggage_note: null,
    note: null,
    agent_id: null,
    unit_price: 250_000,
    is_double_seat: false,
    zero_price_reason: null,
    ...o,
  });
  const sell = (seat: string, method: string) =>
    seller.post('booking/tickets/sell', { data: { trip_id: tripId, seat_codes: [seat], ...form(), payment_method: method, rebook: false } });
  expect((await sell('A1', 'Tiền mặt')).status()).toBe(201);
  expect((await sell('A2', 'Tiền mặt')).status()).toBe(201);
  expect((await sell('A3', 'Chuyển khoản')).status()).toBe(201);
  const hold = await seller.post('booking/tickets', {
    data: { trip_id: tripId, seat_codes: ['A4'], ...form(), deposit: { amount: 100_000, method: 'Tiền mặt' }, rebook: false },
  });
  expect(hold.status()).toBe(201);
  await seller.dispose();
  // Nhân viên sẽ bị khóa còn 1 vé chưa kết ca → admin gốc kết thay (S13). Tự tạo để bài chạy lại được trên cùng DB.
  const post = async (path: string, data: unknown) => {
    const r = await admin.post(path, { data });
    if (r.status() !== 201) throw new Error(`${path} → ${r.status()} ${await r.text()}`);
    return r.json();
  };
  const type = await post('admin/employee-types', {
    name: `E2E khóa ${sfx}`,
    requires_license: false,
    is_active: true,
    note: null,
    permissions: ['sell_ticket', 'book_ticket'],
    grantable_permissions: [],
  });
  const emp = await post('admin/employees', {
    employee_type_id: type.id,
    full_name: LOCKED_NAME,
    phone_number: '0900000000',
    email: null,
    address: null,
    license: null,
    license_expiry: null,
    hired_date: '2026-01-01',
    left_date: null,
    status_code: 'working',
    note: null,
    station_ids: [from.id],
    primary_station_id: from.id,
    region_keys: [],
    reason: null,
  });
  const uname = `e2ekhoa${sfx}`;
  const user = await post('admin/users', { employee_id: emp.id, username: uname, password: 'Matkhau12' });
  const own = await pwRequest.newContext({ baseURL: API + '/' });
  await own.post('auth/login', { data: { username: uname, password: 'Matkhau12' } });
  await own.post('auth/change-password', { data: { current_password: 'Matkhau12', new_password: 'Matkhau34' } });
  await own.post('auth/login', { data: { username: uname, password: 'Matkhau34' } });
  const sold = await own.post('booking/tickets/sell', { data: { trip_id: tripId, seat_codes: ['A5'], ...form(), payment_method: 'Tiền mặt', rebook: false } });
  expect(sold.status()).toBe(201);
  await own.dispose();
  const lock = await admin.patch(`admin/users/${user.user_id}/status`, { data: { is_active: false, reason: 'E2E khóa' } });
  expect(lock.status()).toBe(200);
  await admin.dispose();
});

/** Mở màn Đặt vé và chọn phơi thử trong danh sách. Chặn cửa sổ in tự bật khi Khởi hành. */
async function openTrip(page: Page) {
  page.context().on('page', (p) => void p.close());
  await page.goto('/dat-ve');
  await page
    .getByRole('button', { name: new RegExp(TRIP) })
    .first()
    .click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('23:30');
}
const menu = (page: Page) => page.getByRole('button', { name: 'Thao tác' });
// Mở menu Thao tác nếu đang đóng. Xét theo aria-expanded của nút (không theo mục đã hiện chưa): menu đang mở mà mục chưa kịp vẽ
// (phiếu phơi còn đang tải) thì bấm nữa là ĐÓNG menu.
async function openMenu(page: Page) {
  const btn = menu(page);
  if ((await btn.getAttribute('aria-expanded')) !== 'true') await btn.click();
  await expect(btn).toHaveAttribute('aria-expanded', 'true');
}
async function closeMenu(page: Page) {
  const btn = menu(page);
  if ((await btn.getAttribute('aria-expanded')) === 'true') await btn.click();
  await expect(btn).toHaveAttribute('aria-expanded', 'false'); // chờ đóng hẳn rồi mới mở lại
}
async function items(page: Page): Promise<string[]> {
  await openMenu(page);
  // Các mục vòng đời chỉ có khi phiếu phơi tải xong. Không dùng networkidle: màn Đặt vé giữ một kết nối EventSource mở suốt.
  await page.waitForTimeout(800);
  const names = await page.getByRole('menuitem').allTextContents();
  await closeMenu(page);
  return names.map((n) => n.trim());
}
async function pick(page: Page, name: string) {
  await openMenu(page);
  await page.getByRole('menuitem', { name }).click();
}
const toast = (page: Page, text: string | RegExp) => expect(page.getByText(text).first()).toBeVisible();

test.describe('Nhân viên phòng vé (sell_ticket): kết ca của mình', () => {
  test('báo cáo đúng số, kiểm tra ô bắt buộc, kết ca lệch tiền, menu phơi rỗng', async ({ page }) => {
    await login(page, 'hoa.phongve', PW);
    await openTrip(page);
    expect(await items(page)).toEqual([]); // không có khóa Khởi hành / Re-open / Kết phơi
    await page.goto('/dat-ve/ket-ca');
    await expect(page.getByText('Vé đã bán').first()).toBeVisible();
    await expect(page.getByText('Tiền ứng cho tài xế')).toHaveCount(0); // chỉ người có assign_depart_reopen
    await page.getByRole('button', { name: 'Xác nhận kết ca' }).click();
    await expect(page.getByText('Nhập tiền mặt kiểm đếm thực tế')).toBeVisible();
    await expect(page.getByText('Tích xác nhận đã kiểm tra số liệu đối soát')).toBeVisible();
    // tiền mặt thật của người này trên phơi thử: 2 vé 250k + cọc 100k = 600k (cộng các dòng khác của hoa.phongve trong DB mẫu)
    const cash = await page.getByText('Tiền mặt', { exact: true }).first().locator('xpath=following-sibling::b').textContent();
    expect(cash).toMatch(/\d/);
    await page.getByLabel('Tiền mặt thực tế (nghìn đồng)').fill('0');
    await page.getByLabel('Chuyển khoản thực tế (nghìn đồng)').fill('0');
    await page.getByLabel('Ghi chú').fill('E2E thật: kết ca lệch');
    await page.getByRole('checkbox', { name: /Tôi đã kiểm tra/ }).check();
    await page.getByRole('button', { name: 'Xác nhận kết ca' }).click();
    await toast(page, /Đã kết ca: phải nộp/);
    await expect(page.getByText('Chưa có dòng tiền nào cần đối soát trong kỳ này.')).toBeVisible(); // báo cáo về rỗng
    await expect(page.getByRole('heading', { name: 'Lịch sử kết ca của bạn' })).toBeVisible();
    expect(await page.locator('table').last().locator('tbody tr').count()).toBeGreaterThan(0); // lịch sử có bản vừa kết
  });
});

test.describe('Điều phối xe (assign_depart_reopen): khởi hành, Re-open, tiền ứng', () => {
  test('Khởi hành với tiền ứng → Re-open → Đóng Re-open', async ({ page }) => {
    await login(page, 'dieuphoi.xe', PW);
    await openTrip(page);
    expect(await items(page)).toEqual(expect.arrayContaining(['Khởi hành xe']));
    await pick(page, 'Khởi hành xe');
    const dlg = page.getByRole('dialog', { name: 'Khởi hành xe' });
    await expect(dlg.getByText('CHI TIẾT MỆNH GIÁ', { exact: false })).toBeVisible();
    await dlg.getByLabel('Tiền ứng cho tài xế').fill('500');
    await dlg.getByRole('button', { name: 'Xác nhận khởi hành' }).click();
    await toast(page, /Xe đã khởi hành/);
    await expect(page.getByText('Đã khởi hành').first()).toBeVisible();
    expect(await items(page)).toEqual(expect.arrayContaining(['Xem phơi', 'Re-open', 'Nhận lại tiền ứng', 'Sửa tiền ứng đã đưa']));
    expect(await items(page)).not.toContain('Kết phơi'); // khóa riêng freeze_trip
    await pick(page, 'Re-open');
    await page.getByLabel(/Lý do mở lại xe/).fill('E2E thu nốt tiền');
    await page.getByRole('button', { name: 'Mở Re-open' }).click();
    await toast(page, /Đã Re-open/);
    await expect(page.getByText('Đang Re-open').first()).toBeVisible();
    await pick(page, 'Đóng Re-open');
    await page
      .getByRole('dialog', { name: /Đóng Re-open/ })
      .getByRole('button', { name: 'Đóng Re-open' })
      .click();
    await toast(page, /Đã đóng Re-open/);
  });

  test('sửa tiền ứng đã đưa → nhận lại (người nhận) rồi số đã đưa bị khóa', async ({ page }) => {
    await login(page, 'dieuphoi.xe', PW);
    await openTrip(page);
    await pick(page, 'Sửa tiền ứng đã đưa');
    const dlg = page.getByRole('dialog', { name: 'Sửa tiền ứng đã đưa' });
    await dlg.getByLabel('Tiền ứng cho tài xế').fill('450');
    await dlg.getByRole('button', { name: 'Lưu' }).click();
    await pick(page, 'Nhận lại tiền ứng');
    const rd = page.getByRole('dialog', { name: 'Nhận lại tiền ứng' });
    await expect(rd.getByText('450.000đ')).toBeVisible(); // số đã sửa
    await rd.getByLabel(/Tài xế giao lại/).fill('400');
    await rd.getByLabel(/Lý do thiếu/).fill('Đổ xăng');
    await rd.getByRole('button', { name: 'Xác nhận nhận lại' }).click();
    await toast(page, /Đã nhận lại tiền ứng/);
    const now = await items(page);
    expect(now).toContain('Sửa nhận lại tiền ứng'); // người nhận sửa được khi chưa kết phơi
    expect(now).not.toContain('Sửa tiền ứng đã đưa'); // khóa vĩnh viễn từ khi đã nhận lại
  });

  test('Kết ca của điều phối có mục tiền ứng; thực tế = phải nộp thì khớp', async ({ page }) => {
    await login(page, 'dieuphoi.xe', PW);
    await page.goto('/dat-ve/ket-ca');
    await expect(page.getByText('Tiền ứng cho tài xế').first()).toBeVisible();
    await expect(page.getByText('Đã đưa tài xế (trừ)').first()).toBeVisible();
    await expect(page.getByText('+ Tiền ứng nhận lại').first()).toBeVisible();
    // phải nộp = số hệ thống tính (tiền ứng của phơi này: −450k + 400k, cộng các dòng còn lại của lần chạy trước): đọc rồi nhập đúng số đó
    const dueText = (await page.getByText('Số phải nộp theo hệ thống').locator('xpath=following-sibling::*[1]').textContent()) ?? '';
    const due = Number(dueText.replace(/[^\d-]/g, ''));
    expect(Number.isFinite(due) && due % 1000 === 0).toBe(true);
    await page.getByLabel('Tiền mặt thực tế (nghìn đồng)').fill(String(due / 1000));
    await page.getByLabel('Chuyển khoản thực tế (nghìn đồng)').fill('0');
    await page.getByRole('checkbox', { name: /Tôi đã kiểm tra/ }).check();
    await page.getByRole('button', { name: 'Xác nhận kết ca' }).click();
    await toast(page, /Đã kết ca: phải nộp .* — khớp/);
  });
});

test.describe('Nhân viên Re-open (edit_after_departure): chỉ Xem phơi + Re-open', () => {
  test('menu không có tiền ứng / Kết phơi', async ({ page }) => {
    await login(page, 'reopen.nv', PW);
    await openTrip(page);
    expect((await items(page)).sort()).toEqual(['Re-open', 'Xem phơi']);
  });
});

test.describe('Trưởng phơi (freeze_trip): Kết phơi', () => {
  test('vào được màn Đặt vé, chỉ thấy Xem phơi + Kết phơi; kết phơi khóa hẳn', async ({ page }) => {
    await login(page, 'truong.phoi', PW);
    await openTrip(page);
    expect((await items(page)).sort()).toEqual(['Kết phơi', 'Xem phơi']);
    await page.goto('/dat-ve/ket-ca');
    await expect(page.getByText('Không có quyền truy cập')).toBeVisible(); // không có khóa Bán / Đặt / Khởi hành → không có Kết ca
    await openTrip(page);
    await pick(page, 'Kết phơi');
    const dlg = page.getByRole('dialog', { name: /Kết phơi/ });
    await expect(dlg.getByText('Kết phơi chỉ làm một lần')).toBeVisible();
    await dlg.getByLabel('Ghi chú').fill('E2E thật: kết phơi');
    await dlg.getByRole('button', { name: 'Kết phơi' }).click();
    await toast(page, /Đã kết phơi/);
    await expect(page.getByText('Đã kết phơi').first()).toBeVisible();
    await expect(page.getByText('khóa hẳn')).toBeVisible();
    expect(await items(page)).toEqual(['Xem phơi']); // không đóng băng lần 2
  });
});

test.describe('Sau khi kết phơi: quyền sửa nhận lại tiền ứng', () => {
  test('điều phối (người nhận) KHÔNG còn nút sửa; admin gốc vẫn có', async ({ page, browser }) => {
    await login(page, 'dieuphoi.xe', PW);
    await openTrip(page);
    expect(await items(page)).toEqual(['Xem phơi']);
    const ctx = await browser.newContext();
    const adminPage = await ctx.newPage();
    await login(adminPage, 'admin', process.env.E2E_ADMIN_PASSWORD ?? 'Admin12345');
    await openTrip(adminPage);
    expect(await items(adminPage)).toEqual(expect.arrayContaining(['Xem phơi', 'Sửa nhận lại tiền ứng']));
    await pick(adminPage, 'Xem phơi');
    await expect(adminPage.getByText(/Đã kết phơi lúc .* — E2E thật: kết phơi/)).toBeVisible();
    await ctx.close();
  });
});

test.describe('Admin gốc: kết ca thay nhân viên bị khóa', () => {
  test('chọn nhân viên bị khóa → bắt buộc ghi chú → kết thay', async ({ page }) => {
    await login(page, 'admin', process.env.E2E_ADMIN_PASSWORD ?? 'Admin12345');
    await page.goto('/dat-ve/ket-ca');
    const sel = page.getByLabel('Nhân viên:');
    await expect(sel).toBeVisible();
    const opt = await sel.locator('option', { hasText: LOCKED_NAME }).first().getAttribute('value');
    await sel.selectOption(opt ?? '');
    await expect(page.getByText('Vé đã bán').first()).toBeVisible();
    await expect(page.getByText('Đang kết ca thay cho nhân viên khác — bắt buộc ghi chú.')).toBeVisible();
    const due = await page.getByText('Số phải nộp theo hệ thống').locator('xpath=following-sibling::*[1]').textContent();
    expect(due).toMatch(/\d/);
    await page.getByLabel('Tiền mặt thực tế (nghìn đồng)').fill('0');
    await page.getByLabel('Chuyển khoản thực tế (nghìn đồng)').fill('0');
    await page.getByRole('checkbox', { name: /Tôi đã kiểm tra/ }).check();
    await page.getByRole('button', { name: 'Xác nhận kết ca' }).click();
    await expect(page.getByText('Kết ca thay phải ghi chú')).toBeVisible(); // thiếu ghi chú bị chặn
    await page.getByLabel(/Ghi chú/).fill('E2E: tài khoản bị khóa, admin kết thay');
    await page.getByRole('button', { name: 'Xác nhận kết ca' }).click();
    await toast(page, /Đã kết ca: phải nộp/);
  });
});

test.describe('S1: mục Kết ca theo khóa quyền', () => {
  test('người chỉ có book_ticket: thấy Vé đã đặt, KHÔNG thấy Vé đã bán / Cọc đã nộp / tiền ứng', async ({ page }) => {
    const actor = await createActor('book', ['book_ticket']);
    await login(page, actor.username, actor.password);
    await page.goto('/dat-ve/ket-ca');
    await expect(page.getByText('Vé đã đặt').first()).toBeVisible();
    await expect(page.getByText('Vé đã bán')).toHaveCount(0);
    await expect(page.getByText('Cọc đã nộp')).toHaveCount(0);
    await expect(page.getByText('Tiền ứng cho tài xế')).toHaveCount(0);
  });
});
