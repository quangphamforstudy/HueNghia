import { asRows, defineQuery, optNum, optStr, reqNum, reqStr, request } from '@/shared/api';
import type { Row } from '@/shared/api';

/**
 * API Thống kê nhân sự — backend tổng hợp sẵn từ các module Phơi xe / Trung chuyển (chưa có
 * trong ERD M08/M09). Trang chỉ hiển thị, không tự tính. HỢP ĐỒNG ĐỀ XUẤT cho backend.
 */

function qs(params: Record<string, string>): string {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v));
  const s = q.toString();
  return s ? `?${s}` : '';
}

export interface TripCountRow {
  employeeId: number;
  employeeCode: string;
  fullName: string;
  phoneNumber: string;
  lineTrips: number;
  shuttleLegs: number;
}

// line_trips / shuttle_legs: không áp dụng thì không trả (phụ xe không có trung chuyển) → coi là 0 có chủ đích;
// có giá trị mà sai kiểu vẫn báo lỗi.
const toTripRow = (r: Row): TripCountRow => ({
  employeeId: reqNum(r, 'employee_id'),
  employeeCode: reqStr(r, 'employee_code'),
  fullName: reqStr(r, 'full_name'),
  phoneNumber: optStr(r, 'phone_number'),
  lineTrips: optNum(r, 'line_trips') ?? 0,
  shuttleLegs: optNum(r, 'shuttle_legs') ?? 0,
});

/**
 * GET /admin/hr-stats/trips?kind=driver|helper&from&to&region&station → [{ employee_id, employee_code, full_name, phone_number, line_trips, shuttle_legs }]
 * Ai có mặt trong danh sách (ERD_NhanSu v3.2, mục THỐNG KÊ NHÂN SỰ, chủ chốt 31/10/2026): nhân viên TỪNG được gán làm tài xế (kind=driver: phơi tuyến + trung chuyển)
 * hoặc lơ xe (kind=helper: phơi tuyến), xét trên TOÀN BỘ lịch sử gán, không bó trong from/to. Người không có chuyến trong from/to vẫn được trả với line_trips = 0
 * và shuttle_legs = 0 (frontend hiện số 0, không ẩn). region (mã khu vực, region.code) và station (station_id) lọc NGƯỜI theo trạm làm việc đang áp dụng của nhân viên
 * (trạm gán lẻ HỢP trạm active của khu vực đang gán, ERD_NhanSu mục PHẠM VI DỮ LIỆU), không lọc theo trạm của chuyến; có cả hai thì phải thỏa cả hai.
 * from/to lọc theo trips.depart_date; đếm theo employees.id; phơi hủy không tính. line_trips / shuttle_legs
 * không áp dụng thì có thể bỏ (frontend coi là 0).
 */
export interface TripFilters {
  from: string;
  to: string;
  /** Mã khu vực (region.code); '' = tất cả. */
  region: string;
  /** station_id; '' = tất cả. */
  station: string;
}
export async function listTripCounts(kind: 'driver' | 'helper', f: TripFilters, signal?: AbortSignal): Promise<TripCountRow[]> {
  return asRows(await request(`/admin/hr-stats/trips${qs({ kind, from: f.from, to: f.to, region: f.region, station: f.station })}`, { signal })).map(toTripRow);
}

/** Số chuyến theo tài xế / phụ xe — khoá chỉ gồm đúng các tham số gửi lên API; staleTime 0: mỗi lần mở đều tải lại (vẫn hiện ngay bản cũ). */
export const tripCountsQuery = (kind: 'driver' | 'helper', f: TripFilters) => {
  const filters = { from: f.from, to: f.to, region: f.region, station: f.station };
  return defineQuery({ queryKey: ['staffStats', 'tripCounts', kind, filters], queryFn: ({ signal }) => listTripCounts(kind, filters, signal), staleTime: 0 });
};
