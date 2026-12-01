import { isSameStation, SAME_STATION_MESSAGE } from '@/shared/lib';
import { normalizePhone, segmentFor } from './lib';
import type { BookingSettings, RouteStop, Ticket, TicketFormInput } from './types';

export type TicketField = 'customerName' | 'phone' | 'lastStop' | 'firstStop' | 'pickupAddress' | 'unitPrice' | 'zeroPriceReason' | 'deposit' | 'agentId';
export type Errors<F extends string> = Partial<Record<F, string>>;

export interface TicketCheckContext {
  settings: BookingSettings;
  /** Số ghế của lượt đặt / của vé đang sửa — tiền vé = đơn giá × số ghế (B4, F18). */
  seatCount: number;
  /** Tổng cọc sẽ có sau khi lưu (0 = không cọc). */
  depositAmount: number;
  /** Đang sửa vé hold cũ: SĐT / tên chỉ bắt buộc nếu trước giờ ô đó có giá trị (B4 (d), B29). */
  editing?: Pick<Ticket, 'phone' | 'customerName'>;
  /** Đã tick ô "Đại lý" → bắt buộc chọn đại lý. */
  agentTicked?: boolean;
  /** Lộ trình phơi (route_stops) — có thì kiểm trạm đi đứng TRƯỚC trạm đến (luật chung 15/11/2026: đi đúng chiều). */
  routeStops?: readonly Pick<RouteStop, 'stationId'>[];
}

/**
 * Bộ kiểm hợp lệ DÙNG CHUNG cho mọi luồng tạo / sửa vé (B4): panel Đặt / Bán / Sửa, modal Đặt lại vé (Lịch sử). Backend lặp lại đúng bộ này ở fn_book_ticket,
 * fn_edit_hold_ticket, fn_sell_ticket (frontend chỉ chặn sớm).
 */
export function validateTicket(f: TicketFormInput, ctx: TicketCheckContext): Errors<TicketField> {
  const e: Errors<TicketField> = {};
  const needPhone = ctx.editing ? !!normalizePhone(ctx.editing.phone) : ctx.settings.requirePhone;
  const needName = ctx.editing ? !!ctx.editing.customerName.trim() : ctx.settings.requireName;
  const phone = normalizePhone(f.phone);
  if (needPhone && !phone) e.phone = 'Vui lòng nhập số điện thoại.';
  else if (phone && !/^0\d{8,10}$/.test(phone)) e.phone = 'Số điện thoại không hợp lệ.';
  for (const extra of f.phoneExtra) {
    const p = normalizePhone(extra);
    if (p && !/^0\d{8,10}$/.test(p)) e.phone = `Số điện thoại phụ "${extra}" không hợp lệ.`;
  }
  if (needName && !f.customerName.trim()) e.customerName = 'Vui lòng nhập họ tên khách.';
  if (!f.lastStop.trim()) e.lastStop = 'Vui lòng chọn trạm đến.';
  else if (isSameStation({ id: f.fromStationId, name: f.firstStop }, { id: f.toStationId, name: f.lastStop })) e.lastStop = SAME_STATION_MESSAGE;
  // Cùng quy tắc với form Rước liền: trạm phải CHỌN từ danh sách trạm của phơi (gõ tên ngoài danh sách thì không có mã trạm → giá không tự
  // tra, Bộ lọc nâng cao / Lộ trình bỏ sót vé) và trạm đến phải khác trạm đi.
  else if (f.toStationId == null) e.lastStop = 'Trạm đến không có trong danh sách trạm của phơi — chọn từ gợi ý.';
  else if (f.fromStationId != null && ctx.routeStops && ctx.routeStops.length >= 2 && !segmentFor(ctx.routeStops, f.fromStationId, f.toStationId))
    e.lastStop = 'Trạm đến phải nằm SAU trạm đi trên lộ trình của phơi (đi đúng chiều).';
  if (f.firstStop.trim() && f.fromStationId == null) e.firstStop = 'Trạm đi không có trong danh sách trạm của phơi — chọn từ gợi ý.';
  if (f.guestType === 'Trung chuyển' && !f.pickupAddress.trim()) e.pickupAddress = 'Khách trung chuyển phải có điểm trung chuyển đi.';
  if (f.guestType === 'Rước đường') {
    if (!f.pickupAddress.trim()) e.pickupAddress = 'Khách rước đường phải có địa điểm rước.';
    if (!f.firstStop.trim()) e.firstStop = 'Khách rước đường phải có trạm đi.';
  }
  if (!Number.isInteger(f.unitPrice) || f.unitPrice < 0) e.unitPrice = 'Giá vé phải là số nguyên không âm.';
  else if (f.unitPrice === 0 && !f.zeroPriceReason.trim()) e.zeroPriceReason = 'Giá vé 0đ phải nhập lý do.';
  const total = Math.max(0, f.unitPrice) * Math.max(1, ctx.seatCount);
  if (ctx.depositAmount < 0 || !Number.isInteger(ctx.depositAmount)) e.deposit = 'Số tiền cọc không hợp lệ.';
  else if (ctx.depositAmount > total) e.deposit = `Tiền cọc không được vượt tiền vé (${total.toLocaleString('vi-VN')}đ).`;
  if (ctx.agentTicked && f.agentId == null) e.agentId = 'Vui lòng chọn đại lý.';
  return e;
}
