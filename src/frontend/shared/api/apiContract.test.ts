import { afterEach, describe, expect, it, vi } from 'vitest';
import { accountApi } from '@/entities/account';
import { getSessionState, setAnonymous, setAuthenticated } from '@/entities/session';
import { staffApi } from '@/entities/staff';
import { transportApi } from '@/entities/transport';
import { describeError, setUnauthorizedHandler } from '@/shared/api';

/**
 * Hành vi lớp API khi chưa có/có backend — chuyển từ 17 kiểm tra của báo cáo audit. fetch được giả lập,
 * KHÔNG có dữ liệu giả trong app.
 */
type Call = { url: string; method: string; body: Record<string, unknown> | undefined };
let calls: Call[] = [];

function stub(make: () => Response) {
  calls = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined });
    return make();
  });
}
const json =
  (v: unknown, status = 200) =>
  () =>
    new Response(JSON.stringify(v), { status });
const login = () =>
  setAuthenticated({
    id: 's',
    expiresAt: '',
    permissions: [],
    grantablePermissions: [],
    user: { id: 'me', username: 'admin', mustChangePassword: false, role: { id: 0, code: 'admin', name: 'x' } },
  });
const messageOf = (p: Promise<unknown>) => p.then(() => 'NO ERROR', describeError);
const emp = {
  employeeTypeId: 2,
  fullName: 'A',
  phoneNumber: '',
  email: '',
  address: '',
  license: '',
  licenseExpiry: '',
  hiredDate: '',
  leftDate: '',
  statusCode: 'working',
  note: '',
  stationIds: [],
  primaryStationId: null,
  regionKeys: [],
  reason: '',
};

afterEach(() => {
  vi.unstubAllGlobals();
  setUnauthorizedHandler(null);
});

describe('xử lý lỗi API', () => {
  it('HTML thay JSON → chưa sẵn sàng', async () => {
    stub(() => new Response('<!doctype html>', { status: 200 }));
    expect(await messageOf(accountApi.listAccounts())).toContain('chưa sẵn sàng');
  });

  it('mất mạng → chưa kết nối', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(await messageOf(accountApi.listAccounts())).toContain('Chưa kết nối');
  });

  it('401 khi đang đăng nhập → xoá phiên', async () => {
    setUnauthorizedHandler(() => getSessionState().status === 'authenticated' && setAnonymous());
    login();
    stub(json({ error: { code: 'UNAUTH' } }, 401));
    await messageOf(staffApi.listEmployees());
    expect(getSessionState().status).toBe('anonymous');
  });

  it('403 → không có quyền; 409 → thông điệp của backend', async () => {
    stub(json({ error: { code: 'FORBIDDEN' } }, 403));
    expect(await messageOf(accountApi.setAccountActive('u1', false, 'x'))).toContain('không có quyền');
    stub(json({ error: { code: 'DUP', message: 'Tên tài khoản đã tồn tại' } }, 409));
    expect(await messageOf(accountApi.createAccount(5, 'a', 'p'))).toBe('Tên tài khoản đã tồn tại');
  });
});

describe('ánh xạ dữ liệu', () => {
  it('employees: cột nullable → rỗng; thiếu status_code → lỗi có tên trường', async () => {
    const row = {
      id: 3,
      employee_code: 'NV00001',
      employee_type_id: 2,
      full_name: 'Lan',
      phone_number: null,
      email: null,
      license: null,
      license_expiry: null,
      hired_date: '2026-10-01',
      left_date: null,
      status_code: 'working',
      note: null,
      created_at: null,
      user_id: null,
      username: null,
      station_ids: [],
      primary_station_id: null,
      region_keys: [],
    };
    stub(json([row]));
    const [e] = await staffApi.listEmployees();
    expect(e).toMatchObject({ employeeCode: 'NV00001', phoneNumber: '', userId: null, primaryStationId: null, stationIds: [] });
    stub(json([{ ...row, status_code: undefined }]));
    expect(await messageOf(staffApi.listEmployees())).toContain('"status_code"');
  });

  it('users: có employee_id, không còn role_id, SĐT, email; thiếu is_active → lỗi có tên trường', async () => {
    const user = {
      user_id: 'u1',
      employee_id: 5,
      username: 'lan',
      is_active: true,
      lock_reason: null,
      must_change_password: true,
      last_login_at: null,
      created_by: null,
      created_at: null,
    };
    stub(json([user]));
    expect((await accountApi.listAccounts())[0]).toEqual({
      id: 'u1',
      employeeId: 5,
      username: 'lan',
      isActive: true,
      lockReason: '',
      mustChangePassword: true,
      failedLoginLocked: false,
      lastLoginAt: null,
      createdBy: null,
      createdAt: null,
    });
    stub(json([{ ...user, is_active: undefined }]));
    expect(await messageOf(accountApi.listAccounts())).toContain('"is_active"');
  });
});

