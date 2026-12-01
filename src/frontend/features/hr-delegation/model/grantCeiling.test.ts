import { describe, expect, it } from 'vitest';
import type { Session } from '@/entities/session';
import { grantCeiling } from './grantCeiling';

const session = (root: boolean, grantable: string[] = []): Session => ({
  id: 's',
  expiresAt: '2099-01-01T00:00:00Z',
  permissions: [],
  grantablePermissions: grantable,
  user: { id: 'user-a', username: 'a', mustChangePassword: false, role: root ? { id: 0, code: 'admin', name: 'QT' } : { id: 2, code: 'staff', name: 'NV' } },
});

describe('grantCeiling', () => {
  it('admin gốc không giới hạn', () => {
    expect(grantCeiling(session(true))).toEqual({ kind: 'all' });
  });
  it('người khác: đúng grantable_permissions của phiên', () => {
    const c = grantCeiling(session(false, ['sell_ticket', 'book_ticket']));
    expect(c.kind === 'limited' && [...c.keys]).toEqual(['sell_ticket', 'book_ticket']);
  });
  it('phiên không có quyền được cấp / chưa đăng nhập → không cấp được gì', () => {
    const c = grantCeiling(session(false));
    expect(c.kind === 'limited' && c.keys.size).toBe(0);
    const none = grantCeiling(null);
    expect(none.kind === 'limited' && none.keys.size).toBe(0);
  });
});
