/** Quá giờ chạy bao lâu mà vẫn chưa bấm Khởi hành thì coi như đã qua (phơi xếp xuống cuối danh sách, hiện nhãn "Chưa khởi hành"). */
export const TRIP_OVERDUE_MS = 2 * 60 * 60 * 1000;

/** Giờ chạy của phơi (giờ máy, ms) từ ngày YYYY-MM-DD và giờ HH:MM[:SS]. */
export const departAtMs = (departDate: string, departTime: string): number => new Date(`${departDate}T${departTime.slice(0, 5)}:00`).getTime();

/** Đã quá giờ chạy hơn TRIP_OVERDUE_MS (chưa xét trạng thái phơi). */
export const isPastDepartTime = (departDate: string, departTime: string, now: number): boolean => now - departAtMs(departDate, departTime) > TRIP_OVERDUE_MS;

export const NOT_DEPARTED_LABEL = 'Chưa chạy';
