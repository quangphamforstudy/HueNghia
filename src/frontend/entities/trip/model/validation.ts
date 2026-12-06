import type { TemplateInput, TripInput, TripPlanInput } from './types';

/** Khoảng thời lượng chạy backend nhận (phút). */
export const MIN_DURATION_MIN = 1;
export const MAX_DURATION_MIN = 7200;

/** Kiểm tra form theo NOT NULL của ERD. Ràng buộc chéo (trạm thuộc tỉnh của hướng, tài xế đúng loại…) backend chặn cuối (422). */
export type Errors<F extends string> = Partial<Record<F, string>>;

export type TripPlanField = 'directionId' | 'routeId' | 'fromStationId' | 'toStationId' | 'departTime' | 'vehicleTypeId' | 'name' | 'durationMin';
export type TripField = TripPlanField | 'departDate';

function validatePlan(f: TripPlanInput): Errors<TripPlanField> {
  const e: Errors<TripPlanField> = {};
  if (f.directionId == null) e.directionId = 'Vui lòng chọn hướng đi.';
  if (f.fromStationId == null) e.fromStationId = 'Vui lòng chọn trạm đi.';
  if (f.toStationId == null) e.toStationId = 'Vui lòng chọn trạm đến.';
  else if (f.toStationId === f.fromStationId) e.toStationId = 'Trạm đến phải khác trạm đi.';
  if (f.directionId != null && f.routeId == null) e.routeId = 'Hướng này chưa có tuyến đang hoạt động — thêm ở màn "Tuyến xe".';
  if (!/^\d{2}:\d{2}$/.test(f.departTime)) e.departTime = 'Vui lòng nhập giờ khởi hành.';
  if (f.vehicleTypeId == null) e.vehicleTypeId = 'Vui lòng chọn loại xe.';
  if (!f.name.trim()) e.name = 'Vui lòng nhập tên phơi.';
  if (f.durationMin != null && (!Number.isInteger(f.durationMin) || f.durationMin < MIN_DURATION_MIN || f.durationMin > MAX_DURATION_MIN))
    e.durationMin = `Thời lượng là số phút nguyên từ ${MIN_DURATION_MIN} đến ${MAX_DURATION_MIN}, hoặc để trống.`;
  return e;
}

export function validateTrip(f: TripInput): Errors<TripField> {
  const e: Errors<TripField> = validatePlan(f);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.departDate)) e.departDate = 'Vui lòng chọn ngày khởi hành.';
  return e;
}

export const validateTemplate = (f: TemplateInput): Errors<TripPlanField> => validatePlan(f);
