import { isValidPhone, normalizePhone } from '@/shared/lib';
import type { PassengerInput, PaymentStatus, SeatCell, SeatFloor, ShuttleOption, TripOffer, TripSearch } from './types';

/** Số ghế tối đa một lần đặt khi chưa đọc được cài đặt (khớp mặc định của backend); giá trị thật lấy từ `max_seats` của GET /public/site. */
export const DEFAULT_MAX_SEATS_PER_BOOKING = 10;
/** Hạn giữ chỗ vé online chưa thanh toán: cố định 15 phút (ERD_ThanhToanOnline T5); dùng khi backend chưa trả `hold_minutes`. */
export const DEFAULT_HOLD_MINUTES = 15;
/** Hạn giữ tối thiểu để còn tạo đơn (`online_min_hold_minutes`): hạn tính ra dưới mức này thì chuyến coi như đã đóng bán online. */
export const MIN_HOLD_MINUTES = 5;
/** Đóng bán online trước giờ khởi hành bấy nhiêu phút khi chưa đọc được cài đặt (`online_booking_cutoff_minutes`). */
export const DEFAULT_BOOKING_CUTOFF_MINUTES = 60;

/** Mốc đóng bán online dạng chữ: 60 → "1 giờ", 90 → "1 giờ 30 phút", 45 → "45 phút", 0 → "0 phút". */
export function formatCutoff(min: number): string {
  const m = Math.max(0, Math.round(min));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h === 0) return `${r} phút`;
  return r ? `${h} giờ ${r} phút` : `${h} giờ`;
}

/**
 * Chuyến còn đặt online được không (ERD_ThanhToanOnline R1, R3): hạn giữ = min(giờ đặt + 15 phút, giờ khởi hành − cutoff) phải còn
 * ít nhất `MIN_HOLD_MINUTES`, tức là còn ít nhất cutoff + 5 phút tới giờ khởi hành. Đây chỉ là kiểm sớm cho giao diện; backend là nơi chặn thật.
 * `date` = YYYY-MM-DD, `time` = HH:mm (giờ máy khách, như phần còn lại của trang). Ngày / giờ sai → coi như đóng.
 */
export function isOnlineBookable(date: string, time: string, now: number, cutoffMin: number = DEFAULT_BOOKING_CUTOFF_MINUTES, minHoldMin: number = MIN_HOLD_MINUTES): boolean {
  const departs = new Date(`${date}T${time.slice(0, 5)}:00`).getTime();
  if (!Number.isFinite(departs)) return false;
  return departs - cutoffMin * 60_000 - now >= minHoldMin * 60_000;
}

/** Chênh giá của MỘT điểm trung chuyển so với giá chuyến, mỗi ghế (đồng; 0 = không đổi / không chọn). */
export function shuttleDelta(tripPrice: number, shuttle: ShuttleOption | null): number {
  return shuttle ? shuttle.price - tripPrice : 0;
}

/** Chênh giá mỗi ghế khi dùng cả trung chuyển đón và trả = tổng hai chênh lệch (ước tính để hiển thị; backend tính giá thật theo cặp trạm). */
export function shuttleDeltaTotal(tripPrice: number, pickup: ShuttleOption | null, dropoff: ShuttleOption | null): number {
  return shuttleDelta(tripPrice, pickup) + shuttleDelta(tripPrice, dropoff);
}

/** Tổng tiền hiển thị = giá từng ghế đã chọn + chênh giá trung chuyển cho mỗi ghế. Chỉ để hiển thị — backend tính lại khi tạo vé. */
export function bookingTotal(seats: readonly SeatCell[], delta: number): number {
  return seats.reduce((sum, s) => sum + s.price + delta, 0);
}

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

/** Thêm / bớt một ghế khỏi lựa chọn (giữ thứ tự bấm); không vượt `max` (mặc định DEFAULT_MAX_SEATS_PER_BOOKING). */
export function toggleSeat(selected: readonly string[], code: string, max: number = DEFAULT_MAX_SEATS_PER_BOOKING): string[] {
  if (selected.includes(code)) return selected.filter((c) => c !== code);
  return selected.length >= max ?[...selected] : [...selected, code];
}

