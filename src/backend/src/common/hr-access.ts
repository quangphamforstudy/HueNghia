// Quy tắc "ai được sửa ai" và phạm vi dữ liệu của module Nhân sự (ERD v3.1 mục AI SỬA AI, TRẦN ỦY QUYỀN, PHẠM VI DỮ LIỆU) — phần cần truy vấn DB.
// Mỗi hàm tự quyết định (không tin giao diện); admin gốc (users.is_root) không bị giới hạn.
import type { Db } from '../prisma.service';
import { forbidden } from './api-error';
import type { AuthCtx } from './auth';
import { minus } from './hr-rules';

/** Màn nhân sự nào cũng cần đọc danh mục quyền / loại nhân viên (form nhân viên, tài khoản, thống kê). */
export const HR_READ = ['manage_hr', 'manage_accounts', 'view_staff_stats'] as const;

/** Quyền của một loại nhân viên (employee_type_permissions). */
export async function typePermissions(db: Db, typeId: number): Promise<string[]> {
  return (await db.employeeTypePermission.findMany({ where: { employee_type_id: typeId } })).map((p) => p.permission_key);
}

/** Loại nhóm HR = loại có ít nhất một quyền mang protects_holder (manage_hr, manage_accounts). Người thuộc loại này thuộc NHÓM ĐƯỢC BẢO VỆ: chỉ admin gốc sửa. */
export async function isProtectedType(db: Db, typeId: number): Promise<boolean> {
  return (await db.employeeTypePermission.count({ where: { employee_type_id: typeId, permission: { protects_holder: true } } })) > 0;
}

/** Tập id trạm người thao tác xem được = trạm gán lẻ đang áp dụng HỢP trạm đang bật của khu vực đang gán. null = mọi trạm (admin gốc). */
export async function visibleStationIds(db: Db, ctx: AuthCtx): Promise<Set<number> | null> {
  if (ctx.isAdmin) return null;
  if (ctx.employeeId == null) return new Set();
  const employee_id = BigInt(ctx.employeeId);
  const [own, byRegion] = await Promise.all([
    db.employeeStation.findMany({ where: { employee_id, valid_to: null }, select: { station_id: true } }),
    db.station.findMany({ where: { active: true, region: { employeeScopeRegions: { some: { employee_id, valid_to: null } } } }, select: { id: true } }),
  ]);
  return new Set([...own.map((r) => Number(r.station_id)), ...byRegion.map((s) => Number(s.id))]);
}

/** ERD g: trạm và khu vực gán cho người khác phải nằm trong tập trạm xem được của người thao tác (khu vực: mọi trạm đang bật của nó). */
export async function assertScope(db: Db, ctx: AuthCtx, stationIds: number[], regionIds: number[]) {
  const visible = await visibleStationIds(db, ctx);
  if (!visible) return;
  if (stationIds.some((id) => !visible.has(id))) throw forbidden('Bạn chỉ được gán trạm nằm trong phạm vi xem của chính mình.');
  if (!regionIds.length) return;
  const stations = await db.station.findMany({ where: { active: true, region_id: { in: regionIds.map(BigInt) } }, select: { id: true } });
  if (stations.some((s) => !visible.has(Number(s.id)))) throw forbidden('Bạn chỉ được gán khu vực mà mọi trạm đang bật của khu vực đó nằm trong phạm vi xem của chính mình.');
}

/** ERD e (trần ủy quyền): quyền được THÊM khi gán / đổi loại phải nằm trong employee_type_grantable_permissions của loại người thao tác. */
export async function assertCeiling(db: Db, ctx: AuthCtx, added: string[]) {
  if (ctx.isAdmin || !added.length) return;
  const mine = ctx.employeeId == null ? [] : (await db.employeeTypeGrantable.findMany({ where: { type: { employees: { some: { id: BigInt(ctx.employeeId) } } } } })).map((g) => g.permission_key);
  const over = minus(added, mine);
  if (over.length) throw forbidden(`Bạn không được phép cấp quyền: ${over.join(', ')}.`);
}

/** Chỉ admin gốc. */
export function assertRoot(ctx: AuthCtx, message: string) {
  if (!ctx.isAdmin) throw forbidden(message);
}
