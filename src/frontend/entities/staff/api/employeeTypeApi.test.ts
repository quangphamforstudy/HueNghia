import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { describeError } from '@/shared/api';
import * as api from './employeeTypeApi';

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
const messageOf = (p: Promise<unknown>) => p.then(() => 'NO ERROR', describeError);

const typeRow = {
  id: 7,
  code: 'ticket_office',
  name: 'Phòng vé',
  requires_license: true,
  is_active: true,
  note: null,
  created_at: null,
  permissions: ['a'],
  grantable_permissions: ['b'],
  employee_count: 2,
};
const input = {
  name: ' Tổng đài ',
  requiresLicense: true,
  isActive: true,
  note: '',
  permissions: ['x'],
  grantablePermissions: ['y'],
} as const;
const body = { ...input, permissions: [...input.permissions], grantablePermissions: [...input.grantablePermissions] };

afterEach(() => vi.unstubAllGlobals());

describe('ánh xạ loại nhân viên và danh mục quyền', () => {
  it('loại nhân viên: đủ trường, cột nullable → rỗng', async () => {
    stub(json([typeRow]));
    const [t] = await api.listEmployeeTypes();
    expect(t).toMatchObject({ id: 7, requiresLicense: true, isActive: true, note: '', permissions: ['a'], grantablePermissions: ['b'], employeeCount: 2 });
    expect(calls[0].url).toContain('/admin/employee-types');
  });

  it('thiếu employee_count → lỗi có tên trường; loại 0 quyền đọc được', async () => {
    stub(json([{ ...typeRow, employee_count: undefined }]));
    expect(await messageOf(api.listEmployeeTypes())).toContain('"employee_count"');
    stub(json([{ ...typeRow, permissions: [] }]));
    expect((await api.listEmployeeTypes())[0]).toMatchObject({ permissions: [] });
  });

  it('quyền: protects_holder; chưa có backend (HTML) → "chưa sẵn sàng"', async () => {
    stub(json([{ key: 'manage_hr', group_key: 'hr_system', label: 'Quản lý nhân sự', description: null, protects_holder: true, sort_order: 1 }]));
    expect((await api.listCatalogPermissions())[0]).toMatchObject({ protectsHolder: true, description: '' });
    stub(() => new Response('<!doctype html>', { status: 200 }));
    expect(await messageOf(api.listCatalogGroups())).toContain('chưa sẵn sàng');
  });
});

describe('dữ liệu gửi lên', () => {
  it('tạo: KHÔNG gửi mã (backend sinh từ tên), gửi tên, cờ và quyền', async () => {
    stub(json({}, 201));
    await api.createEmployeeType(body);
    expect(calls[0]).toMatchObject({ method: 'POST' });
    expect(calls[0].body).toEqual({
      name: 'Tổng đài',
      requires_license: true,
      is_active: true,
      note: null,
      permissions: ['x'],
      grantable_permissions: ['y'],
    });
  });

  it('sửa: không gửi mã', async () => {
    stub(json({}));
    await api.updateEmployeeType(7, body);
    expect(calls[0].method).toBe('PATCH');
    expect(calls[0].body).not.toHaveProperty('code');
    expect(calls[0].body).toMatchObject({ requires_license: true });
  });

  it('409 của backend hiện nguyên thông điệp', async () => {
    stub(json({ error: { code: 'NAME_EXISTS', message: 'Tên loại nhân viên đã tồn tại.' } }, 409));
    expect(await messageOf(api.createEmployeeType(body))).toBe('Tên loại nhân viên đã tồn tại.');
  });
});

describe('kho cục bộ (chưa kết nối backend) khớp hợp đồng', () => {
  // Nạp lại module để mỗi test một bản dữ liệu mới; describeError lấy cùng lúc để cùng một lớp ApiError với lớp mà kho ném ra.
  let local: typeof api;
  let localMessageOf: (p: Promise<unknown>) => Promise<string>;
  let resetInterceptor: () => void;
  beforeEach(async () => {
    vi.resetModules();
    vi.unstubAllGlobals();
    vi.stubGlobal('fetch', () => Promise.reject(new Error('Không được gọi mạng')));
    local = await import('./employeeTypeApi');
    const shared = await import('@/shared/api');
    // Như app/index.tsx khi dev có VITE_DEV_MOCK_DATA: kho cục bộ trả lời qua bộ chặn request.
    const { handleEmployeeTypeRequest } = await import('./employeeTypeStore');
    shared.setRequestInterceptor(handleEmployeeTypeRequest);
    resetInterceptor = () => shared.setRequestInterceptor(null);
    localMessageOf = (p) => p.then(() => 'NO ERROR', shared.describeError);
  });
  afterEach(() => resetInterceptor());

  it('không gọi mạng; đọc được loại, nhóm quyền, quyền qua đúng hàm ánh xạ', async () => {
    const types = await local.listEmployeeTypes();
    expect(types.length).toBeGreaterThan(5);
    expect(types.find((t) => t.code === 'driver')).toMatchObject({ requiresLicense: true });
    expect((await local.listCatalogPermissions()).some((p) => p.protectsHolder)).toBe(true);
    expect((await local.listCatalogGroups()).length).toBeGreaterThan(0);
    expect(types.some((t) => t.permissions.length === 0)).toBe(true);
  });

  it('tạo / sửa: mã sinh từ tên; tên trùng bị từ chối; quyền được phép cấp bỏ quyền được bảo vệ; loại thường không có quyền được phép cấp', async () => {
    const make = (over: object) => ({ ...body, name: 'Loại mới', ...over });
    await local.createEmployeeType(make({ permissions: ['book_ticket', 'manage_hr'], grantablePermissions: ['book_ticket', 'manage_hr'] }));
    const created = (await local.listEmployeeTypes()).find((t) => t.code === 'loai_moi');
    expect(created?.permissions).toEqual(['book_ticket', 'manage_hr']);
    expect(created?.grantablePermissions).toEqual(['book_ticket']);
    expect(await localMessageOf(local.createEmployeeType(make({ name: 'Loại mới ' })))).toContain('đã tồn tại');
    if (!created) throw new Error('thiếu dữ liệu mẫu');
    await local.updateEmployeeType(created.id, { ...body, name: 'Loại mới (đổi tên)' });
    expect((await local.listEmployeeTypes()).find((t) => t.id === created.id)?.name).toBe('Loại mới (đổi tên)');
  });
});
