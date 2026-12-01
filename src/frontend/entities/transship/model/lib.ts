import type {
  Leg,
  LegState,
  LegStatus,
  LegTarget,
  PickupInput,
  PrintBatch,
  ShuttleNotice,
  ShuttleVehicleOption,
  TicketSheet,
  TransshipFilters,
  TransshipOptions,
  TransshipRow,
  TransshipTab,
} from './types';

export const TAB_LABEL: Record<TransshipTab, string> = {
  all: 'Tất cả',
  pickup: 'Trung chuyển đón',
  walkin: 'Rước liền',
  dropoff: 'Trung chuyển trả',
};

/** Nhãn trạng thái chặng (TC-21). Chặng trả không có enroute (Đã trả ngay khi chỉ định tài xế) — nhãn chỉ để đủ kiểu. */
export const LEG_STATUS_LABEL: Record<Leg, Record<LegStatus, string>> = {
  pickup: { waiting: 'Chờ điều phối', enroute: 'Đang trung chuyển', done: 'Đã đón' },
  dropoff: { waiting: 'Chờ điều phối', enroute: 'Đang trung chuyển', done: 'Đã trả' },
};

export const EMPTY_FILTERS: TransshipFilters = { search: '', fromPlace: '', toPlace: '', timeSlot: '', assigned: '' };

/** Chặng mà cột Trung chuyển / Phòng vé của tab đang xem: tab "trả" xem chặng trả, các tab còn lại xem chặng đón. */
export const legOfTab = (tab: TransshipTab): Leg => (tab === 'dropoff' ? 'dropoff' : 'pickup');

export const legOf = (row: TransshipRow, leg: Leg): LegState => (leg === 'pickup' ? row.pickup : row.dropoff);

/** Có vé còn hiệu lực (đã chỉ định xe / vé trung chuyển thường). Vé đã hủy không tính. */
export const hasLiveTicket = (r: TransshipRow) => r.ticketId != null && r.ticketStatus !== 'cancelled';

/**
 * TC-12: điểm đón bắt buộc nên mọi khách trung chuyển / Rước liền đều có chặng đón; chặng trả chỉ có khi đã có vé và có địa chỉ trả (mọi loại khách).
 * Khách Rước đường / Khách trạm chỉ có địa chỉ rước do xe tuyến đón, không phải xe trung chuyển → không có chặng đón.
 */
export const hasPickupLeg = (r: TransshipRow) => (r.guestType === 'Trung chuyển' && !!r.pickupAddress.trim()) || r.pickupRequestId != null;
export const hasDropoffLeg = (r: TransshipRow) => r.ticketId != null && !!r.dropoffAddress.trim();

/** TC-18: tab nào hiện dòng nào. Mỗi khách đúng một dòng ở mỗi tab (dòng do backend gộp theo vé), nên chỉ cần lọc theo chặng. */
export function rowInTab(r: TransshipRow, tab: TransshipTab): boolean {
  if (tab === 'walkin') return r.pickupRequestId != null;
  if (tab === 'dropoff') return hasDropoffLeg(r);
  if (tab === 'pickup') return r.pickupRequestId == null && hasPickupLeg(r); // khách Rước liền chỉ ở tab Rước liền (và Tất cả), không lặp ở Trung chuyển đón
  return hasPickupLeg(r);
}

/** TC-13: ngày để lọc dòng ở tab này (tab trả theo chặng trả, còn lại theo chặng đón / ngày rước). */
export const dayOfTab = (r: TransshipRow, tab: TransshipTab) => (tab === 'dropoff' ? r.dropoffDay : r.pickupDay);

/** Khách Rước liền còn trong hàng chờ (ticket_id NULL). */
export const isWaitingGuest = (r: TransshipRow) => r.pickupRequestId != null && r.ticketId == null;

export type TimeSlot = Exclude<TransshipFilters['timeSlot'], ''>;
export const TIME_SLOT_LABEL: Record<TimeSlot, string> = {
  morning: 'Sáng (05:00 - 12:00)',
  afternoon: 'Chiều (12:00 - 18:00)',
  evening: 'Tối (18:00 - 24:00)',
};
/** Khung giờ theo giờ NHẬP khách / vé. Giờ 0–4 không thuộc khung nào (giữ như bản cũ). */
export function inTimeSlot(ms: number | null, slot: TimeSlot): boolean {
  if (ms == null) return false;
  const h = new Date(ms).getHours();
  if (slot === 'morning') return h >= 5 && h < 12;
  if (slot === 'afternoon') return h >= 12 && h < 18;
  return h >= 18;
}

