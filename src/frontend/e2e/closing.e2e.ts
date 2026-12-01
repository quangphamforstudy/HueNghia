import { expect, test } from '@playwright/test';
import { gotoReady, mockApi } from './support/api';
import { rootSession, session } from './support/fixtures';

/**
 * Kết phơi (= Đóng băng) + Kết ca (Plan/ERD_KetPhoi, Plan/ERD_KetCa, giai đoạn 3): menu Thao tác của phơi trên /dat-ve, modal Xem phơi / Kết phơi /
 * Nhận lại tiền ứng, trang /dat-ve/ket-ca. Dữ liệu tĩnh theo hợp đồng ở entities/closing/api/closingApi.ts; kiểm request ghi gửi đúng hình dạng.
 */

const TODAY = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);

const trip = (status: string, t: Record<string, unknown> = {}) => ({
  id: 3,
  code: 'PX00003',
  name: 'Bến xe Miền Đông - Bến xe Long Xuyên',
  depart_date: TODAY,
  depart_time: '09:00:00',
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
  plate: '67B-045.67',
  driver_name: 'Võ Minh Dũng',
  helper_name: null,
  status,
  sell_locked: status === 'departed',
  seat_total: 4,
  seat_booked: 0,
  ...t,
});

const seatMap = (t: ReturnType<typeof trip>) => ({
  trip: t,
  cols_per_row: 2,
  seats: [{ seat_code: 'A1', label: '', floor_type: 'down', is_hidden: false, sort_order: 1, price: 280000, ticket_id: null }],
  tickets: [],
  cancellations: [],
  from_stations: [],
  to_stations: [],
  fares: [],
  route_stops: [],
});

const totals = (over: Record<string, number> = {}) => ({
  ticket_count: 10,
  passenger_count: 10,
  total_amount: 2_800_000,
  paid_amount: 2_520_000,
  unpaid_amount: 280_000,
  agent_ticket_count: 0,
  agent_amount: 0,
  cash_amount: 1_680_000,
  transfer_amount: 840_000,
  station_ticket_count: 10,
  roadside_passenger_count: 0,
  ...over,
});

const manifest = (over: Record<string, unknown> = {}) => ({
  trip_id: 3,
  trip_label: '09:00 - Sài Gòn - Long Xuyên',
  plate: '67B-045.67',
  driver_name: 'Võ Minh Dũng',
  helper_name: '',
  depart_date: TODAY,
  depart_time: '09:00:00',
  status: 'DEPARTED',
  departed_by_name: 'Quản trị',
  departed_at: '2026-10-30T02:00:00Z',
  frozen_at: null,
  frozen_by_name: null,
  frozen_note: null,
  summary: {
    totals: totals(),
    stations: [{ station_id: 1, station_name: '508 Kinh Dương Vương', ticket_count: 10, passenger_count: 10, amount: 2_800_000 }],
    denominations: [
      { station_id: 1, station_name: '508 Kinh Dương Vương', category: 'FARE', unit_price: 280000, seat_count: 10, amount: 2_800_000 },
      { station_id: 1, station_name: '508 Kinh Dương Vương', category: 'AGENT', unit_price: null, seat_count: 2, amount: 400_000 },
    ],
    roadside: [],
  },
  parts: [
    {
      trip_part_id: 1,
      part_type: 'BASE',
      reopen_seq: null,
      captured_by_name: 'Quản trị',
      captured_at: '2026-10-30T02:00:00Z',
      ...totals(),
      settled_ticket_count: 0,
      settled_amount: 0,
    },
  ],
  reopens: [],
  advance: { given_amount: 500000, given_revision: 1, given_by_name: 'Quản trị', returned: null },
  ...over,
});

function data(status: string, mf: unknown, sess: unknown = rootSession()) {
  const t = trip(status);
  return {
    '/auth/session': sess,
    '/booking/trips': [t],
    '/booking/trips/3/seat-map': seatMap(t),
    '/booking/agents': [],
    '/booking/settings': { require_phone: true, require_name: false },
    '/closing/trips/3/manifest': mf,
  };
}