/* ---------- thông tin hành khách ---------- */

// SĐT chuẩn hoá: luật nằm ở shared/lib (dùng chung với tài khoản khách); giữ tên export cũ cho các nơi đang dùng.
export { isValidPhone, normalizePhone };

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

/** Tần suất hỏi lại trạng thái đơn khi đang chờ cổng báo kết quả (ms). Kết quả chính thức đến từ IPN phía backend, không tin tham số trên URL trả về. */
export const PAYMENT_POLL_MS = 4000;

/** Nhãn NGẮN của trạng thái đơn (huy hiệu trong danh sách "Vé của tôi"); tiêu đề đầy đủ ở PAYMENT_STATUS_INFO. */
export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  awaiting_payment: 'Chờ thanh toán',
  paid: 'Đã thanh toán',
  expired: 'Hết hạn giữ chỗ',
  cancelled: 'Đã hủy',
  needs_refund: 'Chờ hoàn tiền',
  refunded: 'Đã hoàn tiền',
};

/** Giao diện cho từng trạng thái đơn: tiêu đề, giải thích và màu. */
export const PAYMENT_STATUS_INFO: Record<PaymentStatus, { title: string; message: string; tone: 'wait' | 'ok' | 'bad' }> = {
  awaiting_payment: { title: 'Đang chờ thanh toán', message: 'Ghế đang được giữ cho bạn. Hoàn tất thanh toán trước khi hết hạn giữ chỗ.', tone: 'wait' },
  paid: { title: 'Thanh toán thành công', message: 'Vé của bạn đã được xác nhận. Hãy lưu mã vé để tra cứu và lên xe.', tone: 'ok' },
  expired: { title: 'Đơn đã hết hạn giữ chỗ', message: 'Ghế đã được nhả. Nếu bạn chưa bị trừ tiền, vui lòng đặt lại vé.', tone: 'bad' },
  cancelled: { title: 'Đơn đã hủy', message: 'Đơn này đã được hủy và ghế đã được nhả. Bạn có thể đặt lại vé.', tone: 'bad' },
  needs_refund: {
    title: 'Đã nhận tiền nhưng đơn không còn giữ chỗ',
    message: 'Tiền về sau khi đơn hết hạn hoặc bị hủy. Nhà xe sẽ hoàn lại toàn bộ cho bạn, vui lòng giữ mã đơn và liên hệ hotline nếu cần hỗ trợ.',
    tone: 'bad',
  },
  refunded: { title: 'Đã hoàn tiền', message: 'Nhà xe đã hoàn tiền cho đơn này về phương thức bạn đã thanh toán.', tone: 'ok' },
};

/** Số ms còn lại của hạn giữ chỗ (không âm); null = không có hạn. */
export const holdRemainingMs = (holdUntil: number | null, now: number): number | null => (holdUntil == null ? null : Math.max(0, holdUntil - now));

/** mm:ss của số ms còn lại ("04:09"); từ 1 giờ trở lên hiện h:mm:ss. */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${two(m)}:${two(s)}`;
}

/** Chỉ chuyển khách sang địa chỉ http(s): chặn `javascript:` / `data:` nếu phản hồi bị sửa. */
export function isSafeCheckoutUrl(url: string): boolean {
  try {
    const u = new URL(url, 'https://base.invalid');
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

/** Mã đơn trên URL trang kết quả: backend trả `?ma=`, tên cũ `?code=`; chỉ nhận mã đúng dạng (12 ký tự), sai thì ''. */
export function orderCodeFromParams(params: URLSearchParams): string {
  const raw = (params.get('ma') ?? params.get('code') ?? '').trim().toUpperCase();
  return isOrderCode(raw) ? raw : '';
}

/** Mã vé khách nhập khi tra cứu: bỏ khoảng trắng đầu / cuối, viết hoa. */
export const normalizeTicketNo = (raw: string): string => raw.trim().toUpperCase();

/** Mã đơn online: đúng 12 ký tự chữ / số (không 0, 1, I, O); mã vé có gạch ngang (SGCD-0001) nên không lẫn. */
export const isOrderCode = (code: string): boolean => /^[A-HJ-NP-Z2-9]{12}$/.test(code);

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