/** Bỏ dấu + hạ chữ thường để tìm không phân biệt dấu. */
const fold = (s: string) =>
  Array.from(s.normalize('NFD'))
    .filter((c) => c.charCodeAt(0) < 0x300 || c.charCodeAt(0) > 0x36f)
    .join('')
    .toLowerCase()
    .replace(/đ/g, 'd');

/** Các dòng vé của một dòng hiển thị: dòng đã gộp (mergeGroupRows) → mọi vé gộp; dòng thường → chỉ chính nó. Thao tác theo vé luôn lặp qua đây. */
export const membersOf = (r: TransshipRow): readonly TransshipRow[] => r.members ?? [r];

const legSig = (l: LegState) => [l.status, l.driverId, l.vehicleId, l.startedAt, l.completedAt, l.ticketPrintedAt, l.driverNote, l.officeNote];

/**
 * Khoá để gộp các vé của một nhóm (mỗi ghế một vé) thành MỘT dòng ở trang Trung chuyển Admin. Dùng cùng phần chung với các màn khác (xem mergeCore ở
 * entities/ticket: nhóm, TRẠNG THÁI vé, khách, hành trình, điểm đón trả, ghi chú) và THÊM các thứ riêng của trang này vì mỗi dòng có thao tác riêng từng vé:
 * tài xế, trạng thái chặng, giờ in, ghi chú của cả hai chặng, giờ bán. Chỉ cần một vé khác (vd mới gán tài xế cho một ghế) là tách dòng.
 * Vé sinh từ Rước liền (C20: mỗi ghế một vé cùng nhóm, cùng pickup_request) gộp được như vé thường — pickup_request_id nằm trong khóa.
 * Khách Rước liền còn chờ (chưa có vé) hoặc vé không thuộc nhóm → null (không gộp).
 */
function mergeKey(r: TransshipRow): string | null {
  if (r.groupTicketId == null || r.ticketId == null) return null;
  return JSON.stringify([
    r.groupTicketId,
    r.pickupRequestId,
    r.tripId,
    r.ticketStatus,
    r.customerName.trim(),
    r.phone.trim(),
    r.phoneExtra,
    r.guestType,
    r.fromPlace,
    r.toPlace,
    r.fromStationId,
    r.toStationId,
    r.pickupAddress.trim(),
    r.dropoffAddress.trim(),
    r.note.trim(),
    r.unitPrice,
    r.pickupDay,
    r.dropoffDay,
    r.soldAt,
    legSig(r.pickup),
    legSig(r.dropoff),
  ]);
}

/**
 * Gộp các dòng vé của cùng một nhóm, cùng thông tin và cùng trạng thái thao tác (mergeKey) thành MỘT dòng hiển thị, đứng ở vị trí của dòng đầu tiên:
 * ghế nối theo thứ tự, số khách cộng, `members` giữ từng vé để thao tác (gán tài xế, in vé, ghi chú) áp cho TỪNG vé. Dòng còn lại giữ nguyên.
 */
export function mergeGroupRows(rows: readonly TransshipRow[]): TransshipRow[] {
  const out: TransshipRow[] = [];
  const at = new Map<string, number>();
  for (const r of rows) {
    const key = mergeKey(r);
    const i = key == null ? undefined : at.get(key);
    if (key == null || i === undefined) {
      if (key != null) at.set(key, out.length);
      out.push(r);
      continue;
    }
    const cur = out[i];
    const members = [...membersOf(cur), r];
    out[i] = {
      ...members[0],
      members,
      seatCodes: members.flatMap((m) => m.seatCodes).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })),
      guestCount: members.reduce((n, m) => n + m.guestCount, 0),
    };
  }
  return out;
}

/**
 * Lọc danh sách của một tab. `date` = ngày đang xem ('' = tất cả ngày). Đang gõ tìm kiếm thì BỎ QUA ngày (TC-13).
 * Khách Rước liền còn chờ (chưa có vé) lên ĐẦU danh sách, mới nhập nằm trên cùng; còn lại mới nhất lên trên theo giờ nhập (TC-20).
 */
export function filterRows(rows: readonly TransshipRow[], tab: TransshipTab, f: TransshipFilters, date: string): TransshipRow[] {
  const kw = fold(f.search.trim());
  return rows
    .filter((r) => {
      if (!rowInTab(r, tab)) return false;
      if (kw) {
        if (!fold(`${r.customerName} ${r.phone} ${r.phoneExtra.join(' ')} ${r.seatCodes.join(' ')} ${membersOf(r).map((m) => m.ticketNo).join(' ')}`).includes(kw)) return false;
      } else if (date && dayOfTab(r, tab) !== date) return false;
      if (f.fromPlace && r.fromPlace !== f.fromPlace) return false;
      if (f.toPlace && r.toPlace !== f.toPlace) return false;
      if (f.assigned === 'pending' && hasLiveTicket(r)) return false;
      if (f.assigned === 'assigned' && !hasLiveTicket(r)) return false;
      if (f.timeSlot && !inTimeSlot(r.createdAt, f.timeSlot)) return false;
      return true;
    })
    .sort((a, b) => Number(isWaitingGuest(b)) - Number(isWaitingGuest(a)) || (b.createdAt ?? 0) - (a.createdAt ?? 0) || a.key.localeCompare(b.key));
}