describe('dữ liệu gửi lên (không để frontend tự tạo mã chính thức)', () => {
  it('tạo nhân viên: không gửi user_id/employee_code; trường rỗng → null, kèm trạm và khu vực', async () => {
    stub(json({}, 201));
    await staffApi.createEmployee({ ...emp, fullName: ' A ', stationIds: [1, 2], primaryStationId: 2, regionKeys: ['hcm'] });
    const b = calls[0].body!;
    expect(b).not.toHaveProperty('user_id');
    expect(b).not.toHaveProperty('employee_code');
    expect(b).toMatchObject({ full_name: 'A', license: null, email: null, station_ids: [1, 2], primary_station_id: 2, region_keys: ['hcm'], reason: null });
  });

  it('sửa nhân viên: PATCH kèm status_code, left_date và lý do', async () => {
    stub(json({}));
    await staffApi.updateEmployee(9, { ...emp, statusCode: 'left', leftDate: '2026-10-16', reason: ' Nghỉ ' });
    expect(calls[0]).toMatchObject({ method: 'PATCH', url: expect.stringContaining('/admin/employees/9') });
    expect(calls[0].body).toMatchObject({ status_code: 'left', left_date: '2026-10-16', reason: 'Nghỉ' });
  });

  it('tạo tài khoản: chỉ employee_id, username trim, password (không gửi SĐT, email, vai trò, trạng thái)', async () => {
    stub(json({}, 201));
    await accountApi.createAccount(9, ' lan.td ', 'Tmp#123');
    expect(calls[0].body).toEqual({ employee_id: 9, username: 'lan.td', password: 'Tmp#123' });
  });

  it('khóa tài khoản: gửi is_active = false kèm lý do (trim); mở khóa không gửi lý do', async () => {
    stub(json({}));
    await accountApi.setAccountActive('u1', false, ' Nghi lộ mật khẩu ');
    await accountApi.setAccountActive('u1', true);
    expect(calls[0]).toMatchObject({
      method: 'PATCH',
      url: expect.stringContaining('/admin/users/u1/status'),
      body: { is_active: false, reason: 'Nghi lộ mật khẩu' },
    });
    expect(calls[1].body).toEqual({ is_active: true });
  });

  it('sửa tài khoản: gửi username; mật khẩu trống thì không gửi; không gửi trạng thái', async () => {
    stub(json({}));
    await accountApi.updateAccount('u1', { username: ' lan.moi ', password: '' });
    await accountApi.updateAccount('u1', { username: 'lan.moi', password: 'Moi#1234' });
    expect(calls.map((c) => c.body)).toEqual([{ username: 'lan.moi' }, { username: 'lan.moi', password: 'Moi#1234' }]);
  });
});

describe('số ghế không lưu bản sao (transport)', () => {
  // Dữ liệu giả chỉ được đăng ký ở app/index.tsx nên test gọi thẳng API vận tải mà không phụ thuộc .env.local.
  const load = async () => transportApi;
  const type = { name: 'T', description: '', scope: 'line' as const, isPassenger: true, isCargo: false, seatCount: 34, defaultLayoutId: null, amenities: [] as string[], isActive: true };

  it('loại xe có sơ đồ → seat_count = null; không sơ đồ → số nhập tay; không chở khách → 0', async () => {
    const api = await load();
    stub(json({}, 201));
    await api.createVehicleType({ ...type, defaultLayoutId: 1 });
    await api.createVehicleType({ ...type, scope: 'shuttle', seatCount: 7 });
    await api.createVehicleType({ ...type, isPassenger: false, isCargo: true });
    expect(calls.map((c) => c.body?.seat_count)).toEqual([null, 7, 0]);
  });

  it('loại xe gửi kèm danh sách tiện nghi (amenities)', async () => {
    const api = await load();
    stub(json({}, 201));
    await api.createVehicleType({ ...type, amenities: ['Wifi', 'Sạc USB'] });
    expect(calls[0].body?.amenities).toEqual(['Wifi', 'Sạc USB']);
  });

  it('sửa loại xe: xoá mềm/khôi phục đi CÙNG yêu cầu sửa (is_deleted), không gửi khi không đổi', async () => {
    const api = await load();
    stub(json({}));
    await api.updateVehicleType(1, type);
    await api.updateVehicleType(1, type, true);
    await api.updateVehicleType(1, type, false);
    expect(calls.map((c) => [c.method, c.url.endsWith('/admin/vehicle-types/1')])).toEqual([
      ['PATCH', true],
      ['PATCH', true],
      ['PATCH', true],
    ]);
    expect(calls[0].body).not.toHaveProperty('is_deleted');
    expect(calls.map((c) => c.body?.is_deleted)).toEqual([undefined, true, false]);
    expect(calls).toHaveLength(3); // mỗi lần lưu đúng 1 request
  });

  it('xe: không gửi seat_count', async () => {
    const api = await load();
    stub(json({ id: 1, plate: 'A', vehicle_type_id: 1, is_active: true }, 201));
    await api.createVehicle({ plate: '51b 1', vehicleTypeId: 1, isActive: true, note: '', defaultDriverId: null, defaultHelperId: null });
    for (const col of ['seat_count', 'layout_id', 'driver_seat_label', 'driver_seat_hidden']) expect(calls[0].body).not.toHaveProperty(col);
    expect(calls[0].body).toMatchObject({ plate: '51B1' });
  });
});
