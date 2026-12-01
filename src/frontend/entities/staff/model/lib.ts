import { toLocalDateStr } from '@/shared/lib';
import type { Employee, EmployeeInput, EmploymentStatus, Station } from './types';
import { STATUS_WORKING } from './types';

/** Các mã khu vực có trạm, giữ thứ tự backend trả (thứ tự tỉnh trên quãng đường). */
export const regionKeysOf = (stations: Station[]) => [...new Set(stations.map((s) => s.region).filter(Boolean))];

/** Tên khu vực theo mã; khu vực không còn trạm active thì hiện mã. */
export const regionLabel = (stations: Station[], key: string) => stations.find((s) => s.region === key)?.regionName || key;

/**
 * Trạm xem được (cũng là trạm làm việc được) theo ERD: trạm gán lẻ (employee_stations) HỢP trạm active của các khu vực đang gán
 * (employee_scope_regions). Dùng để HIỂN THỊ — form tick đúng tập này, trạm mới của khu vực tự hiện mà không ghi gì vào dữ liệu.
 */
export function visibleStationIds(stationIds: number[], regionKeys: string[], stations: Station[]): number[] {
  return [...new Set([...stationIds, ...stations.filter((s) => regionKeys.includes(s.region)).map((s) => s.id)])];
}

/**
 * Nhân viên có làm việc ở trạm `stationId` không — cùng tập với visibleStationIds (trạm gán lẻ HỢP trạm của khu vực đang gán).
 * Dùng cho bộ lọc Trạm ở trang Tài khoản và Quản lý nhân viên để khớp đúng danh sách trạm làm việc hiển thị.
 */
export function worksAtStation(stationIds: number[], regionKeys: string[], stationId: number, stations: Station[]): boolean {
  if (stationIds.includes(stationId)) return true;
  const region = stations.find((s) => s.id === stationId)?.region;
  return region !== undefined && regionKeys.includes(region);
}

/**
 * Ngược lại của visibleStationIds — tập trạm đang tick → dòng employee_stations cần LƯU: bỏ trạm đã nằm trong khu vực đang gán
 * (khu vực tự phủ), trừ trạm chính vì is_primary nằm trên dòng employee_stations nên trạm chính luôn có dòng riêng.
 */
export function storedStationIds(tickedIds: number[], primaryStationId: number | null, regionKeys: string[], stations: Station[]): number[] {
  const covered = new Set(stations.filter((s) => regionKeys.includes(s.region)).map((s) => s.id));
  return tickedIds.filter((id) => !covered.has(id) || id === primaryStationId);
}

/**
 * ERD quy tắc g — người thao tác chỉ THÊM được trạm / khu vực trong phạm vi xem của mình (`scope`, null = không giới hạn); bỏ bớt
 * thì luôn được. `original` = trạm gán lẻ + khu vực hiện có của hồ sơ đang sửa (thêm mới: rỗng).
 * Lý do khoá ô trạm `id`, null = đổi được:
 *  - trạm ngoài phạm vi mà hồ sơ chưa gán lẻ → không tick thêm được (trạm đã gán lẻ thì vẫn bỏ / tick lại được);
 *  - khu vực hồ sơ đang gán có trạm ngoài phạm vi → khoá cả khu vực: bỏ một trạm làm khu vực tách thành các trạm gán lẻ,
 *    tức THÊM trạm ngoài phạm vi (backend từ chối).
 */
export function stationLockReason(
  id: number,
  scope: ReadonlySet<number> | null,
  original: { stationIds: number[]; regionKeys: string[] },
  stations: Station[],
): string | null {
  if (!scope) return null;
  const region = stations.find((s) => s.id === id)?.region;
  if (region && original.regionKeys.includes(region) && stations.some((s) => s.region === region && !scope.has(s.id))) {
    return 'Khu vực này có trạm ngoài phạm vi xem của bạn';
  }
  return scope.has(id) || original.stationIds.includes(id) ? null : 'Ngoài phạm vi xem của bạn';
}

/** Gán được khu vực `region` không: hồ sơ đã có sẵn, hoặc mọi trạm active của khu vực nằm trong phạm vi xem của người thao tác. */
export function canAssignRegion(region: string, scope: ReadonlySet<number> | null, originalRegionKeys: string[], stations: Station[]): boolean {
  return !scope || originalRegionKeys.includes(region) || stations.every((s) => s.region !== region || scope.has(s.id));
}

/** Hồ sơ đang có → dữ liệu form (`null` = thêm mới: ngày vào hôm nay, đang làm việc). Dùng cho form sửa hồ sơ và đổi trạng thái. */
export const toEmployeeInput = (e: Employee | null): EmployeeInput =>
  e
    ? {
        employeeTypeId: e.employeeTypeId,
        fullName: e.fullName,
        phoneNumber: e.phoneNumber,
        email: e.email,
        address: e.address,
        license: e.license,
        licenseExpiry: e.licenseExpiry,
        hiredDate: e.hiredDate,
        leftDate: e.leftDate,
        statusCode: e.statusCode,
        note: e.note,
        stationIds: e.stationIds,
        primaryStationId: e.primaryStationId,
        regionKeys: e.regionKeys,
        reason: '',
      }
    : {
        employeeTypeId: null,
        fullName: '',
        phoneNumber: '',
        email: '',
        address: '',
        license: '',
        licenseExpiry: '',
        hiredDate: toLocalDateStr(Date.now()),
        leftDate: '',
        statusCode: STATUS_WORKING,
        note: '',
        stationIds: [],
        primaryStationId: null,
        regionKeys: [],
        reason: '',
      };

/**
 * ERD quy tắc p: chỉ tạo tài khoản cho nhân viên ở trạng thái KHÔNG khoá đăng nhập (employment_statuses.locks_account = false).
 * `statuses` = null (chưa tải danh mục trạng thái) → chỉ cho trạng thái working, vì working luôn không khoá. Dùng chung cho trang Tài khoản
 * và trang Quản lý nhân viên; backend vẫn kiểm lại.
 */
export function canHaveAccount(e: Pick<Employee, 'statusCode'>, statuses: readonly EmploymentStatus[] | null): boolean {
  if (!statuses) return e.statusCode === STATUS_WORKING;
  return !statuses.some((s) => s.code === e.statusCode && s.locksAccount);
}
