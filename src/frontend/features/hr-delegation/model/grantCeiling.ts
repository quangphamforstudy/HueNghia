import { isRootAdmin } from '@/entities/session';
import type { Session } from '@/entities/session';

/**
 * Trần ủy quyền của người đang đăng nhập (ERD quy tắc e, n):
 *  - `all`: admin gốc, không giới hạn.
 *  - `limited`: quyền được phép cấp cho người khác = `grantable_permissions` backend trả sẵn trong phiên (C2; rỗng = không cấp được gì).
 */
export type GrantCeiling = { kind: 'all' } | { kind: 'limited'; keys: ReadonlySet<string> };

export function grantCeiling(session: Session | null): GrantCeiling {
  if (session && isRootAdmin(session)) return { kind: 'all' };
  return { kind: 'limited', keys: new Set(session?.grantablePermissions ?? []) };
}