/** Số dòng của từng tab trong ngày đang xem (chưa áp các bộ lọc khác). */
export function tabCounts(rows: readonly TransshipRow[], date: string): Record<TransshipTab, number> {
  const out: Record<TransshipTab, number> = { all: 0, pickup: 0, walkin: 0, dropoff: 0 };
  for (const tab of ['all', 'pickup', 'walkin', 'dropoff'] as const) {
    out[tab] = rows.filter((r) => rowInTab(r, tab) && (!date || dayOfTab(r, tab) === date)).length;
  }
  return out;
}

/** Banner giờ In rước: đợt MỚI NHẤT theo printed_at (backend đã lọc chưa ẩn + trạm xem được, v_print_banner). */
export const latestBatch = <T extends { printedAt: number }>(batches: readonly T[]): T | null =>
  batches.reduce<T | null>((best, b) => (best == null || b.printedAt > best.printedAt ? b : best), null);

export const bannerLabel = (labelTime: string) => `+++++ ${labelTime} +++++`;

/** Giờ của trạng thái hiện tại của chặng (TC-11): chờ = giờ nhập, đang đi = giờ chỉ định tài xế, xong = giờ thật. */
export function legTime(row: TransshipRow, leg: Leg): number | null {
  const s = legOf(row, leg);
  if (s.status === 'waiting') return row.createdAt;
  if (s.status === 'enroute') return s.startedAt;
  return s.completedAt;
}

/**
 * Xe gợi ý khi chọn tài xế (TC-11 mục 11): xe đã "Gán" cho tài xế đó; không có thì xe mặc định ở Quản lý xe, nhưng CHỈ khi tài xế đó có
 * đúng 1 xe mặc định (nhiều xe thì để trống cho điều hành chọn). Xe không còn trong danh sách (đã tắt) thì bỏ qua.
 */
export function suggestVehicle(o: Pick<TransshipOptions, 'vehicles' | 'driverVehicles'>, driverId: number): ShuttleVehicleOption | null {
  const pref = o.driverVehicles.find((x) => x.driverId === driverId);
  const assigned = pref && o.vehicles.find((v) => v.id === pref.vehicleId);
  if (assigned) return assigned;
  const defaults = o.vehicles.filter((v) => v.defaultDriverId === driverId);
  return defaults.length === 1 ? defaults[0] : null;
}

/** Nhãn phụ của một xe với tài xế đang chọn: "đã gán" (nút Gán) hoặc "mặc định" (Quản lý xe). */
export function vehicleTag(o: Pick<TransshipOptions, 'driverVehicles'>, driverId: number | null, v: ShuttleVehicleOption): '' | 'đã gán' | 'mặc định' {
  if (driverId == null) return '';
  if (o.driverVehicles.some((x) => x.driverId === driverId && x.vehicleId === v.id)) return 'đã gán';
  return v.defaultDriverId === driverId ? 'mặc định' : '';
}

/**
 * Tờ vé trung chuyển của một dòng ở chặng `leg`. Khách Rước liền còn chờ (chưa có vé) vẫn in tờ ĐÓN: chưa có mã vé / phơi / ghế nên để TRỐNG mã vé,
 * tuyến và giờ (không đặt mã tạm). Tờ in số lượng khách thay cho số ghế. Vé đã hủy không in; chưa có vé thì không có chặng trả. null = không in được.
 */
export function ticketSheetOf(r: TransshipRow, leg: Leg): TicketSheet | null {
  if (r.ticketStatus === 'cancelled') return null;
  if (r.ticketId == null) {
    if (leg !== 'pickup' || r.pickupRequestId == null) return null;
    return {
      leg,
      ticketNo: '',
      customerName: r.customerName,
      phone: r.phone,
      phoneExtra: r.phoneExtra,
      route: '',
      time: '',
      guestCount: r.guestCount,
      address: r.pickupAddress,
    };
  }
  return {
    leg,
    ticketNo: r.ticketNo,
    customerName: r.customerName,
    phone: r.phone,
    phoneExtra: r.phoneExtra,
    route: r.tripName,
    time: r.departTime,
    guestCount: r.guestCount,
    address: leg === 'dropoff' ? r.dropoffAddress : r.pickupAddress,
  };
}