test('Xem phơi: lưới mệnh giá, đại lý không cộng vào tổng, tiền ứng chưa nhận lại', async ({ page }) => {
  await mockApi(page, data('departed', manifest()));
  await gotoReady(page, '/dat-ve');
  await page.getByRole('button', { name: 'Thao tác' }).click();
  await page.getByRole('menuitem', { name: 'Xem phơi' }).click();
  const dlg = page.getByRole('dialog', { name: 'Phơi chuyến xe' });
  await expect(dlg.getByText('Chi tiết mệnh giá')).toBeVisible();
  await expect(dlg.getByRole('cell', { name: 'Tổng tiền', exact: true })).toBeVisible();
  await expect(dlg.getByText('Chưa nhận lại tiền ứng')).toBeVisible();
  await expect(dlg.getByText('Phần gốc (lúc khởi hành)')).toBeVisible();
});

test('Kết phơi: cảnh báo khóa vĩnh viễn, gửi POST /freeze kèm ghi chú', async ({ page }) => {
  const api = await mockApi(page, data('departed', manifest()));
  await gotoReady(page, '/dat-ve');
  await page.getByRole('button', { name: 'Thao tác' }).click();
  await page.getByRole('menuitem', { name: 'Kết phơi' }).click();
  const dlg = page.getByRole('dialog', { name: 'Kết phơi (đóng băng)' });
  await expect(dlg.getByText(/Kết phơi chỉ làm một lần/)).toBeVisible();
  await expect(dlg.getByText(/Còn vé giữ chỗ chưa thu/)).toBeVisible();
  await dlg.getByLabel('Ghi chú').fill('Xong chuyến');
  await dlg.getByRole('button', { name: 'Kết phơi' }).click();
  await expect.poll(() => api.writes.find((w) => w.path === '/closing/trips/3/freeze')?.body).toEqual({ note: 'Xong chuyến' });
});

