import { expect, test } from '@playwright/test';
import { gotoReady, mockApi } from './support/api';
import { adminTrip, rootSession, session, tripAdminData } from './support/fixtures';

/** Trang Phơi xe (Plan/ERD_Phoi): hiển thị thẻ theo trạng thái, hủy phơi gửi lý do, khoá theo quyền / trạng thái. */

const PAGE = '/admin/quan-ly-van-tai/phoi-xe';

const data = tripAdminData;

test('thẻ phơi: trạng thái, biển số, giá tra từ Quản lý giá; chỉ phơi chưa khởi hành có nút chọn hủy', async ({ page }) => {
  // Fixture phơi chạy 07:30 ngày 01/11/2026 — cố định giờ trước đó để nhãn "Đang bán" không phụ thuộc ngày chạy test.
  await page.clock.setFixedTime(new Date('2026-11-01T06:00:00'));
  await mockApi(page, data(rootSession()));
  await gotoReady(page, PAGE);
  const card = (name: string) => page.getByRole('button', { name, exact: true });
  await expect(card('Phơi đang bán')).toContainText('Đang bán');
  await expect(card('Phơi đang bán')).toContainText('67B-000.01');
  await expect(card('Phơi đang bán')).toContainText('250.000đ');
  await expect(card('Phơi trống')).toContainText('Chưa chỉ định');
  await expect(card('Phơi đã chạy')).toContainText('Khởi hành');
  await expect(page.getByRole('button', { name: /^Chọn để hủy/ })).toHaveCount(2);
});

test('thứ tự + STT: ngày mới nhất trước; trong ngày còn bán theo giờ, đã khởi hành / quá giờ 2 tiếng xuống cuối ngày', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-01T09:30:00'));
  await mockApi(page, {
    ...data(rootSession()),
    '/admin/trips': [
      adminTrip(1, { name: 'P 01/11 07:00 quá giờ', depart_time: '07:00:00' }), // 09:30 - 07:00 = 2 tiếng 30 phút → cuối ngày
      adminTrip(2, { name: 'P 01/11 06:00 đã chạy', depart_time: '06:00:00', status: 'departed' }),
      adminTrip(3, { name: 'P 01/11 10:00', depart_time: '10:00:00' }),
      adminTrip(4, { name: 'P 02/11 08:00', depart_date: '2026-11-02', depart_time: '08:00:00' }),
      adminTrip(5, { name: 'P 01/11 08:30', depart_time: '08:30:00' }),
    ],
  });
  await gotoReady(page, PAGE);
  const order = ['P 02/11 08:00', 'P 01/11 08:30', 'P 01/11 10:00', 'P 01/11 06:00 đã chạy', 'P 01/11 07:00 quá giờ'];
  const cards = page.locator('[role="button"][aria-label^="P 0"]');
  await expect(cards).toHaveCount(5);
  expect(await cards.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).toEqual(order);
  await expect(cards.first()).toContainText('#1');
  await expect(cards.last()).toContainText('#5');

  // Dạng danh sách: cùng thứ tự, STT là cột đầu; lựa chọn được nhớ khi tải lại trang.
  await page.getByRole('button', { name: 'Dạng danh sách' }).click();
  const rows = page.locator('tbody tr');
  await expect(rows).toHaveCount(5);
  await expect(rows.first().locator('td').first()).toHaveText('1');
  expect(await rows.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).toEqual(order);
  await page.reload();
  await expect(page.locator('tbody tr')).toHaveCount(5);
  await expect(page.getByRole('button', { name: 'Dạng danh sách' })).toHaveAttribute('aria-pressed', 'true');
});

