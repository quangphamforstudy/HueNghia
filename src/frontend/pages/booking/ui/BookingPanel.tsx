import { useEffect, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import {
  createdTicketOf,
  ticketNosText,
  doublePrice,
  fareOf,
  hasDoubleSeat,
  GUEST_TYPES,
  isOnlinePending,
  isSubSeat,
  onlinePendingNote,
  resolveStopId,
  seatHasTicket,
  findStationByName,
  seatLabel,
  stationOfStop,
  stopNamesFor,
  stopSeq,
  ticketApi,
  ticketQueries,
  validateTicket,
} from '@/entities/ticket';
import type {
  Agent,
  BookingSettings,
  CustomerSuggestion,
  Errors,
  GuestType,
  MoneyInput,
  PayMethod,
  SeatMap,
  Segment,
  StationOption,
  StopOption,
  Ticket,
  TicketField,
  TicketFormInput,
  TripSeat,
} from '@/entities/ticket';
import { describeError, useQuery } from '@/shared/api';
import { formatDate, formatDateTime, formatMoney, isSameStation, SAME_STATION_MESSAGE } from '@/shared/lib';
import { cx, showToast, SuggestInput, ThousandField, panelStyles as p } from '@/shared/ui';
import { DepositModal, parseMoney, printSoldTickets, SellPaymentModal } from '@/features/ticket-sale';
import type { BookingPerms } from '@/features/ticket-sale';
import { CHECK, CLOSE, PRINT, SAVE } from '@/shared/ui/icons';
import { usePermission } from '@/entities/session';
import { TicketTimeline } from './TicketTimeline';


interface FormState {
  name: string;
  phone: string;
  phoneExtra: string[];
  guestType: GuestType;
  fromName: string;
  toName: string;
  pickup: string;
  dropoff: string;
  note: string;
  luggage: boolean;
  luggageNote: string;
  price: string;
  zeroReason: string;
  isDouble: boolean;
  agentOn: boolean;
  agentId: number | null;
}

function initialForm(map: SeatMap, seats: TripSeat[], t: Ticket | null, firstFrom?: string): FormState {
  if (t) {
    return {
      name: t.customerName,
      phone: t.phone,
      phoneExtra: t.phoneExtra,
      guestType: t.guestType,
      fromName: t.firstStop,
      toName: t.lastStop,
      pickup: t.pickupAddress,
      dropoff: t.dropoffAddress,
      note: t.note,
      luggage: t.hasLuggage,
      luggageNote: t.luggageNote,
      price: String(t.unitPrice),
      zeroReason: t.zeroPriceReason,
      isDouble: t.isDoubleSeat,
      agentOn: t.agentId != null,
      agentId: t.agentId,
    };
  }
  const from = map.fromStations[0];
  return {
    name: '',
    phone: '',
    phoneExtra: [],
    guestType: 'Khách trạm',
    fromName: firstFrom ?? from?.name ?? '',
    toName: '',
    pickup: '',
    dropoff: '',
    note: '',
    luggage: false,
    luggageNote: '',
    // Chưa chọn trạm đến → chưa tra được giá: tạm hiện giá niêm yết của ghế trống, đổi theo bảng giá khi chọn trạm (B5).
    price: seats[0] ? String(seats[0].price) : '',
    zeroReason: '',
    isDouble: false,
    agentOn: false,
    agentId: null,
  };
}

/**
 * Zone 4 — panel Đặt vé / Sửa thông tin ghế / Thông tin ghế (openBookingPanel + saveTicket + sellTicket của bản cũ).
 *  - Ghế trống: Đặt vé (vé hold, cọc tùy chọn) hoặc Bán vé (vé sold, chọn phương thức).
 *  - Vé hold: Lưu thay đổi (tăng / giảm cọc, áp thông tin chung cho các vé chưa bán cùng nhóm — B30) hoặc Bán vé cả vé.
 *  - Vé sold / phơi bị khoá: chỉ xem (quyết định 20), in lại vé.
 *  - Vé đã có: khối "Lịch sử vé" (TicketTimeline) ở cuối panel cho người có khóa view_ticket_history.
 * Ghế phụ chỉ bán thẳng, không giữ chỗ, không cọc (B4 (c)). Giá điền sẵn theo trạm khách chọn (B5); không có change_price thì ô giá
 * chỉ đọc khi giá tra được từ bảng giá, cặp chưa có giá vẫn nhập tay; giá 0đ cần change_price + lý do.
 */
export function BookingPanel({
  map,
  seats,
  ticket,
  mates = [],
  scope = 'one',
  agents,
  stops,
  settings,
  perms,
  onClose,
  onDone,
  onReprint,
  segment = null,
}: {
  map: SeatMap;
  seats: TripSeat[];
  ticket: Ticket | null;
  /**
   * Các vé ĐANG ĐẶT cùng nhóm với `ticket` (gồm cả nó). Từ 2 vé trở lên: đầu form có nút "Tất cả" + từng ghế để chọn sửa chung hay sửa riêng một ghế.
   * `scope` 'all' = đang sửa TẤT CẢ (thông tin chung áp cho mọi vé đang đặt của nhóm; `ticket` là vé cộng dồn của chúng, giá và cọc khoá —
   * sửa theo từng ghế); 'one' = chỉ sửa vé `ticket`.
   */
  mates?: Ticket[];
  scope?: 'all' | 'one';
  /**
   * NỐI TUYẾN: đặt vé mới vào CHẶNG TRỐNG [from, to) của ghế đã có vé (vị trí trạm trong lộ trình phơi). Trạm đi / đến chỉ chọn được trong
   * chặng đó (trạm đi mặc định = đầu chặng). null = đặt vé thường.
   */
  segment?: Segment | null;
  agents: Agent[];
  /** Điểm dừng đang hoạt động — gợi ý ô Địa điểm rước / Trung chuyển đến (ERD_DatVe C29). */
  stops: StopOption[];
  settings: BookingSettings;
  perms: BookingPerms;
  onClose: () => void;
  onDone: (message: string) => void;
  /** In lại vé đã bán: mở hộp nhập lý do (bắt buộc) ở màn Đặt vé. */
  onReprint: (seatCodes: string[]) => void;
}) {
  const { trip } = map;
  // Nối tuyến: chỉ các trạm trong chặng trống — trạm đi từ đầu chặng tới trước trạm cuối chặng, trạm đến từ sau trạm đầu tới cuối chặng.
  // Lấy THẲNG từ lộ trình (route_stops), không lọc from_stations / to_stations: chặng trống hay bắt đầu / kết thúc ở trạm nhận thêm khách
  // giữa tuyến — trạm đó có trong route_stops nhưng thường KHÔNG có trong to_stations (chỉ trạm đến + trạm đi qua) → ô Trạm đến rỗng, không chọn được.
  const segStops = segment ? map.routeStops : [];
  const segOptions = (lo: number, hi: number): StationOption[] => segStops.slice(lo, hi + 1).map((x) => ({ id: x.stationId, name: x.name }));
  const fromStations = segment ? segOptions(segment.from, segment.to - 1) : map.fromStations;
  const toStations = segment ? segOptions(segment.from + 1, segment.to) : map.toStations;
  const [f, setF] = useState<FormState>(() => initialForm(map, seats, ticket, fromStations[0]?.name));
  const [errors, setErrors] = useState<Errors<TicketField>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [deposit, setDeposit] = useState<MoneyInput | null>(
    ticket && ticket.depositAmount > 0 ? { amount: ticket.depositAmount, method: ticket.depositMethod ?? 'Tiền mặt' } : null,
  );
  const [depositOpen, setDepositOpen] = useState(false);
  const [sellOpen, setSellOpen] = useState(false);
  const [dirty, setDirty] = useState(false);

  // Lịch sử các giai đoạn của vé (v_ticket_timeline) cần khóa view_ticket_history (ERD_DatVe C24).
  const canViewHistory = usePermission('view_ticket_history');
  const isEdit = !!ticket;
  const groupEdit = isEdit && mates.length > 1 && ticket?.status === 'hold';
  const allMode = groupEdit && scope === 'all';
  // Danh sách ghế đầu form: với vé nhóm đang đặt gồm ghế của MỌI vé cùng nhóm (kể cả ghế đặt thêm); ghế của vé đang sửa được tô đậm.
  const [applyAll, setApplyAll] = useState(false);
  const groupSeats =groupEdit ? map.seats.filter((x) => mates.some((m) => seatHasTicket(x, m.id))) : seats;
  const touchable =!trip.sellLocked && (ticket ? (ticket.status === 'sold' ? perms.canSell : perms.canBook) : perms.canBook);
  const readOnly = !touchable || ticket?.status === 'sold';
  // Vé khách đặt online đang chờ thanh toán: form khoá, chỉ được Bán (thu tiền tại quầy) — backend chặn sửa / hủy / chuyển (409 ONLINE_HOLD).
  const onlineHold = !readOnly && !!ticket && isOnlinePending(ticket);
  // Vé đã có tài xế trung chuyển (ERD_Trungchuyen TC-21 c): SĐT chính và các SĐT phụ đã có KHÓA, chỉ được thêm số phụ mới (các số thêm sau nằm cuối mảng).
  const phoneLocked = isEdit && (ticket?.shuttleDrivers.length ?? 0) > 0;
  const lockedExtras = phoneLocked ? (ticket?.phoneExtra.length ?? 0) : 0;
  const subOnly = seats.length > 0 && seats.every(isSubSeat);
  const seatCount = seats.length;

  // Gợi ý khách quá khứ theo SĐT (≥ 3 số, chờ 300ms sau khi ngừng gõ): chọn một dòng thì điền tên, SĐT, trạm đi / đến. Chỉ ở form đặt MỚI.
  const [phoneQ, setPhoneQ] = useState('');
  useEffect(() => {
    const d = f.phone.replace(/\D/g, '');
    const t = setTimeout(() => setPhoneQ(isEdit || readOnly ? '' : d), 300);
    return () => clearTimeout(t);
  }, [f.phone, isEdit, readOnly]);
  const sugQ = useQuery(ticketQueries.customerSuggest(phoneQ));
  const sugs: CustomerSuggestion[] = sugQ.status === 'success' ? sugQ.data : [];
  const sugLabel = (c: CustomerSuggestion) => `${c.phone} · ${c.name || 'Khách lẻ'}${c.firstStop || c.lastStop ? ` · ${c.firstStop} → ${c.lastStop}` : ''}`;
  const pickCustomer = (label: string) => {
    const c = sugs.find((x) => sugLabel(x) === label);
    if (!c) return;
    const fromSt = fromStations.find((x) => x.id === c.fromStationId);
    const toSt = toStations.find((x) => x.id === c.toStationId);
    setF((x) => ({ ...x, phone: c.phone, name: x.name.trim() ? x.name : c.name, fromName: fromSt?.name ?? x.fromName, toName: toSt?.name ?? x.toName }));
    setDirty(true);
  };
  const fromId = findStationByName(fromStations, f.fromName)?.id ?? null;
  const toId = findStationByName(toStations, f.toName)?.id ?? null;
  // Trạm đi trùng trạm đến: báo ngay dưới ô Trạm đến và ẩn trạm đối diện khỏi danh sách chọn (không đợi bấm lưu).
  const stationClash = isSameStation({ id: fromId, name: f.fromName }, { id: toId, name: f.toName });
  const fare = fareOf(map.fares, fromId, toId);
  const priceLocked = readOnly || onlineHold || allMode || (!perms.changePrice && fare != null);
  const priceNum = parseMoney(f.price);
  const total = (Number.isFinite(priceNum) ? priceNum : 0) * seatCount;
  const paidBefore = ticket ? Math.max(0, ticket.paidAmount) : 0;

  // Đổi trạm → tra lại giá theo cặp trạm khách chọn (syncTicketFareFromStations của bản cũ). Vé đang sửa giữ giá đã chụp tới khi đổi trạm.
  const fareKey = `${fromId}>${toId}>${f.isDouble}>${fare ? doublePrice(fare) : 0}`;
  // Làm ngay lúc render khi khoá giá đổi so với lần trước (không cần effect + một lượt vẽ với giá cũ).
  const [lastFareKey, setLastFareKey] = useState(fareKey);
  if (fareKey !== lastFareKey) {
    setLastFareKey(fareKey);
    // Vé chỉ xem không đổi giá. Loại xe không có giá ghế đôi (vd giường 34 chỗ) thì không cho giữ ghế đôi: bỏ tick, lấy giá đơn.
    if (!readOnly && fare)
      setF((x) => ({ ...x, isDouble: x.isDouble && hasDoubleSeat(fare), price: String(x.isDouble && hasDoubleSeat(fare) ? doublePrice(fare) : fare.price) }));
    else if (!readOnly && fromId != null && toId != null) setF((x) => ({ ...x, price: '' }));
  }

  // Esc đóng panel (khi không có modal con đang mở — modal con tự xử lý Esc của nó).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !depositOpen && !sellOpen && !pending) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [depositOpen, sellOpen, pending, onClose]);

  /** Chọn điểm dừng ở ô Địa điểm rước / Trung chuyển đến thì tự điền Trạm đi / Trạm đến theo trạm gắn với điểm dừng (autoFillStationFromTransship của bản cũ). */
  const pickStopStation = (stopName: string, key: 'fromName' | 'toName', options: StationOption[], current: number | null, otherId: number | null) => {
    const stationId = stationOfStop(stops, stopName, current);
    const st = stationId == null || stationId === current ? null : options.find((x) => x.id === stationId);
    if (st && st.id === otherId) return showToast(`Điểm dừng này thuộc trạm ${st.name} — trùng với ${key === 'fromName' ? 'trạm đến' : 'trạm đi'}, không tự điền.`, 'warning');
    if (st) set(key, st.name);
  };

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => {
    setF((x) => ({ ...x, [k]: v }));
    setDirty(true);
  };

  /**
   * Điểm dừng đã chọn (C29): chữ khớp đúng tên một điểm dừng của trạm đi thì lưu id, gõ tay không khớp thì null. Vé đang sửa mà không đổi chữ lẫn trạm đi
   * thì giữ id cũ (kể cả khi chưa tải được danh sách điểm dừng).
   */
  const pickupStopId = (): number | null => {
    if (ticket?.pickupStopId != null && f.pickup.trim() === ticket.pickupAddress.trim() && fromId === ticket.fromStationId) return ticket.pickupStopId;
    return resolveStopId(stops, fromId, f.pickup);
  };
  /** Như pickupStopId nhưng cho ô Trung chuyển đến: điểm dừng của TRẠM ĐẾN. */
  const dropoffStopId = (): number | null => {
    if (ticket?.dropoffStopId != null && f.dropoff.trim() === ticket.dropoffAddress.trim() && toId === ticket.toStationId) return ticket.dropoffStopId;
    return resolveStopId(stops, toId, f.dropoff);
  };

  const form = (): TicketFormInput => ({
    customerName: f.name.trim(),
    phone: f.phone.trim(),
    phoneExtra: f.phoneExtra.map((x) => x.trim()).filter(Boolean),
    guestType: f.guestType,
    fromStationId: fromId,
    toStationId: toId,
    firstStop: f.fromName.trim(),
    lastStop: f.toName.trim(),
    pickupAddress: f.guestType === 'Khách trạm' ? '' : f.pickup.trim(),
    pickupStopId: f.guestType === 'Khách trạm' ? null : pickupStopId(),
    dropoffAddress: f.dropoff.trim(),
    dropoffStopId: dropoffStopId(),
    hasLuggage: f.luggage,
    luggageNote: f.luggage ? f.luggageNote.trim() : '',
    note: f.note.trim(),
    agentId: f.agentOn ? f.agentId : null,
    unitPrice: Number.isFinite(priceNum) ? priceNum : -1,
    isDoubleSeat: f.isDouble,
    zeroPriceReason: f.zeroReason.trim(),
  });

  /** Bộ kiểm chung B4 + quyền giá 0đ. Trả form hợp lệ hoặc null. */
  const check = (depositAmount: number): TicketFormInput | null => {
    const v = form();
    const e = validateTicket(v, {
      settings,
      seatCount,
      depositAmount,
      editing: ticket ?? undefined,
      agentTicked: f.agentOn,
      routeStops: map.routeStops,
    });
    if (!f.price.trim()) e.unitPrice = 'Cặp trạm chưa có giá — nhập giá vé.';
    if (v.unitPrice === 0 && !perms.changePrice) e.unitPrice = 'Giá vé 0đ cần quyền đổi giá (change_price).';
    if (ticket && v.unitPrice * seatCount < paidBefore) e.unitPrice = `Tiền vé không được nhỏ hơn số đã thu (${formatMoney(paidBefore)}).`;
    // Nối tuyến: trạm đi phải đứng trước trạm đến, cả hai trong chặng trống (backend kiểm lại — trùng chặng → 409 SEAT_TAKEN).
    if (segment && fromId != null && toId != null && (stopSeq(segStops, fromId) ?? 0) >= (stopSeq(segStops, toId) ?? 0))
      e.lastStop = 'Trạm đến phải nằm sau trạm đi trên lộ trình.';
    setErrors(e);
    return Object.keys(e).length ? null : v;
  };

  const run = async (fn: () => Promise<string>) => {
    setPending(true);
    setServerError(null);
    try {
      onDone(await fn());
    } catch (err) {
      setServerError(describeError(err));
      setPending(false);
    }
  };

  const save = () => {
    const amount = deposit?.amount ?? 0;
    const v = check(amount);
    if (!v) return;
    if (ticket) {
      void run(async () => {
        if (allMode) {
          // "Tất cả": thông tin chung áp cho mọi vé đang đặt của nhóm; giá và cọc giữ nguyên của vé đầu (khoá ở form).
          const head = mates[0];
          await ticketApi.editHoldTicket(head.id, v, { amount: head.depositAmount, method: head.depositMethod ?? 'Tiền mặt' }, 'group');
          return `Đã lưu thông tin chung cho ${mates.length} vé của nhóm.`;
        }
        // Nút "Tất cả" bật: thông tin chung áp cho mọi vé đang đặt của nhóm; giá và cọc vẫn của riêng vé này.
        await ticketApi.editHoldTicket(ticket.id, v, { amount, method: deposit?.method ?? 'Tiền mặt' }, groupEdit ? (applyAll ? 'group' : 'one') : undefined);
        return applyAll && groupEdit ? `Đã lưu thông tin chung cho ${mates.length} vé của nhóm.` : `Đã lưu thay đổi vé ${ticket.ticketNo}.`;
      });
    } else {
      void run(async () => {
        // Nhiều ghế → backend tạo mỗi ghế một vé (mã vé khác nhau) cùng một nhóm, cọc chia đều theo ghế.
        const r = await ticketApi.bookTicket(
          trip.id,
          seats.map((x) => x.seatCode),
          v,
          deposit,
        );
        return `Đã đặt ${ticketNosText(r)} — ghế ${seats.map(seatLabel).join(', ')}.`;
      });
    }
  };

  const openSell = () => {
    if (check(ticket ? Math.min(deposit?.amount ?? 0, total) : 0)) setSellOpen(true);
  };
  const sell = async (method: PayMethod) => {
    const v = form();
    const codes = seats.map((x) => x.seatCode);
    if (allMode) {
      // "Tất cả": bán lần lượt từng vé của nhóm (mỗi vé thu phần còn lại của nó); nội dung sửa chỉ gửi kèm vé đầu (áp cho cả nhóm).
      const printed: Array<{ seatCode: string; soldTicketId: number; ticket: Ticket }> = [];
      for (const [i, m] of mates.entries()) {
        const sold = await ticketApi.sellTicket(m.id, m.seatCodes, method, i === 0 ? v : null);
        m.seatCodes.forEach((seatCode) =>
          printed.push({
            seatCode,
            soldTicketId: sold.ticketId,
            ticket: { ...m, ...v, ticketNo: sold.ticketNo, status: 'sold', agentName: '', zeroPriceReason: v.zeroPriceReason } as Ticket,
          }),
        );
      }
      await printSoldTickets(trip, printed, method);
      return onDone(`Đã bán ${mates.length} vé — ghế ${seats.map(seatLabel).join(', ')}.`);
    }
    const r = ticket ? await ticketApi.sellTicket(ticket.id, codes, method, v) : await ticketApi.sellNewTicket(trip.id, codes, v, method);
    await printSoldTickets(
      trip,
      codes.map((seatCode) => {
        // Bán mới nhiều ghế: mỗi ghế có vé riêng (tickets[]); bán vé có sẵn / backend cũ: một vé cho mọi ghế.
        const own = createdTicketOf(r, seatCode);
        return {
          seatCode,
          soldTicketId: own.ticketId,
          ticket: { ...(ticket ?? ({} as Ticket)), ...v, ticketNo: own.ticketNo, status: 'sold', agentName: '', zeroPriceReason: v.zeroPriceReason } as Ticket,
        };
      }),
      method,
    );
    onDone(`Đã bán ${ticketNosText(r)} — ghế ${seats.map(seatLabel).join(', ')}.`);
  };

  const reprint = () => {
    if (ticket) onReprint(ticket.seatCodes);
  };

  const segText = segment ? `${map.routeStops[segment.from]?.name ?? ''} → ${map.routeStops[segment.to]?.name ?? ''}` : '';
  const title = readOnly ? 'Thông tin ghế' : allMode ? 'Sửa thông tin nhóm' : isEdit ? 'Sửa thông tin ghế' : segment ? 'Nối tuyến' : 'Đặt vé';
  const tripLine = `${trip.departTime} - ${trip.routeLabel || trip.name} • ${formatDate(trip.departDate)}`;
  const seatText = seats.map(seatLabel).join(', ');
  const needsPickup = f.guestType !== 'Khách trạm';
  const err = (k: TicketField) => (errors[k] ? <span className={p.err}>{errors[k]}</span> : null);
  const field = (label: ReactNode, child: ReactNode, k?: TicketField) => (
    <div className={p.field}>
      {label}
      {child}
      {k && err(k)}
    </div>
  );

  return (
    <div className={p.overlay} onMouseDown={(e) => e.target === e.currentTarget && !pending && !dirty && onClose()}>
      <div className={p.panel} role="dialog" aria-modal="true" aria-label={`${title} - Ghế ${seatText}`}>
        <div className={p.head}>
          <div>
            <h2>
              {title} - Ghế {seatText}
            </h2>
            <div className={p.sub}>
              {tripLine}
              {segment && <> • Chặng trống: {segText}</>}
              {ticket && ` • Vé ${ticket.ticketNo}${allMode ? ` (+${mates.length - 1} vé)` : ''}`}
              {ticket && (ticket.bookedByCode || ticket.bookedByName) && (
                <span title={ticket.bookedByName ? `Người đặt: ${ticket.bookedByName}` : undefined}> • Đặt: {ticket.bookedByCode || ticket.bookedByName}</span>
              )}
              {ticket && (ticket.soldByCode || ticket.soldByName) && (
                <span title={ticket.soldByName ? `Người bán: ${ticket.soldByName}` : undefined}> • Bán: {ticket.soldByCode || ticket.soldByName}</span>
              )}
            </div>
          </div>
          <button type="button" className={p.close} aria-label="Đóng" onClick={onClose} disabled={pending}>
            {CLOSE}
          </button>
        </div>

        <div className={p.body}>
          <fieldset className={p.form} disabled={readOnly || onlineHold || pending} style={{ border: 'none', margin: 0, padding: 0, minWidth: 0 }}>
            {groupSeats.length > 1 && (
              <div className={p.chips}>
                {groupEdit && !readOnly && (
                  <button
                    type="button"
                    className={cx(p.chip, p.chipBtn, (allMode || applyAll) && p.chipOn)}
                    aria-pressed={allMode || applyAll}
                    disabled={allMode}
                    title="Bật: khi lưu, thông tin chung (khách, chặng, điểm đón / trả, hành lý, ghi chú, đại lý) áp cho TẤT CẢ ghế đang đặt của nhóm"
                    onClick={() => setApplyAll((v) => !v)}
                  >
                    Tất cả
                  </button>
                )}
                {groupSeats.map((x) => (
                  <span key={x.seatCode} className={cx(p.chip, groupEdit && !allMode && seats.some((s) => s.seatCode === x.seatCode) && p.chipOn)}>
                    {seatLabel(x)}
                  </span>
                ))}
              </div>
            )}
            <div className={p.row} style={{ '--cols': 3 } as CSSProperties}>
              <div className={p.field}>
                <label htmlFor="bkPhone">Số điện thoại {settings.requirePhone && !isEdit && <span className={p.req}>*</span>}</label>
                <div className={p.phoneRow}>
                  <SuggestInput
                    id="bkPhone"
                    type="tel"
                    autoFocus={!readOnly && !phoneLocked}
                    className={cx(errors.phone && p.invalid)}
                    value={f.phone}
                    placeholder="09xxxxxxxx"
                    disabled={phoneLocked}
                    title={phoneLocked ? 'Vé đã có tài xế trung chuyển — SĐT chính không sửa được, chỉ thêm SĐT phụ' : undefined}
                    options={sugs.map(sugLabel)}
                    listMinWidth={420}
                    emptyMessage={phoneQ.length < 3 ? 'Nhập từ 3 số để gợi ý khách cũ' : 'Chưa có khách trùng số này'}
                    onChange={(v) => set('phone', v)}
                    onPick={pickCustomer}
                  />
                  <button
                    type="button"
                    className={p.squareBtn}
                    title="Thêm số điện thoại khác"
                    aria-label="Thêm số điện thoại khác"
                    onClick={() => set('phoneExtra', [...f.phoneExtra, ''])}
                  >
                    +
                  </button>
                </div>
                {f.phoneExtra.length > 0 && (
                  <div className={p.extraList}>
                    {f.phoneExtra.map((ph, i) => (
                      <div key={i} className={p.phoneRow}>
                        <input
                          type="tel"
                          aria-label={`Số điện thoại phụ ${i + 1}`}
                          value={ph}
                          placeholder="Số khác"
                          disabled={i < lockedExtras}
                          onChange={(e) =>
                            set(
                              'phoneExtra',
                              f.phoneExtra.map((x, j) => (j === i ? e.target.value : x)),
                            )
                          }
                        />
                        {i >= lockedExtras && (
                          <button
                            type="button"
                            className={p.squareBtn}
                            aria-label="Bỏ số này"
                            onClick={() =>
                              set(
                                'phoneExtra',
                                f.phoneExtra.filter((_, j) => j !== i),
                              )
                            }
                          >
                            −
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                {err('phone')}
              </div>
              {field(
                <label htmlFor="bkName">Họ và tên {settings.requireName && !isEdit && <span className={p.req}>*</span>}</label>,
                <input
                  id="bkName"
                  className={cx(errors.customerName && p.invalid)}
                  value={f.name}
                  placeholder="Nguyễn Văn A"
                  onChange={(e) => set('name', e.target.value)}
                />,
                'customerName',
              )}
              {field(
                <label htmlFor="bkType">Loại khách</label>,
                <select id="bkType" value={f.guestType} onChange={(e) => set('guestType', e.target.value as GuestType)}>
                  {GUEST_TYPES.map((g) => (
                    <option key={g}>{g}</option>
                  ))}
                </select>,
              )}
            </div>

            <div className={p.row} style={{ '--cols': needsPickup ? 2 : 1 } as CSSProperties}>
              {field(
                <label htmlFor="bkFrom">Trạm đi</label>,
                <>
                  <SuggestInput
                    id="bkFrom"
                    className={cx(errors.firstStop && p.invalid)}
                    value={f.fromName}
                    placeholder="Chọn trạm đi..."
                    options={fromStations.filter((x) => !isSameStation(x, { id: toId, name: f.toName })).map((x) => x.name)}
                    emptyMessage="Không tìm thấy trạm"
                    onChange={(v) => set('fromName', v)}
                  />
                </>,
                'firstStop',
              )}
              {needsPickup &&
                field(
                  <label htmlFor="bkPickup">
                    {f.guestType === 'Trung chuyển' ? 'Trung chuyển đi' : 'Địa điểm rước'} <span className={p.req}>*</span>
                  </label>,
                  <SuggestInput
                    id="bkPickup"
                    className={cx(errors.pickupAddress && p.invalid)}
                    value={f.pickup}
                    placeholder={f.guestType === 'Trung chuyển' ? 'Nơi trung chuyển...' : 'Nhập địa điểm rước...'}
                    options={stopNamesFor(stops, fromId)}
                    emptyMessage="Không tìm thấy địa điểm"
                    onChange={(v) => set('pickup', v)}
                    onPick={(v) => pickStopStation(v, 'fromName', fromStations, fromId, toId)}
                  />,
                  'pickupAddress',
                )}
            </div>

            <div className={p.row}>
              {field(
                <label htmlFor="bkTo">
                  Trạm đến <span className={p.req}>*</span>
                </label>,
                <>
                  <SuggestInput
                    id="bkTo"
                    className={cx((errors.lastStop || stationClash) && p.invalid)}
                    value={f.toName}
                    placeholder="Chọn trạm đến..."
                    options={toStations.filter((x) => !isSameStation(x, { id: fromId, name: f.fromName })).map((x) => x.name)}
                    emptyMessage="Không tìm thấy trạm"
                    onChange={(v) => set('toName', v)}
                  />
                  {stationClash && !errors.lastStop && <span className={p.err}>{SAME_STATION_MESSAGE}</span>}
                </>,
                'lastStop',
              )}
              {field(
                <label htmlFor="bkDrop">Trung chuyển đến</label>,
                <SuggestInput
                  id="bkDrop"
                  value={f.dropoff}
                  placeholder="Nhập trung chuyển đến..."
                  options={stopNamesFor(stops, toId)}
                  emptyMessage="Không tìm thấy địa điểm"
                  onChange={(v) => set('dropoff', v)}
                  onPick={(v) => pickStopStation(v, 'toName', toStations, toId, fromId)}
                />,
              )}
            </div>

            <div className={p.row}>
              {field(
                <label htmlFor="bkNote">Ghi chú</label>,
                <input id="bkNote" value={f.note} placeholder="Ghi chú thêm..." onChange={(e) => set('note', e.target.value)} />,
              )}
              <div className={p.field}>
                <span className={p.fieldLabel}>&nbsp;</span>
                <label className={p.check}>
                  <input type="checkbox" checked={f.luggage} onChange={(e) => set('luggage', e.target.checked)} />
                  Có baga kèm theo
                </label>
              </div>
            </div>
            {f.luggage &&
              field(
                <label htmlFor="bkLugNote">Ghi chú baga</label>,
                <input id="bkLugNote" value={f.luggageNote} placeholder="VD: 1 vali lớn, 2 túi xách..." onChange={(e) => set('luggageNote', e.target.value)} />,
              )}
            {allMode && !readOnly && (
              <div className={p.sub}>Đang sửa thông tin chung của cả nhóm (khách, chặng, điểm đón / trả, hành lý, ghi chú, đại lý): áp cho mọi vé đang đặt của nhóm. Giá và cọc giữ nguyên.</div>
            )}
          </fieldset>

          <div className={p.ticketWrap}>
            <div className={p.ticket}>
              <div className={p.tHead}>
                <div>
                  <div className={p.tRoute}>{trip.routeLabel || trip.name}</div>
                  <div className={p.tTime}>
                    {trip.departTime} • {formatDate(trip.departDate)}
                  </div>
                </div>
                <span className={p.tSeat} title={seatText}>
                  {seatText}
                </span>
              </div>
              <div className={p.dash} />
              <div className={p.kv}>
                <span>Khách</span>
                <span>{f.name || '—'}</span>
              </div>
              <div className={p.kv}>
                <span>SĐT</span>
                <span>{[f.phone, ...f.phoneExtra].filter((x) => x.trim()).join(', ') || '—'}</span>
              </div>
              <div className={p.kv}>
                <span>Trạm đi</span>
                <span>{f.fromName || '—'}</span>
              </div>
              <div className={p.kv}>
                <span>Trạm đến</span>
                <span>{f.toName || '—'}</span>
              </div>
              {needsPickup && (
                <div className={p.kv}>
                  <span>{f.guestType === 'Trung chuyển' ? 'TC đi' : 'Điểm rước'}</span>
                  <span>{f.pickup || '—'}</span>
                </div>
              )}
              {f.dropoff && (
                <div className={p.kv}>
                  <span>TC đến</span>
                  <span>{f.dropoff}</span>
                </div>
              )}
              {f.luggage && (
                <div className={p.kv}>
                  <span>Baga</span>
                  <span>{f.luggageNote || 'Có'}</span>
                </div>
              )}
              <div className={p.kv}>
                <span>Ghi chú</span>
                <span>{f.note || '—'}</span>
              </div>
              {ticket && (
                <div className={p.kv}>
                  <span>Đã thu</span>
                  <span>{formatMoney(Math.max(0, ticket.paidAmount))}</span>
                </div>
              )}
              {deposit && !subOnly && ticket?.status !== 'sold' && (
                <div className={p.kv}>
                  <span>Đã cọc</span>
                  <span>
                    {formatMoney(deposit.amount)} ({deposit.method})
                    {!readOnly && !allMode && (
                      <button
                        type="button"
                        className={p.err}
                        style={{ marginLeft: 6, border: 'none', background: 'none', cursor: 'pointer' }}
                        onClick={() => setDepositOpen(true)}
                      >
                        Sửa
                      </button>
                    )}
                  </span>
                </div>
              )}
              <div className={p.dash} />
              <div className={p.priceRow}>
                <label className={p.priceLabel} htmlFor="bkPrice">
                  Giá vé{seatCount > 1 ? ' / ghế' : ''}
                </label>
                <ThousandField
                  id="bkPrice"
                  className={p.priceInput}
                  wrapClassName={p.priceWrap}
                  autoWidth
                  suffixClassName={p.priceSuffix}
                  value={f.price}
                  placeholder="Nhập giá"
                  disabled={priceLocked || pending}
                  title={priceLocked && !readOnly ? 'Giá theo bảng giá — cần quyền đổi giá để sửa' : 'Nhấp để sửa giá vé'}
                  onChange={(v) => set('price', v)}
                />
              </div>
              {seatCount > 1 && (
                <div className={p.priceHint}>
                  Tổng {formatMoney(total)} cho {seatCount} ghế
                </div>
              )}
              {!fare && !readOnly && toId != null && <div className={p.priceHint}>Cặp trạm chưa có giá ở Quản lý giá — nhập tay.</div>}
              {errors.unitPrice && <div className={p.err}>{errors.unitPrice}</div>}
              {priceNum === 0 && (
                <div className={p.zeroReason}>
                  <label htmlFor="bkZero">
                    Lý do giá 0đ <span className={p.req}>*</span>
                  </label>
                  <input
                    id="bkZero"
                    value={f.zeroReason}
                    disabled={readOnly || pending}
                    placeholder="VD: Vé mời, khách nội bộ..."
                    onChange={(e) => set('zeroReason', e.target.value)}
                  />
                  {err('zeroPriceReason')}
                </div>
              )}
              <div className={p.blocks}>
                {!subOnly && ticket?.status !== 'sold' && (
                  <label className={cx(p.check, readOnly && p.checkDisabled)}>
                    <input
                      type="checkbox"
                      checked={!!deposit}
                      disabled={readOnly || pending || allMode}
                      onChange={(e) => {
                        if (e.target.checked) setDepositOpen(true);
                        else {
                          setDeposit(null);
                          setDirty(true);
                        }
                      }}
                    />
                    Đặt cọc
                  </label>
                )}
                {hasDoubleSeat(fare) && fare && (
                  <label className={cx(p.check, readOnly && p.checkDisabled)} title={`Giá ghế đôi ${formatMoney(doublePrice(fare))}`}>
                    <input type="checkbox" checked={f.isDouble} disabled={readOnly || pending || allMode} onChange={(e) => set('isDouble', e.target.checked)} />
                    Ghế đôi
                  </label>
                )}
              </div>
              {errors.deposit && <div className={p.err}>{errors.deposit}</div>}
              <div className={p.blocks}>
                <label className={cx(p.check, readOnly && p.checkDisabled)} style={f.agentOn ? { flex: '0 0 auto' } : undefined}>
                  <input
                    type="checkbox"
                    checked={f.agentOn}
                    disabled={readOnly || pending}
                    onChange={(e) => {
                      set('agentOn', e.target.checked);
                      if (!e.target.checked) set('agentId', null);
                    }}
                  />
                  Đại lý
                </label>
                {f.agentOn && (
                  <select
                    className={cx(p.agentSelect, errors.agentId && p.invalid)}
                    aria-label="Chọn đại lý"
                    value={f.agentId ?? ''}
                    disabled={readOnly || pending}
                    onChange={(e) => set('agentId', e.target.value ? Number(e.target.value) : null)}
                  >
                    <option value="">-- Chọn đại lý --</option>
                    {agents.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                    {ticket?.agentId != null && !agents.some((a) => a.id === ticket.agentId) && (
                      <option value={ticket.agentId}>{ticket.agentName} (đã ngừng)</option>
                    )}
                  </select>
                )}
              </div>
              {err('agentId')}
            </div>
          </div>
          {ticket && canViewHistory && <TicketTimeline ticketId={ticket.id} ticketNo={ticket.ticketNo} count={ticket.historyCount} />}
        </div>

        <div className={p.foot}>
          {serverError ? (
            <div className={cx(p.alert, p.note)}>{serverError}</div>
          ) : (
            (readOnly || onlineHold) && (
              <span className={p.note}>
                {onlineHold && ticket
                  ? onlinePendingNote(ticket, formatDateTime)
                  : trip.sellLocked
                  ? 'Phơi đã khoá — chỉ xem.'
                  : ticket?.status === 'sold'
                    ? 'Vé đã bán chỉ xem — nhập sai thì hủy ghế rồi đặt lại.'
                    : 'Bạn không có quyền thao tác vé này.'}
              </span>
            )
          )}
          <button type="button" className={p.btn} onClick={onClose} disabled={pending}>
            {readOnly ? 'Đóng' : 'Hủy'}
          </button>
          {ticket?.status === 'sold' && (
            <button type="button" className={cx(p.btn, p.btnSell)} onClick={reprint}>
              {PRINT}
              In lại vé
            </button>
          )}
          {!readOnly && !onlineHold && !subOnly && perms.canBook && (
            <button type="button" className={cx(p.btn, p.btnPrimary)} onClick={save} disabled={pending} aria-busy={pending || undefined}>
              {SAVE}
              {pending ? 'Đang lưu...' : isEdit ? 'Lưu thay đổi' : 'Đặt vé'}
            </button>
          )}
          {!readOnly && perms.canSell && (
            <button
              type="button"
              className={cx(p.btn, p.btnSell)}
              onClick={openSell}
              disabled={pending || trip.vehicleId == null}
              title={trip.vehicleId == null ? 'Phơi chưa có xe — chỉ định xe trước khi bán vé' : undefined}
            >
              {CHECK}
              Bán vé
            </button>
          )}
        </div>
      </div>

      {depositOpen && (
        <DepositModal
          initial={deposit}
          max={total}
          onClose={() => setDepositOpen(false)}
          onConfirm={(m) => {
            setDeposit(m);
            setDirty(true);
            setDepositOpen(false);
          }}
        />
      )}
      {sellOpen && (
        <SellPaymentModal
          lines={[
            `Ghế ${seatText} • ${formatMoney(Number.isFinite(priceNum) ? priceNum : 0)} × ${seatCount}`,
            ...(paidBefore ? [`Đã thu trước: ${formatMoney(paidBefore)}`] : []),
          ]}
          due={Math.max(0, total - paidBefore)}
          onClose={() => setSellOpen(false)}
          onConfirm={sell}
        />
      )}
    </div>
  );
}
