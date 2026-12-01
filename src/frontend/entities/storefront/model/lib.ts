import type { PassengerInput, SeatCell, SeatFloor, TripOffer, TripSearch } from './types';

/** Số ghế tối đa khách đặt trong một lần (chặn sớm ở giao diện; backend là nơi quyết định giới hạn thật — xem BACKEND_TODO). */
export const MAX_SEATS_PER_BOOKING = 6;

/** Thời lượng phút → "6h" / "5h30" (không có thời lượng → rỗng). */
export function formatDuration(min: number | null): string {
  if (min == null || min <= 0) return '';
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h === 0) return `${m} phút`;
  return m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`;
}

/** Giờ đến = giờ đi + thời lượng; `nextDay` khi sang ngày kế tiếp. Chưa có thời lượng → null. */
export function arriveAt(departTime: string, durationMin: number | null): { time: string; nextDay: boolean } | null {
  if (durationMin == null || durationMin <= 0) return null;
  const [h, m] = departTime.slice(0, 5).split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  const total = h * 60 + m + durationMin;
  const day = ((total % 1440) + 1440) % 1440;
  const pad = (x: number) => String(x).padStart(2, '0');
  return { time: `${pad(Math.floor(day / 60))}:${pad(day % 60)}`, nextDay: total >= 1440 };
}

/* ---------- lọc kết quả (ERD_KhachHang mục 7: theo giá, loại xe, khung giờ — lọc ngay trên danh sách đã tải) ---------- */

export interface Band {
  key: string;
  label: string;
  /** [từ, đến) */
  from: number;
  to: number;
}

export const PRICE_BANDS: Band[] = [
  { key: 'p1', label: 'Dưới 200.000đ', from: 0, to: 200_000 },
  { key: 'p2', label: '200.000đ – 280.000đ', from: 200_000, to: 280_001 },
  { key: 'p3', label: 'Trên 280.000đ', from: 280_001, to: Number.POSITIVE_INFINITY },
];

export const HOUR_BANDS: Band[] = [
  { key: 'h1', label: '00:00 – 06:00', from: 0, to: 6 },
  { key: 'h2', label: '06:00 – 12:00', from: 6, to: 12 },
  { key: 'h3', label: '12:00 – 18:00', from: 12, to: 18 },
  { key: 'h4', label: '18:00 – 24:00', from: 18, to: 24 },
];

export interface TripFilter {
  /** Khoá của PRICE_BANDS; '' = tất cả. */
  price: string;
  /** Tên loại xe; '' = tất cả. */
  vehicleType: string;
  /** Khoá của HOUR_BANDS; '' = tất cả. */
  hour: string;
}

export const NO_TRIP_FILTER: TripFilter = { price: '', vehicleType: '', hour: '' };

export function filterTrips(trips: readonly TripOffer[], f: TripFilter): TripOffer[] {
  const price = PRICE_BANDS.find((b) => b.key === f.price);
  const hour = HOUR_BANDS.find((b) => b.key === f.hour);
  return trips.filter((t) => {
    if (price && !(t.price >= price.from && t.price < price.to)) return false;
    if (f.vehicleType && t.vehicleType !== f.vehicleType) return false;
    if (hour) {
      const h = Number(t.departTime.slice(0, 2));
      if (!(h >= hour.from && h < hour.to)) return false;
    }
    return true;
  });
}

/** Loại xe có trong danh sách chuyến (cho ô lọc), giữ thứ tự xuất hiện. */
export const vehicleTypesOf = (trips: readonly TripOffer[]): string[] => [...new Set(trips.map((t) => t.vehicleType))];

/* ---------- sơ đồ ghế ---------- */

const FLOOR_ORDER: SeatFloor[] = ['down', 'up', 'extra', 'sub'];
const FLOOR_LABEL: Record<SeatFloor, string> = { down: 'Tầng dưới', up: 'Tầng trên', extra: 'Ghế phụ', sub: 'Ghế phụ' };

export interface FloorGroup {
  floor: SeatFloor;
  label: string;
  seats: SeatCell[];
}

/** Gom ghế theo tầng (tầng dưới → tầng trên → ghế phụ); giữ thứ tự ghế backend trả. 'extra' và 'sub' cùng nhãn "Ghế phụ" nên gộp một khối. */
export function groupByFloor(seats: readonly SeatCell[]): FloorGroup[] {
  const groups = FLOOR_ORDER.map((floor) => ({ floor, label: FLOOR_LABEL[floor], seats: seats.filter((s) => s.floor === floor) })).filter((g) => g.seats.length > 0);
  const merged: FloorGroup[] = [];
  for (const g of groups) {
    const last = merged[merged.length - 1];
    if (last && last.label === g.label) last.seats = [...last.seats, ...g.seats];
    else merged.push({ ...g, seats: [...g.seats] });
  }
  return merged;
}

/** Số cột của một tầng: xe nhiều ghế (≥ 34) lưới 3 cột cho ghế nhỏ lại, xe ít ghế lưới 2 cột. */
export const seatColumns = (totalSeats: number): 2 | 3 => (totalSeats >= 34 ? 3 : 2);

/** Thêm / bớt một ghế khỏi lựa chọn (giữ thứ tự bấm); không vượt MAX_SEATS_PER_BOOKING. */
export function toggleSeat(selected: readonly string[], code: string): string[] {
  if (selected.includes(code)) return selected.filter((c) => c !== code);
  return selected.length >= MAX_SEATS_PER_BOOKING ? [...selected] : [...selected, code];
}

/* ---------- thông tin hành khách ---------- */

/** SĐT chuẩn hoá 0xxxxxxxxx (ERD_KhachHang: luôn lưu chuẩn hoá để so khớp): bỏ ký tự lạ, +84 / 84 → 0. */
export function normalizePhone(raw: string): string {
  const trimmed = raw.trim();
  const only = trimmed.replace(/\D/g, '');
  if (trimmed.startsWith('+84')) return `0${only.slice(2)}`;
  return only.startsWith('84') && only.length >= 11 ? `0${only.slice(2)}` : only;
}

export const isValidPhone = (raw: string): boolean => /^0\d{8,10}$/.test(normalizePhone(raw));

export type PassengerField = keyof PassengerInput;
export type PassengerErrors = Partial<Record<PassengerField, string>>;

export function validatePassenger(p: PassengerInput): PassengerErrors {
  const e: PassengerErrors = {};
  if (!p.name.trim()) e.name = 'Vui lòng nhập họ và tên.';
  if (!p.phone.trim()) e.phone = 'Vui lòng nhập số điện thoại.';
  else if (!isValidPhone(p.phone)) e.phone = 'Số điện thoại gồm 9–11 chữ số, bắt đầu bằng 0.';
  if (p.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email.trim())) e.email = 'Email chưa đúng định dạng.';
  return e;
}

/** Mã vé khách nhập khi tra cứu: bỏ khoảng trắng đầu / cuối, viết hoa. */
export const normalizeTicketNo = (raw: string): string => raw.trim().toUpperCase();

/** Ngày YYYY-MM-DD hợp lệ và không trước `today`. */
export const isBookableDate = (date: string, today: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= today;

/* ---------- điều kiện tìm chuyến <-> URL (?di=&den=&ngay=) ---------- */

/** Tên query param của trang đặt vé khách: tỉnh đi, tỉnh đến, ngày đi. */
export const SEARCH_PARAMS = { from: 'di', to: 'den', date: 'ngay' } as const;

export function searchToParams(s: TripSearch): URLSearchParams {
  return new URLSearchParams({ [SEARCH_PARAMS.from]: String(s.fromRegionId), [SEARCH_PARAMS.to]: String(s.toRegionId), [SEARCH_PARAMS.date]: s.date });
}

/** Đọc điều kiện tìm từ URL; thiếu / sai → null (trang đưa khách về trang chủ để chọn lại). */
export function paramsToSearch(p: URLSearchParams): TripSearch | null {
  const fromRegionId = Number(p.get(SEARCH_PARAMS.from));
  const toRegionId = Number(p.get(SEARCH_PARAMS.to));
  const date = p.get(SEARCH_PARAMS.date) ?? '';
  if (!Number.isInteger(fromRegionId) || !Number.isInteger(toRegionId) || fromRegionId <= 0 || toRegionId <= 0 || fromRegionId === toRegionId) return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? { fromRegionId, toRegionId, date } : null;
}
