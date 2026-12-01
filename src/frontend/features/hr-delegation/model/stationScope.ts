import { isRootAdmin } from '@/entities/session';
import type { Session } from '@/entities/session';
import { visibleStationIds } from '@/entities/staff';
import type { Employee, Station } from '@/entities/staff';
import type { QueryState } from '@/shared/api';

/**
 * Phạm vi gán trạm / khu vực của người đang đăng nhập (ERD quy tắc g): trạm, khu vực gán cho người khác phải nằm trong tập trạm
 * xem được của chính mình (trạm gán lẻ HỢP trạm active của khu vực đang gán).
 *  - `all`: admin gốc, không giới hạn.
 *  - `limited`: id các trạm xem được (rỗng = không gán thêm được trạm nào).
 *  - `pending`: danh sách nhân viên / trạm chưa tải xong hoặc lỗi.
 * Phiên chưa mang trạm nên tra theo hồ sơ có user_id trùng người đăng nhập. Frontend chỉ khoá lựa chọn — backend kiểm lại khi lưu.
 */
export type StationScope = { kind: 'all' } | { kind: 'pending' } | { kind: 'limited'; ids: ReadonlySet<number> };

export function stationScope(session: Session | null, employees: QueryState<Employee[]>, stations: QueryState<Station[]>): StationScope {
  if (session && isRootAdmin(session)) return { kind: 'all' };
  if (!session) return { kind: 'limited', ids: new Set() };
  if (employees.status !== 'success' || stations.status !== 'success') return { kind: 'pending' };
  const me = employees.data.find((e) => e.userId === session.user.id);
  return { kind: 'limited', ids: new Set(me ? visibleStationIds(me.stationIds, me.regionKeys, stations.data) : []) };
}
