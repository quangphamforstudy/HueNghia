import { describe, expect, it } from 'vitest';
import type { Session } from '@/entities/session';
import type { Employee, Station } from '@/entities/staff';
import type { QueryState } from '@/shared/api';
import { stationScope } from './stationScope';

const session = (root: boolean): Session => ({
  id: 's',
  expiresAt: '2099-01-01T00:00:00Z',
  permissions: [],
  grantablePermissions: [],
  user: { id: 'user-a', username: 'a', mustChangePassword: false, role: root ? { id: 0, code: 'admin', name: 'QT' } : { id: 2, code: 'staff', name: 'NV' } },
});
const ok = <T>(data: T): QueryState<T> => ({ status: 'success', data });
const stations: Station[] = [
  { id: 1, name: 'A', region: 'hue', regionName: 'Huế' },
  { id: 2, name: 'B', region: 'hue', regionName: 'Huế' },
  { id: 3, name: 'C', region: 'qt', regionName: 'Quảng Trị' },
  { id: 4, name: 'D', region: 'dn', regionName: 'Đà Nẵng' },
];
const me = { id: 7, userId: 'user-a', stationIds: [3], regionKeys: ['hue'] } as Employee;

describe('stationScope', () => {
  it('admin gốc không giới hạn', () => {
    expect(stationScope(session(true), { status: 'loading' }, { status: 'loading' })).toEqual({ kind: 'all' });
  });

  it('người thường: trạm gán lẻ HỢP trạm của khu vực đang gán, tra theo hồ sơ có user_id trùng', () => {
    const s = stationScope(session(false), ok([me]), ok(stations));
    expect(s.kind === 'limited' && [...s.ids].sort()).toEqual([1, 2, 3]);
  });

  it('không tìm thấy hồ sơ của mình → không gán được trạm nào; dữ liệu chưa tải xong → pending', () => {
    const s = stationScope(session(false), ok([]), ok(stations));
    expect(s.kind === 'limited' && s.ids.size).toBe(0);
    expect(stationScope(session(false), ok([me]), { status: 'loading' })).toEqual({ kind: 'pending' });
    expect(stationScope(session(false), { status: 'loading' }, ok(stations))).toEqual({ kind: 'pending' });
  });
});