export type ListItem = { type: 'row'; row: TransshipRow } | { type: 'notice'; notice: ShuttleNotice } | { type: 'stamp'; batch: PrintBatch };

/**
 * Xen thông báo Phòng vé và dòng giờ In rước vào danh sách theo THỜI GIAN (TC-20): mỗi dòng xen nằm trước dòng đầu tiên (tính từ đầu danh sách,
 * kể cả khối khách chờ) có giờ nhập <= giờ tạo thông báo / giờ in HỆ THỐNG (không phải giờ HH:MM đã gõ), nên mục mới thêm nằm trên cùng; không
 * có dòng nào cũ hơn thì xuống cuối danh sách. `stamp` là đợt In rước mới nhất chưa ẩn (chỉ một dòng). Chỉ trả phần thuộc trang [start, end).
 */
export function withInserts(
  list: readonly TransshipRow[],
  notices: readonly ShuttleNotice[],
  stamp: PrintBatch | null,
  start: number,
  end: number,
): ListItem[] {
  const total = list.length;
  const slotOf = (time: number) => {
    for (let i = 0; i < total; i++) if ((list[i].createdAt ?? 0) <= time) return i;
    return total;
  };
  const inserts = [
    ...notices.map((notice) => ({ time: notice.createdAt, item: { type: 'notice', notice } as ListItem })),
    ...(stamp ? [{ time: stamp.printedAt, item: { type: 'stamp', batch: stamp } as ListItem }] : []),
  ]
    .sort((a, b) => b.time - a.time)
    .map((x) => ({ slot: slotOf(x.time), item: x.item }));
  const at = (i: number) => inserts.filter((x) => x.slot === i).map((x) => x.item);
  const out: ListItem[] = [];
  for (let i = start; i < end && i < total; i++) out.push(...at(i), { type: 'row', row: list[i] });
  if (end >= total) out.push(...at(total));
  return out;
}

/**
 * Cột "In lúc" (TC-24): tab Trung chuyển TRẢ = giờ bán vé (vé trả in cùng vé xe lúc bán); các tab còn lại = giờ bấm "In vé trung chuyển"
 * chặng đón lần mới nhất (gán tài xế không ghi). Giờ rước (print batch) không ghi vào cột này.
 */
export const printedAtOf = (r: TransshipRow, tab: TransshipTab): number | null => (tab === 'dropoff' ? r.soldAt : r.pickup.ticketPrintedAt);

/** Số khách của một lượt chỉ định: ghế đôi chở 2 khách (TC-15). */
export const guestsOfSeats = (seatCount: number, isDouble: boolean) => seatCount * (isDouble ? 2 : 1);

/** SĐT chuẩn hoá để kiểm hợp lệ: bỏ khoảng trắng . -, "+84" đầu → "0". */
export function normalizePhone(raw: string): string {
  const digits = (raw || '').replace(/[\s.-]/g, '');
  return digits.startsWith('+84') ? `0${digits.slice(3)}` : digits;
}

/** Hôm nay theo giờ máy, YYYY-MM-DD. */
export function todayStr(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

/**
 * Dữ liệu form "Rước liền" điền sẵn từ một dòng khách Rước liền (nút "Chi tiết"). Mã điểm dừng để null — form tự khớp lại theo chữ lúc lưu (C29).
 * Ngày rước = ngày chặng đón của dòng (khách chờ: pickup_date), không có thì hôm nay.
 */
export function pickupInputOf(r: TransshipRow): PickupInput {
  return {
    customerName: r.customerName,
    phone: r.phone,
    phoneExtra: r.phoneExtra.join(', '),
    ticketCount: r.guestCount,
    pickupDate: r.pickupDay || todayStr(),
    fromStationId: r.fromStationId,
    pickupAddress: r.pickupAddress,
    pickupStopId: null,
    toStationId: r.toStationId,
    dropoffAddress: r.dropoffAddress,
    dropoffStopId: null,
    note: r.note,
  };
}

/**
 * Đích ghi "đã in vé" sau khi in vé trung chuyển từ danh sách vé của phơi (tab Trung chuyển trong Đặt vé), cả chặng đón lẫn chặng trả
 * (trạng thái "Đã in vé" áp dụng cho cả hai chặng). Vé của phơi luôn có ticket_id, không có yêu cầu rước (pickup_request_id) — khớp backend
 * POST /transship/legs/print-tickets.
 */
export const printTargets = (items: ReadonlyArray<{ leg: Leg; ticketId: number }>): LegTarget[] =>
  items.map((i) => ({ ticketId: i.ticketId, pickupRequestId: null, leg: i.leg }));