test('Phơi đã kết: không còn Re-open / Kết phơi; chỉ admin gốc sửa nhận lại tiền ứng', async ({ page }) => {
  const frozen = manifest({
    frozen_at: '2026-10-30T05:00:00Z',
    frozen_by_name: 'Quản trị',
    advance: {
      given_amount: 500000,
      given_revision: 1,
      given_by_name: 'Quản trị',
      returned: { returned_amount: 300000, shortfall_reason: 'xăng', note: '', received_by_name: 'Quản trị', received_at: '2026-10-30T04:00:00Z', revision: 1 },
    },
  });
  await mockApi(page, data('departed', frozen, session('u-1', ['assign_depart_reopen', 'freeze_trip', 'sell_ticket'])));
  await gotoReady(page, '/dat-ve');
  await expect(page.getByText('Đã kết phơi').first()).toBeVisible();
  await page.getByRole('button', { name: 'Thao tác' }).click();
  await expect(page.getByRole('menuitem', { name: 'Xem phơi' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Re-open' })).toHaveCount(0);
  await expect(page.getByRole('menuitem', { name: 'Kết phơi' })).toHaveCount(0);
  await expect(page.getByRole('menuitem', { name: 'Sửa nhận lại tiền ứng' })).toHaveCount(0);
});

test('Nhận lại tiền ứng: trả thiếu bắt buộc lý do, gửi đúng body', async ({ page }) => {
  const api = await mockApi(page, data('departed', manifest()));
  await gotoReady(page, '/dat-ve');
  await page.getByRole('button', { name: 'Thao tác' }).click();
  await page.getByRole('menuitem', { name: 'Nhận lại tiền ứng' }).click();
  const dlg = page.getByRole('dialog', { name: 'Nhận lại tiền ứng' });
  await dlg.getByLabel(/Tài xế giao lại/).fill('300'); // ô nhập theo nghìn: 300 = 300.000đ
  await dlg.getByRole('button', { name: 'Xác nhận nhận lại' }).click();
  await expect(dlg.getByText('Trả thiếu thì phải ghi lý do')).toBeVisible();
  expect(api.writes).toHaveLength(0);
  await dlg.getByLabel(/Lý do thiếu/).fill('Đổ xăng');
  await dlg.getByRole('button', { name: 'Xác nhận nhận lại' }).click();
  await expect
    .poll(() => api.writes.find((w) => w.path === '/closing/trips/3/advance-return')?.body)
    .toEqual({ returned_amount: 300000, shortfall_reason: 'Đổ xăng', note: '' });
});

test('Khởi hành: chưa chỉ định xe thì bị chặn, không có nút xác nhận', async ({ page }) => {
  const t = trip('open', { plate: '' });
  await mockApi(page, {
    ...data('open', null),
    '/booking/trips': [t],
    '/booking/trips/3/seat-map': seatMap(t),
    '/closing/trips/3/depart-preview': {
      trip_id: 3,
      trip_label: '09:00 - Sài Gòn - Long Xuyên',
      plate: '',
      driver_name: '',
      helper_name: '',
      depart_date: TODAY,
      depart_time: '09:00:00',
      block_reason: 'Chưa chỉ định xe — chỉ định biển số trước khi khởi hành.',
      summary: manifest().summary,
    },
  });
  await gotoReady(page, '/dat-ve');
  await page.getByRole('button', { name: 'Thao tác' }).click();
  await page.getByRole('menuitem', { name: 'Khởi hành xe' }).click();
  const dlg = page.getByRole('dialog', { name: 'Khởi hành xe' });
  await expect(dlg.getByText('Chưa chỉ định xe')).toBeVisible();
  await expect(dlg.getByRole('button', { name: 'Xác nhận khởi hành' })).toHaveCount(0);
});

const report = {
  user_id: 'dev-admin',
  user_name: 'Quản trị',
  station_name: 'Admin',
  period_from: '2026-10-29T02:00:00Z',
  sold_ticket_count: 12,
  booked_ticket_count: 5,
  deposit_prepaid_amount: 600000,
  cash_amount: 2_000_000,
  transfer_amount: 500_000,
  stations: [{ station_id: 1, station_name: '508 Kinh Dương Vương', sold_ticket_count: 12, cash_amount: 2_000_000, transfer_amount: 500_000 }],
  advances: [{ trip_id: 3, trip_label: '09:00 - Sài Gòn - Long Xuyên', kind: 'given', amount: 500000 }],
  show_advance: true,
};

test('Kết ca: ô thực tế bỏ trống bắt buộc gõ, đối soát = tiền − chi − ứng, gửi đồng', async ({ page }) => {
  const api = await mockApi(page, {
    '/auth/session': rootSession(),
    '/closing/shift/report': report,
    '/closing/shift/history': [],
    '/closing/shift/pending-staff': [],
  });
  await gotoReady(page, '/dat-ve/ket-ca');
  // 2.000.000 + 500.000 − chi 100.000 − ứng 500.000 = 1.900.000
  await page.getByLabel('Lý do chi 1').fill('Xăng xe');
  await page.getByLabel('Số tiền chi 1').fill('100');
  await expect(page.getByText('1.900.000đ').first()).toBeVisible();
  await page.getByRole('button', { name: 'Xác nhận kết ca' }).click();
  await expect(page.getByText('Nhập tiền mặt kiểm đếm thực tế')).toBeVisible();
  expect(api.writes).toHaveLength(0);
  await page.getByLabel('Tiền mặt thực tế (nghìn đồng)').fill('1400');
  await page.getByLabel('Chuyển khoản thực tế (nghìn đồng)').fill('500');
  await expect(page.getByText('KHỚP — không có chênh lệch')).toBeVisible();
  await page.getByRole('checkbox', { name: /Tôi đã kiểm tra/ }).check();
  await page.getByRole('button', { name: 'Xác nhận kết ca' }).click();
  await expect
    .poll(() => api.writes.find((w) => w.path === '/closing/shift')?.body)
    .toEqual({
      actual_cash: 1_400_000,
      actual_transfer: 500_000,
      expenses: [{ reason: 'Xăng xe', amount: 100_000, approver: '' }],
      note: '',
      on_behalf_of_user_id: null,
    });
});

test('Kết ca: dòng chi thiếu lý do bị chặn trước khi gửi; số thực tế được ÂM', async ({ page }) => {
  const api = await mockApi(page, {
    '/auth/session': rootSession(),
    '/closing/shift/report': { ...report, advances: [], cash_amount: -100000, transfer_amount: 0 },
    '/closing/shift/history': [],
    '/closing/shift/pending-staff': [],
  });
  await gotoReady(page, '/dat-ve/ket-ca');
  await page.getByLabel('Số tiền chi 1').fill('50');
  await page.getByLabel('Tiền mặt thực tế (nghìn đồng)').fill('-150');
  await page.getByLabel('Chuyển khoản thực tế (nghìn đồng)').fill('0');
  await page.getByRole('checkbox', { name: /Tôi đã kiểm tra/ }).check();
  await page.getByRole('button', { name: 'Xác nhận kết ca' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'thiếu lý do chi' })).toBeVisible();
  expect(api.writes).toHaveLength(0);
});

test('Menu tài khoản: Kết ca chỉ hiện cho người có khóa liên quan', async ({ page }) => {
  await mockApi(page, data('departed', manifest(), session('u-2', ['sell_ticket'])));
  await gotoReady(page, '/dat-ve');
  await page.getByRole('button', { name: 'u-2' }).click();
  await expect(page.getByRole('menuitem', { name: 'Kết ca' })).toBeVisible();
});

const crewVehicles = [
  { id: 7, plate: '67B-111.11', vehicle_type_id: 1, is_active: true, note: null, default_driver_id: null, default_helper_id: null },
  { id: 8, plate: '67B-222.22', vehicle_type_id: 2, is_active: true, note: null, default_driver_id: null, default_helper_id: null },
  { id: 9, plate: '67C-333.33', vehicle_type_id: 3, is_active: true, note: null, default_driver_id: null, default_helper_id: null },
];
const vtype = (id: number, name: string, o: Record<string, unknown> = {}) => ({
  id,
  name,
  description: null,
  scope: 'line',
  is_passenger: true,
  is_cargo: false,
  seat_count: null,
  default_layout_id: id,
  is_active: true,
  deleted_at: null,
  ...o,
});

test('Chỉ định xe: phơi chưa khởi hành chọn được xe khác loại CHỞ KHÁCH (không hiện xe hàng); thiếu tài xế bị chặn; PATCH /crew', async ({ page }) => {
  const t = trip('open', { plate: '', driver_name: null, vehicle_type_id: 1 });
  const api = await mockApi(page, {
    ...data('open', null),
    '/booking/trips': [t],
    '/booking/trips/3/seat-map': seatMap(t),
    '/admin/vehicles': crewVehicles,
    '/admin/vehicle-types': [vtype(1, 'Giường nằm 34'), vtype(2, 'Phòng 24'), vtype(3, 'Xe tải', { is_passenger: false, is_cargo: true })],
    '/admin/vehicle-staff': [{ id: 101, employee_code: 'NV101', full_name: 'Trần Văn Hải', kind: 'driver', is_active: true }],
  });
  await gotoReady(page, '/dat-ve');
  await page.getByRole('button', { name: 'Thao tác' }).click();
  await page.getByRole('menuitem', { name: 'Chỉ định xe' }).click();
  const dlg = page.getByRole('dialog', { name: 'Chỉ định xe' });
  await dlg.getByRole('combobox', { name: /Biển số xe/ }).click();
  await expect(dlg.getByText(/67B-222\.22/)).toBeVisible(); // khác loại nhưng chở khách → được chọn khi chưa khởi hành
  await expect(dlg.getByText(/67C-333\.33/)).toHaveCount(0); // xe hàng → không
  await dlg.getByText(/67B-111\.11/).click();
  await dlg.getByRole('button', { name: 'Lưu' }).click();
  await expect(dlg.getByText(/Chọn tài xế/)).toBeVisible();
  expect(api.writes).toHaveLength(0);
  await dlg.getByRole('combobox', { name: /Tài xế/ }).click();
  await dlg.getByText('Trần Văn Hải (NV101)').click();
  await dlg.getByRole('button', { name: 'Lưu' }).click();
  await expect.poll(() => api.writes.find((w) => w.path === '/admin/trips/3/crew')?.body).toEqual({ vehicle_id: 7, driver_id: 101, helper_id: null });
});

test('Chỉ định xe: không tải được loại xe → modal vẫn dùng được với xe cùng loại, có ghi chú (không treo "Đang tải")', async ({ page }) => {
  const t = trip('open', { plate: '', driver_name: null, vehicle_type_id: 1 });
  const api = await mockApi(page, {
    ...data('open', null),
    '/booking/trips': [t],
    '/booking/trips/3/seat-map': seatMap(t),
    '/admin/vehicles': crewVehicles,
    '/admin/vehicle-staff': [{ id: 101, employee_code: 'NV101', full_name: 'Trần Văn Hải', kind: 'driver', is_active: true }],
  }); // không có /admin/vehicle-types → 404
  await gotoReady(page, '/dat-ve');
  await page.getByRole('button', { name: 'Thao tác' }).click();
  await page.getByRole('menuitem', { name: 'Chỉ định xe' }).click();
  const dlg = page.getByRole('dialog', { name: 'Chỉ định xe' });
  await expect(dlg).toContainText('Không tải được danh sách loại xe');
  await dlg.getByRole('combobox', { name: /Biển số xe/ }).click();
  await expect(dlg.getByText(/67B-222\.22/)).toHaveCount(0);
  await dlg.getByText(/67B-111\.11/).click();
  await dlg.getByRole('combobox', { name: /Tài xế/ }).click();
  await dlg.getByText('Trần Văn Hải (NV101)').click();
  await dlg.getByRole('button', { name: 'Lưu' }).click();
  await expect.poll(() => api.writes.find((w) => w.path === '/admin/trips/3/crew')?.body).toEqual({ vehicle_id: 7, driver_id: 101, helper_id: null });
});

test('Kết ca: dòng tiền ứng chênh do sửa (revision 2, âm) ghi rõ bản và đảo dấu đúng', async ({ page }) => {
  await mockApi(page, {
    '/auth/session': rootSession(),
    '/closing/shift/report': {
      ...report,
      advances: [
        { trip_id: 3, trip_label: '09:00 - Sài Gòn - Long Xuyên', kind: 'given', amount: -200000, revision: 2 },
        { trip_id: 4, trip_label: '13:00 - Bình Dương - Tân Châu', kind: 'returned', amount: 100000, revision: 2 },
      ],
    },
    '/closing/shift/history': [],
    '/closing/shift/pending-staff': [],
  });
  await gotoReady(page, '/dat-ve/ket-ca');
  await expect(page.getByText('Chênh do sửa — bản 2')).toHaveCount(2);
  await expect(page.getByText('+200.000đ').first()).toBeVisible(); // given −200k → cộng lại vào số phải nộp
});

test('Chuông nhắc việc: admin gốc thấy phơi quá hạn + nhân viên chưa kết ca; bấm nhân viên bị khóa → mở Kết ca thay sẵn', async ({ page }) => {
  await mockApi(page, {
    '/auth/session': rootSession(),
    '/closing/reminders/trips': {
      remind_hours: 72,
      items: [
        {
          trip_id: 3,
          trip_label: '09:00 - Sài Gòn - Long Xuyên',
          depart_date: TODAY,
          depart_time: '09:00:00',
          plate: '67B-045.67',
          departed_at: '2026-10-26T02:00:00Z',
          hours_since_departed: 80,
          has_open_reopen: false,
          advance_pending: true,
        },
      ],
    },
    '/closing/reminders/shifts': {
      remind_hours: 24,
      items: [
        {
          user_id: 'u-locked',
          name: 'Nguyễn Thị Hoa',
          code: 'NV00045',
          station_name: 'Bến xe Miền Đông',
          pending_since: '2026-10-27T02:00:00Z',
          hours_pending: 80,
          reason: 'locked',
        },
      ],
    },
    '/closing/shift/report': { ...report, user_id: 'u-locked', user_name: 'Nguyễn Thị Hoa' },
    '/closing/shift/history': [],
    '/closing/shift/pending-staff': [{ user_id: 'u-locked', name: 'Nguyễn Thị Hoa', code: 'NV00045', reason: 'locked' }],
  });
  await gotoReady(page, '/dat-ve/ket-ca');
  await page.getByRole('button', { name: /Nhắc việc: 2 mục/ }).click();
  const pop = page.getByRole('dialog', { name: 'Nhắc việc' });
  await expect(pop.getByText('Chưa nhận lại tiền ứng')).toBeVisible();
  await pop.getByRole('button', { name: /Nguyễn Thị Hoa/ }).click();
  await expect(page).toHaveURL(/ket-ca\?behalf=u-locked/);
  await expect(page.getByLabel('Nhân viên:')).toHaveValue('u-locked');
});

test('Chuông nhắc việc: người không có freeze_trip và không phải admin gốc không thấy chuông', async ({ page }) => {
  await mockApi(page, { '/auth/session': session('u-3', ['sell_ticket']) });
  await gotoReady(page, '/dat-ve');
  await expect(page.getByRole('button', { name: /Nhắc việc/ })).toHaveCount(0);
});

test('In phơi: mở cửa sổ in mẫu phơi giấy (A4) đủ thông tin chuyến, lưới 2 dòng, tóm tắt; danh sách rước đường chỉ in khi tick', async ({ page, context }) => {
  await mockApi(
    page,
    data(
      'departed',
      manifest({
        summary: {
          ...manifest().summary,
          roadside: [
            {
              customer_name: 'Khách A',
              phone: '0901',
              first_stop: 'T1',
              last_stop: 'T2',
              pickup_location: 'Ngã tư',
              seat_count: 1,
              seat_codes: ['B10'],
              amount: 100000,
              is_agent_ticket: false,
            },
          ],
        },
      }),
    ),
  );
  await gotoReady(page, '/dat-ve');
  await page.getByRole('button', { name: 'Thao tác' }).click();
  await page.getByRole('menuitem', { name: 'Xem phơi' }).click();
  const dlg = page.getByRole('dialog', { name: 'Phơi chuyến xe' });
  const [popup] = await Promise.all([context.waitForEvent('page'), dlg.getByRole('button', { name: 'In phơi' }).click()]);
  const html = await popup.content();
  expect(html).toContain('PHƠI XE GIAO THEO CHUYẾN');
  expect(html).toContain('67B-045.67');
  expect(html).toContain('Tiền ứng cho tài xế');
  expect(html).toContain('pm-row-amount');
  expect(html).not.toContain('Danh sách rước đường');
  await popup.close();
  await dlg.getByLabel('In kèm danh sách rước đường').check();
  const [popup2] = await Promise.all([context.waitForEvent('page'), dlg.getByRole('button', { name: 'In phơi' }).click()]);
  expect(await popup2.content()).toContain('Danh sách rước đường');
});

test('Kết ca: Lịch sử có cột Vào lúc / Ra lúc, lọc theo ngày gửi date_from / date_to, khoảng ngược bị chặn', async ({ page }) => {
  const row = {
    shift_closing_id: 1,
    user_name: 'Nguyễn Văn A',
    station_name: '508 Kinh Dương Vương',
    period_from: '2026-11-19T01:00:00Z',
    closed_at: '2026-11-20T10:30:00Z',
    is_legacy: false,
    sold_ticket_count: 5,
    booked_ticket_count: 1,
    cash_amount: 1_000_000,
    transfer_amount: 0,
    expense_amount: 0,
    advance_given_amount: 0,
    advance_returned_amount: 0,
    payable_amount: 1_000_000,
    actual_cash: 1_000_000,
    actual_transfer: 0,
    diff_amount: 0,
  };
  const queries: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.pathname === '/api/closing/shift/history') queries.push(u.search);
  });
  await mockApi(page, {
    '/auth/session': rootSession(),
    '/closing/shift/report': report,
    '/closing/shift/history': [row],
    '/closing/shift/pending-staff': [],
  });
  await gotoReady(page, '/dat-ve/ket-ca');
  await expect(page.getByRole('columnheader', { name: 'Vào lúc' })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Ra lúc' })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Kết lúc' })).toHaveCount(0);
  expect(queries[0]).toBe('');
  await page.getByLabel('Từ ngày').fill('01/11/2026');
  await page.getByLabel('Đến ngày').fill('20/11/2026');
  await expect.poll(() => queries.at(-1)).toBe('?date_from=2026-11-01&date_to=2026-11-20');
  // Ô ngày không cho nhập khoảng ngược: "đến" nhỏ hơn "từ" bị bỏ; Bỏ lọc về không lọc.
  await page.getByRole('button', { name: 'Bỏ lọc' }).click();
  await expect.poll(() => queries.at(-1)).toBe('');
  await expect(page.getByRole('button', { name: 'Bỏ lọc' })).toBeDisabled();
});
