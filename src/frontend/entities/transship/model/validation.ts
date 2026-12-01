import { isSameStation, SAME_STATION_MESSAGE } from '@/shared/lib';
import { guestsOfSeats, normalizePhone } from './lib';
import type { LegUpdateInput, PickupInput } from './types';

export type Errors<F extends string> = Partial<Record<F, string>>;

export type PickupField = 'customerName' | 'phone' | 'ticketCount' | 'pickupDate' | 'fromStationId' | 'pickupAddress' | 'toStationId';

const PHONE_RE = /^0\d{8,10}$/;

/**
 * Nhập khách Rước liền (fn_save_pickup_request): tên + SĐT bắt buộc; trạm đi / đến BẮT BUỘC (TC-8, không còn rơi về cặp trạm của phơi);
 * địa chỉ đón BẮT BUỘC (TC-12), địa chỉ trả tùy chọn; ngày rước chọn tự do (TC-9). Backend kiểm lại — frontend chỉ chặn sớm.
 */
export function validatePickup(i: PickupInput): Errors<PickupField> {
  const e: Errors<PickupField> = {};
  if (!i.customerName.trim()) e.customerName = 'Vui lòng nhập họ tên khách.';
  const phone = normalizePhone(i.phone);
  if (!phone) e.phone = 'Vui lòng nhập số điện thoại.';
  else if (!PHONE_RE.test(phone)) e.phone = 'Số điện thoại không hợp lệ.';
  for (const extra of i.phoneExtra.split(',')) {
    const p = normalizePhone(extra);
    if (p && !PHONE_RE.test(p)) e.phone = `Số điện thoại phụ "${extra.trim()}" không hợp lệ.`;
  }
  if (!Number.isInteger(i.ticketCount) || i.ticketCount < 1 || i.ticketCount > 10) e.ticketCount = 'Số lượng vé từ 1 đến 10.';
  if (!i.pickupDate) e.pickupDate = 'Vui lòng chọn ngày rước.';
  if (i.fromStationId == null) e.fromStationId = 'Vui lòng chọn trạm đi.';
  if (i.toStationId == null) e.toStationId = 'Vui lòng chọn trạm đến.';
  else if (isSameStation({ id: i.fromStationId }, { id: i.toStationId })) e.toStationId = SAME_STATION_MESSAGE;
  if (!i.pickupAddress.trim()) e.pickupAddress = 'Vui lòng nhập địa chỉ đón.';
  return e;
}

export type LegUpdateField = 'driverId';

/**
 * Gán / đổi / bỏ tài xế và xe (fn_update_shuttle, TC-21). Trạng thái tự cập nhật nên không còn chọn trạng thái hay lý do.
 * Phải đổi ít nhất một thứ; chặng ĐÃ done (đã đón / đã trả) chỉ đổi sang tài xế khác, không bỏ được (CHECK done => có tài xế).
 */
export function validateLegUpdate(i: LegUpdateInput, anyDone: boolean): Errors<LegUpdateField> {
  const e: Errors<LegUpdateField> = {};
  if (i.clearDriver && anyDone) e.driverId = 'Có khách đã đón / đã trả — chỉ đổi được sang tài xế khác, không bỏ được tài xế.';
  else if (!i.clearDriver && i.driverId == null && i.vehicleId == null) e.driverId = 'Chọn tài xế hoặc xe để cập nhật.';
  return e;
}

export type AssignField = 'seats' | 'unitPrice' | 'zeroPriceReason' | 'trip';

export interface AssignCheck {
  tripId: number | null;
  tripLocked: boolean;
  /** Đổi chỉ định: phơi của vé hiện tại đã khởi hành mà chưa Re-open / đã đóng băng (sellLocked) — không đụng được vé cũ (B12). */
  currentTripLocked: boolean;
  /**
   * Đổi chỉ định vé ĐÃ BÁN mà phơi cũ hoặc phơi mới đang Re-open → cần edit_after_departure (ERD_KetPhoi P1: sửa / chuyển vé đã bán trong
   * Re-open). Chỉ định LẦN ĐẦU vào phơi Re-open = bán thêm vé mới, sell_ticket là đủ.
   */
  needsEditAfterDeparture: boolean;
  canEditAfterDeparture: boolean;
  /** Khóa change_price (giá 0đ, B4). */
  canChangePrice: boolean;
  seatCount: number;
  isDoubleSeat: boolean;
  /** pickup_request.ticket_count — số khách của vé mới BẮT BUỘC bằng số này (TC-15). */
  guestCount: number;
  unitPrice: number;
  zeroPriceReason: string;
}

/**
 * Chỉ định xe khách Rước liền: số khách = số ghế (ghế đôi ×2, TC-15); giá 0đ cần change_price + lý do (B4); phơi khóa bán thì từ chối (B12);
 * đổi chỉ định vé đã bán trong Re-open cần edit_after_departure (ERD_KetPhoi P1). Backend kiểm lại — frontend chỉ chặn sớm.
 */
export function validateAssign(c: AssignCheck): Errors<AssignField> {
  const e: Errors<AssignField> = {};
  if (c.tripId == null) e.trip = 'Chọn phơi xe.';
  else if (c.tripLocked) e.trip = 'Phơi này đã hủy hoặc đã khởi hành (chưa Re-open) — không chỉ định thêm được.';
  else if (c.currentTripLocked) e.trip = 'Phơi của vé hiện tại đã khởi hành (chưa Re-open) hoặc đã đóng băng — không đổi chỉ định được.';
  else if (c.needsEditAfterDeparture && !c.canEditAfterDeparture)
    e.trip = 'Đổi chỉ định vé đã bán khi phơi đang Re-open cần quyền sửa vé sau khởi hành (edit_after_departure).';
  const guests = guestsOfSeats(c.seatCount, c.isDoubleSeat);
  if (!c.seatCount) e.seats = 'Chọn ghế còn trống chặng của khách để chỉ định.';
  else if (guests !== c.guestCount) e.seats = `Khách đi ${c.guestCount} người nhưng đang chọn ${guests} chỗ — phải bằng nhau.`;
  if (!Number.isInteger(c.unitPrice) || c.unitPrice < 0) e.unitPrice = 'Giá vé phải là số nguyên không âm.';
  else if (c.unitPrice === 0 && !c.canChangePrice) e.unitPrice = 'Giá vé 0đ cần quyền đổi giá (change_price).';
  else if (c.unitPrice === 0 && !c.zeroPriceReason.trim()) e.zeroPriceReason = 'Giá vé 0đ phải nhập lý do.';
  return e;
}

/** In rước (TC-5): giờ HH:MM. */
export function validateLabelTime(v: string): string | undefined {
  if (!v.trim()) return 'Nhập giờ in rước.';
  return /^([01]?\d|2[0-3]):[0-5]\d$/.test(v.trim()) ? undefined : 'Giờ không hợp lệ, nhập dạng HH:MM (VD 14:30).';
}

/** Chuẩn hoá giờ nhập: "7:05" → "07:05". */
export const padTime = (v: string) => {
  const [h = '', m = ''] = v.trim().split(':');
  return `${h.padStart(2, '0')}:${m}`;
};
