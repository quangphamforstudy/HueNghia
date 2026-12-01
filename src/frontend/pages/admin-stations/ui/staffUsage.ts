import { inUseMessage } from '@/shared/lib';
import type { Region, Station } from '@/entities/network';
import type { Employee } from '@/entities/staff';

/**
 * Chặn xoá khi còn nhân viên tham chiếu (FK employee_stations.station_id, employee_scope_regions → region). Ghép ở tầng page vì
 * entity network và staff không import lẫn nhau. Giao diện báo ngay; backend vẫn quyết định thật và trả 409 IN_USE.
 * Muốn ngừng dùng thì TẮT trạm: nhân viên giữ dòng gán nhưng trạm tắt không còn hiện ở form nhân viên.
 */

/** Trạm đang là trạm làm việc của nhân viên thì không xoá được. */
export function stationStaffBlock(station: Pick<Station, 'id' | 'name'>, employees: Pick<Employee, 'fullName' | 'stationIds'>[]): string | null {
  const names = employees.filter((e) => e.stationIds.includes(station.id)).map((e) => e.fullName);
  return names.length ? inUseMessage(`trạm "${station.name}"`, `đang có ${names.length} nhân viên làm việc`, names) : null;
}

/** Tỉnh đang nằm trong phạm vi xem của nhân viên (employee_scope_regions lưu mã tỉnh) thì không xoá được. */
export function regionStaffBlock(region: Pick<Region, 'code' | 'name'>, employees: Pick<Employee, 'fullName' | 'regionKeys'>[]): string | null {
  const names = employees.filter((e) => e.regionKeys.includes(region.code)).map((e) => e.fullName);
  return names.length ? inUseMessage(`tỉnh "${region.name}"`, `đang nằm trong phạm vi xem của ${names.length} nhân viên`, names) : null;
}