test('dạng danh sách: bấm dòng mở phơi; ô tick chọn hủy giống nút tròn trên thẻ', async ({ page }) => {
  await mockApi(page, data(rootSession()));
  await gotoReady(page, PAGE);
  await page.getByRole('button', { name: 'Dạng danh sách' }).click();
  await page.getByRole('checkbox', { name: 'Chọn để hủy Phơi trống' }).check();
  await expect(page.getByRole('button', { name: 'Hủy phơi xe' })).toBeVisible();
  await page.getByRole('row', { name: 'Phơi đang bán' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('sửa phơi: đổi được hướng nhưng chỉ sang hướng hợp lệ; giữ trạm; phơi đã có vé chỉ hướng cùng tỉnh đến; phơi đã chạy thì khoá', async ({ page }) => {
  // Tỉnh: 1 = A, 2 = B, 3 = X, 4 = C. Phơi gốc thuộc hướng A - B.
  const direction = (id: number, label: string, from: number, via: number[], to: number) => ({
    id,
    code: `d${id}`,
    label,
    from_region_id: from,
    to_region_id: to,
    via_region_ids: via,
    active: true,
    sort_order: id,
  });
  const base = data(rootSession());
  const api = await mockApi(page, {
    ...base,
    '/admin/trips': [
      adminTrip(2, { name: 'Phơi trống' }),
      adminTrip(3, { name: 'Phơi đã chạy', status: 'departed', vehicle_id: 1 }),
      adminTrip(4, { name: 'Phơi có vé', seat_empty: 30 }),
    ],
    '/admin/directions': [
      direction(1, 'A - B', 1, [], 2),
      direction(2, 'A - X - B', 1, [3], 2), // chen tỉnh qua → được
      direction(3, 'B - A', 2, [], 1), // đổi tỉnh đi → không
      direction(4, 'A - C', 1, [], 4), // đổi hẳn điểm đến → không
      direction(5, 'A - B - C', 1, [2], 4), // nối dài → được khi chưa có vé
    ],
    '/admin/routes': [...base['/admin/routes'], { ...base['/admin/routes'][0], id: 2, direction_id: 2, label: 'Tuyến A-X-B', abbr: 'AXB' }],
  });
  await gotoReady(page, PAGE);
  const options = async () => (await page.getByRole('listbox').getByRole('option').allTextContents()).filter((t) => t !== '— Chọn —');

  await page.getByRole('button', { name: 'Phơi trống', exact: true }).click();
  let dlg = page.getByRole('dialog');
  await dlg.locator('#trDirectionId').click();
  expect(await options()).toEqual(['A - B', 'A - X - B', 'A - B - C']);
  await page.getByRole('option', { name: 'A - X - B' }).click();
  await dlg.getByRole('button', { name: 'Lưu' }).click();
  await expect(dlg).toHaveCount(0);
  const w = api.writes.find((x) => x.method === 'PATCH' && x.path === '/admin/trips/2');
  expect(w?.body).toMatchObject({ direction_id: 2, route_id: 2, from_station_id: 1, to_station_id: 2 });

  await page.getByRole('button', { name: 'Phơi có vé', exact: true }).click();
  dlg = page.getByRole('dialog');
  await dlg.locator('#trDirectionId').click();
  expect(await options()).toEqual(['A - B', 'A - X - B']);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.getByRole('button', { name: 'Phơi đã chạy', exact: true }).click();
  await expect(page.getByRole('dialog').locator('#trDirectionId')).toBeDisabled();
});

test('hủy phơi: bắt buộc chọn lý do, gửi cancel_reason_id + ghi chú', async ({ page }) => {
  const api = await mockApi(page, data(rootSession()));
  await gotoReady(page, PAGE);
  await page.getByRole('button', { name: 'Chọn để hủy Phơi trống' }).click();
  await page.getByRole('button', { name: 'Hủy phơi xe' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Xác nhận hủy' }).click();
  await expect(dialog.getByText('Vui lòng chọn lý do hủy.')).toBeVisible();
  expect(api.writes).toHaveLength(0);
  await dialog.locator('#cxReason').click();
  await page.getByRole('option', { name: 'Ít khách' }).click();
  await dialog.locator('#cxNote').fill('Gộp chuyến');
  await dialog.getByRole('button', { name: 'Xác nhận hủy' }).click();
  await expect(dialog).toHaveCount(0);
  expect(api.writes).toEqual([{ method: 'POST', path: '/admin/trips/cancel-many', body: { ids: [2], cancel_reason_id: 7, cancel_note: 'Gộp chuyến' } }]);
});

test('tạo phơi hàng loạt: ô lọc dùng được cho phơi mẫu (trừ ngày); Chọn tất cả chỉ chọn mẫu đang hiện', async ({ page }) => {
  const tpl = (id: number, name: string, isActive = true) => ({
    id,
    code: `MAU${id}`,
    direction_id: 1,
    route_id: 1,
    from_station_id: 1,
    to_station_id: 2,
    depart_time: '07:30:00',
    vehicle_type_id: 1,
    name,
    note: null,
    is_active: isActive,
    pickup_station_ids: [],
    created_at: '2026-10-20T00:00:00Z',
    created_by_name: 'A',
    updated_at: null,
    updated_by_name: null,
  });
  await mockApi(page, {
    ...data(rootSession()),
    '/admin/trip-templates': [tpl(1, 'Mẫu sáng Long Xuyên'), tpl(2, 'Mẫu tối Cần Thơ'), tpl(3, 'Mẫu cũ', false)],
  });
  await gotoReady(page, PAGE);
  await page.getByRole('button', { name: 'Tạo phơi xe hàng loạt' }).click();
  const card = (name: string) => page.getByRole('button', { name, exact: true });
  await expect(card('Mẫu sáng Long Xuyên')).toBeVisible();
  await expect(card('Mẫu cũ')).toBeVisible();

  const search = page.getByPlaceholder('Tên, mã mẫu, giờ, loại xe...');
  await expect(search).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Đặt lại', exact: true })).toBeEnabled();
  await search.fill('tối');
  await expect(card('Mẫu tối Cần Thơ')).toBeVisible();
  await expect(card('Mẫu sáng Long Xuyên')).toHaveCount(0);
  await page.getByRole('button', { name: 'Chọn tất cả' }).click();
  await expect(page.getByText('Đã chọn 1/1 phơi mẫu')).toBeVisible();

  await search.fill('không có mẫu này');
  await expect(page.getByText('Không có phơi mẫu phù hợp với bộ lọc.')).toBeVisible();
  await page.getByRole('button', { name: 'Đặt lại', exact: true }).click();
  await expect(card('Mẫu sáng Long Xuyên')).toBeVisible();
});

test('phơi xe mẫu: thẻ có STT; nút Dạng danh sách → bảng STT / mã mẫu / trạng thái, ô tick chọn mẫu đang dùng, mẫu đang tắt không chọn được', async ({
  page,
}) => {
  const tpl = (id: number, name: string, isActive = true) => ({
    id,
    code: `MAU${id}`,
    direction_id: 1,
    route_id: 1,
    from_station_id: 1,
    to_station_id: 2,
    depart_time: `0${id}:30:00`,
    vehicle_type_id: 1,
    name,
    note: null,
    is_active: isActive,
    pickup_station_ids: [],
    created_at: '2026-10-20T00:00:00Z',
    created_by_name: 'A',
    updated_at: null,
    updated_by_name: null,
  });
  await mockApi(page, {
    ...data(rootSession()),
    '/admin/trip-templates': [tpl(1, 'Mẫu sáng Long Xuyên'), tpl(2, 'Mẫu tối Cần Thơ'), tpl(3, 'Mẫu cũ', false)],
  });
  await gotoReady(page, PAGE);
  await page.getByRole('button', { name: 'Tạo phơi xe hàng loạt' }).click();
  // Dạng thẻ: có số thứ tự như thẻ phơi xe.
  const cards = page.locator('[role="button"][aria-label^="Mẫu"]');
  await expect(cards).toHaveCount(3);
  await expect(cards.first()).toContainText('#1');

  await page.getByRole('button', { name: 'Dạng danh sách' }).click();
  const rows = page.locator('tbody tr');
  await expect(rows).toHaveCount(3);
  await expect(rows.first().locator('td').first()).toHaveText('1');
  await expect(page.getByRole('row', { name: 'Mẫu tối Cần Thơ' })).toContainText('MAU2');
  await expect(page.getByRole('row', { name: 'Mẫu cũ' })).toContainText('Đang tắt');
  await expect(page.getByRole('checkbox', { name: 'Chọn phơi mẫu Mẫu cũ' })).toHaveCount(0);

  await page.getByRole('checkbox', { name: 'Chọn phơi mẫu Mẫu sáng Long Xuyên' }).check();
  await expect(page.getByText('Đã chọn 1/2 phơi mẫu')).toBeVisible();
  await page.getByRole('row', { name: 'Mẫu tối Cần Thơ' }).click(); // bấm dòng mẫu đang dùng = chọn
  await expect(page.getByText('Đã chọn 2/2 phơi mẫu')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sửa phơi mẫu Mẫu cũ' })).toBeVisible();

  // Cùng một lựa chọn với phơi xe: thoát chế độ phơi mẫu vẫn là dạng danh sách.
  await page.getByRole('button', { name: 'Hủy chọn phơi mẫu' }).click();
  await expect(page.getByRole('button', { name: 'Dạng danh sách' })).toHaveAttribute('aria-pressed', 'true');
});

test('chỉ có quyền hủy (delete_trip): không có nút tạo, mở phơi ở chế độ xem', async ({ page }) => {
  await mockApi(page, data(session('u-cancel', ['delete_trip'])));
  await gotoReady(page, PAGE);
  await expect(page.getByRole('button', { name: '+ Tạo phơi xe' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Tạo phơi xe hàng loạt' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Phơi trống', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Xem phơi xe' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Lưu' })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Hủy phơi xe' })).toBeVisible();
});

test('phân trang phía server: gửi limit / offset lên GET /admin/trips; gõ tìm thì gửi q, vẫn từ trang 1', async ({ page }) => {
  const asked: URLSearchParams[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (r.method() === 'GET' && u.pathname === '/api/admin/trips') asked.push(u.searchParams);
  });
  await mockApi(page, data(rootSession()));
  await gotoReady(page, PAGE);
  await expect.poll(() => asked.length).toBeGreaterThan(0);
  // Mặc định lọc phơi HÔM NAY (ngày theo giờ máy).
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  expect(Object.fromEntries(asked.at(-1)!)).toEqual({ date: today, limit: '12', offset: '0' });

  await page.getByPlaceholder('Tên, mã, biển số...').fill('67B');
  await expect.poll(() => asked.at(-1)?.get('q')).toBe('67B');
  expect(asked.at(-1)?.get('offset')).toBe('0');
});
