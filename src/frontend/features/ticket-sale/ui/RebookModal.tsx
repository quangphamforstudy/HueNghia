import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import {
  doublePrice,
  fareOf,
  hasDoubleSeat,
  GUEST_TYPES,
  TripPickList,
  HOUR_SLOTS,
  HOUR_SLOT_LABEL,
  findStationByName,
  pickableTrips,
  isSellableSeat,
  resolveStopId,
  createdTicketOf,
  ticketNosText,
  seatFreeFor,
  seatHeldByOther,
  seatLabel,
  seatsOn,
  segmentFor,
  segmentOf,
  shortStop,
  stationOfStop,
  stopNamesFor,
  ticketApi,
  ticketQueries,
  validateTicket,
} from '@/entities/ticket';
import type {
  Errors,
  GuestType,
  HistoryRow,
  HourSlot,
  MoneyInput,
  PayMethod,
  StationOption,
  Ticket,
  TicketField,
  TicketFormInput,
  TripSeat,
} from '@/entities/ticket';
import { dataOr, describeError, useQuery } from '@/shared/api';
import { formatDate, formatMoney, isSameStation, SAME_STATION_MESSAGE, toLocalDateStr, useNow } from '@/shared/lib';
import { cx, panelStyles as p, showToast, SuggestInput, DateInput, ThousandField } from '@/shared/ui';
import { CHECK, CLOSE, SAVE } from '@/shared/ui/icons';
import { printSoldTickets } from '../lib/printSold';
import type { BookingPerms } from '../model/types';
import { DepositModal, parseMoney, SellPaymentModal } from './MoneyModals';
import f from './Panel.module.css';


/**
 * Modal "Đặt lại vé" từ tab Lịch sử (#rebookModal + openRebookFromHistory / confirmRebook / confirmRebookAndSell của bản cũ, B22, C21).
 * Trái: thông tin khách (điền sẵn tên, SĐT, loại khách, chặng, điểm đón / trả, ghi chú — KHÔNG mang hành lý, đại lý, cọc, lý do 0đ,
 * ghế đôi, giá) + chọn phơi (ngày, khung giờ). Phải: chọn ghế trống trên sơ đồ thu nhỏ + giá (tra theo bảng giá phơi mới) / cọc / đại lý.
 * Vé tạo ra là vé MỚI độc lập (rebook = true → fn_rebook), không lưu vé nguồn.
 * Cùng quy tắc trạm / trung chuyển với panel Đặt vé và form Rước liền: trạm phải chọn từ danh sách của phơi (validateTicket), có ô SĐT phụ và
 * ghi chú baga; trạm điền sẵn từ vé cũ mà phơi mới không có thì báo ngay dưới ô để chọn lại.
 * Danh sách phơi CHỈ gồm phơi phù hợp với trạm đi / trạm đến đang nhập (tripServes, chỉ lọc theo trạm đã có; kể cả phơi có trạm của khách ở
 * giữa lộ trình) — ô trạm gợi ý MỌI trạm nên đổi trạm trước khi chọn phơi được; tick "Hiện tất cả phơi" để chọn tay. Thứ tự như Zone 1 màn
 * Đặt vé (sortTripsForList: phơi quá giờ chạy 2 tiếng chưa khởi hành xuống cuối).
 * Sơ đồ ghế cùng quy tắc màn Đặt vé: NỐI TUYẾN (C13) — ghế có vé ở chặng khác, không chồng chặng của khách, vẫn chọn được (màu riêng); ghế
 * người khác đang chọn / giữ (holds) bị khóa kèm tên; phơi chưa có xe thì không Bán vé được (Đặt vé giữ chỗ vẫn được).
 */
export function RebookModal({ row, perms, onClose, onDone }: { row: HistoryRow; perms: BookingPerms; onClose: () => void; onDone: (message: string) => void }) {
  const [date, setDate] = useState(() => toLocalDateStr(Date.now()));
  const [hour, setHour] = useState<HourSlot | ''>('');
  const [tripId, setTripId] = useState<number | null>(null);
  const [codes, setCodes] = useState<string[]>([]);
  const [name, setName] = useState(row.customerName);
  const [phone, setPhone] = useState(row.phone);
  const [phoneExtra, setPhoneExtra] = useState<string[]>(row.phoneExtra);
  const [guestType, setGuestType] = useState<GuestType>(row.guestType);
  const [fromName, setFromName] = useState(row.firstStop);
  const [toName, setToName] = useState(row.lastStop);
  const [pickup, setPickup] = useState(row.pickupAddress);
  const [dropoff, setDropoff] = useState(row.dropoffAddress);
  const [note, setNote] = useState(row.note);
  const [luggage, setLuggage] = useState(false);
  const [luggageNote, setLuggageNote] = useState('');
  const [price, setPrice] = useState('');
  const [zeroReason, setZeroReason] = useState('');
  const [isDouble, setIsDouble] = useState(false);
  const [agentOn, setAgentOn] = useState(false);
  const [agentId, setAgentId] = useState<number | null>(null);
  const [deposit, setDeposit] = useState<MoneyInput | null>(null);
  const [depositOpen, setDepositOpen] = useState(false);
  const [sellOpen, setSellOpen] = useState(false);
  const [errors, setErrors] = useState<Errors<TicketField>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const tripsQ = useQuery(ticketQueries.trips(date));
  const mapQ = useQuery(ticketQueries.seatMap(tripId));
  const agents = dataOr(useQuery(ticketQueries.agents()), []);
  const settings = dataOr(useQuery(ticketQueries.settings()), { requirePhone: true, requireName: false });
  const stops = dataOr(useQuery(ticketQueries.stopOptions()), []);
  // Mọi trạm đang hoạt động — gợi ý ô Trạm đi / Trạm đến trước khi chọn phơi và để biết mã trạm khách đang nhập (lọc phơi).
  const allStations = dataOr(useQuery(ticketQueries.stations()), []);
  /** Mã trạm khách đang nhập: tra theo tên trong danh sách trạm; chữ chưa đổi so với vé cũ thì dùng mã đã chụp ở lịch sử. */
  const custStation = (text: string, original: string, originalId: number | null) =>
    findStationByName(allStations, text)?.id ?? (text.trim() && text.trim() === original.trim() ? originalId : null);
  const custFromId = custStation(fromName, row.firstStop, row.fromStationId);
  const custToId = custStation(toName, row.lastStop, row.toStationId);
  // Chỉ phơi còn bán được (giống bản cũ ẩn phơi đã hủy), đúng khung giờ, và — trừ khi tick "Hiện tất cả phơi" — phù hợp với trạm của khách.
  const now = useNow();
  const { base: openTrips, fit: fitTrips, shown: trips } = pickableTrips(dataOr(tripsQ, []), { fromId: custFromId, toId: custToId, showAll, hour, onlySellable: true }, now);
  const map = mapQ.status === 'success' && mapQ.data?.trip.id === tripId ? mapQ.data : null;

  const fromId = map ? (findStationByName(map.fromStations, fromName)?.id ?? null) : null;
  const toId = map ? (findStationByName(map.toStations, toName)?.id ?? null) : null;
  const stationClash = isSameStation({ id: fromId ?? custFromId, name: fromName }, { id: toId ?? custToId, name: toName });
  const fare = map ? fareOf(map.fares, fromId, toId) : null;
  const priceLocked = !perms.changePrice && fare != null;
  const priceNum = parseMoney(price);
  const seatCount = codes.length;
  const total = (Number.isFinite(priceNum) ? priceNum : 0) * Math.max(1, seatCount);
  const needsPickup = guestType !== 'Khách trạm';
  // Chặng của khách trên lộ trình phơi đang chọn (nối tuyến); null = backend chưa nối tuyến / chưa xác định được trạm → chỉ ghế trống hẳn.
  const lastSeq = map ? map.routeStops.length - 1 : 0;
  const seg = map?.segmented ? segmentFor(map.routeStops, fromId ?? custFromId, toId ?? custToId) : null;
  const segText = (from: number, to: number) => `${shortStop(map?.routeStops[from]?.name ?? '')} → ${shortStop(map?.routeStops[to]?.name ?? '')}`;
  const noVehicle = map != null && map.trip.vehicleId == null;
  /** Trạm (điền sẵn từ vé cũ hoặc gõ tay) không có trong danh sách trạm của phơi đang chọn → báo ngay dưới ô, chưa cần bấm Đặt. */
  const stationHint = (text: string, id: number | null, label: string) =>
    map && text.trim() && id == null ? `${label} "${text.trim()}" không có trong phơi này — chọn lại từ gợi ý.` : null;
  /** Chọn điểm dừng thì tự điền Trạm đi / Trạm đến theo trạm gắn với điểm dừng (như panel Đặt vé). */
  const pickStopStation = (stopName: string, setStation: (name: string) => void, options: StationOption[], current: number | null, otherId: number | null) => {
    const stationId = stationOfStop(stops, stopName, current);
    const st = stationId == null || stationId === current ? null : options.find((x) => x.id === stationId);
    if (st && st.id === otherId) return showToast(`Điểm dừng này thuộc trạm ${st.name} — trùng với trạm còn lại, không tự điền.`, 'warning');
    if (st) setStation(st.name);
  };

  // Đổi phơi / trạm / ghế đôi → tra lại giá theo bảng giá của phơi mới (updateRebookPricePreview của bản cũ).
  const fareKey = `${map?.trip.id}>${fromId}>${toId}>${isDouble}`;
  // Hai đồng bộ dưới đây làm ngay lúc render khi giá trị đổi so với lần trước (không cần effect + một lượt vẽ với dữ liệu cũ).
  const [lastFareKey, setLastFareKey] = useState('');
  if (map && fareKey !== lastFareKey) {
    setLastFareKey(fareKey);
    if (fare) {
      if (isDouble && !hasDoubleSeat(fare)) setIsDouble(false);
      setPrice(String(isDouble && hasDoubleSeat(fare) ? doublePrice(fare) : fare.price));
    }
    // Cặp trạm đủ mà chưa có giá → nhập tay; chưa đủ trạm → tạm hiện giá niêm yết ghế trống của phơi.
    else setPrice(fromId != null && toId != null ? '' : String(map.seats.find((x) => x.ticketId == null && !x.isHidden)?.price ?? ''));
  }

  // Đổi trạm / khung giờ làm phơi đang chọn rơi khỏi danh sách → bỏ chọn phơi và ghế (tránh đặt vào phơi không còn hiện).
  const tripVisible = tripId == null || trips.some((t) => t.id === tripId);
  if (tripsQ.status === 'success' && !tripVisible) {
    setTripId(null);
    setCodes([]);
    setDeposit(null);
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !depositOpen && !sellOpen && !pending && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [depositOpen, sellOpen, pending, onClose]);

  const pickTrip = (id: number) => {
    if (id === tripId) return;
    setTripId(id);
    setCodes([]);
    setDeposit(null);
  };
  const toggleSeat = (seat: TripSeat) => setCodes((c) => (c.includes(seat.seatCode) ? c.filter((x) => x !== seat.seatCode) : [...c, seat.seatCode]));

  const form = (): TicketFormInput => ({
    customerName: name.trim(),
    phone: phone.trim(),
    phoneExtra: phoneExtra.map((x) => x.trim()).filter(Boolean),
    guestType,
    fromStationId: fromId,
    toStationId: toId,
    firstStop: fromName.trim(),
    lastStop: toName.trim(),
    pickupAddress: needsPickup ? pickup.trim() : '',
    pickupStopId: needsPickup ? resolveStopId(stops, fromId, pickup) : null,
    dropoffAddress: dropoff.trim(),
    dropoffStopId: resolveStopId(stops, toId, dropoff),
    hasLuggage: luggage,
    luggageNote: luggage ? luggageNote.trim() : '',
    note: note.trim(),
    agentId: agentOn ? agentId : null,
    unitPrice: Number.isFinite(priceNum) ? priceNum : -1,
    isDoubleSeat: isDouble,
    zeroPriceReason: zeroReason.trim(),
  });
  /** Bộ kiểm chung B4 (cùng panel Đặt vé) + phải chọn phơi và ghế. */
  const check = (depositAmount: number): TicketFormInput | null => {
    if (!map || !seatCount) {
      setServerError('Chọn phơi xe và ít nhất 1 ghế trống.');
      return null;
    }
    // Đổi trạm sau khi chọn ghế có thể làm chặng của khách chồng vé khác trên ghế (nối tuyến) → báo trước khi gửi.
    const clash = codes.filter((c) => {
      const st = map.seats.find((x) => x.seatCode === c);
      return !st || !seatFreeFor(st, seg, lastSeq, null);
    });
    if (clash.length) {
      setServerError(`Ghế ${clash.join(', ')} không còn trống chặng của khách — bỏ chọn hoặc đổi trạm.`);
      return null;
    }
    const v = form();
    const e = validateTicket(v, { settings, seatCount, depositAmount, agentTicked: agentOn, routeStops: map.routeStops });
    if (!price.trim()) e.unitPrice = 'Cặp trạm chưa có giá — nhập giá vé.';
    if (v.unitPrice === 0 && !perms.changePrice) e.unitPrice = 'Giá vé 0đ cần quyền đổi giá (change_price).';
    setErrors(e);
    setServerError(null);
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
  const book = () => {
    const v = check(deposit?.amount ?? 0);
    if (!v || !map) return;
    void run(async () => {
      const r = await ticketApi.bookTicket(map.trip.id, codes, v, deposit, true);
      return `Đã đặt lại ${ticketNosText(r)} — ghế ${codes.join(', ')} (${map.trip.departTime} ${formatDate(map.trip.departDate)}).`;
    });
  };
  const sell = async (method: PayMethod) => {
    const v = form();
    if (!map) return;
    const r = await ticketApi.sellNewTicket(map.trip.id, codes, v, method, true);
    await printSoldTickets(
      map.trip,
      codes.map((seatCode) => {
        const own = createdTicketOf(r, seatCode);
        return {
          seatCode,
          soldTicketId: own.ticketId,
          ticket: { ...v, ticketNo: own.ticketNo, status: 'sold', agentName: '', seatCodes: r.tickets.length ? [seatCode] : codes } as unknown as Ticket,
        };
      }),
      method,
    );
    onDone(`Đã bán ${ticketNosText(r)} — ghế ${codes.join(', ')} (${map.trip.departTime} ${formatDate(map.trip.departDate)}).`);
  };

  const err = (k: TicketField) => (errors[k] ? <span className={p.err}>{errors[k]}</span> : null);
  const cols = { '--cols': map?.colsPerRow ?? 2 } as CSSProperties;
  const seatTile = (seat: TripSeat) => {
    if (seat.isHidden) return <span key={seat.seatCode} className={cx(f.miniSeat, f.miniHidden)} aria-hidden="true" />;
    const on = codes.includes(seat.seatCode);
    const free = seatFreeFor(seat, seg, lastSeq, null);
    const held = free && !on && map ? seatHeldByOther(map, seat.seatCode, now) : undefined;
    const taken = !free || held != null;
    const shared = free && seat.tickets.length > 0; // nối tuyến: có vé ở chặng khác, chặng của khách còn trống
    const occupied = map?.segmented
      ? seat.tickets
          .map((t) => segmentOf(t, lastSeq))
          .map((g) => segText(g.from, g.to))
          .join(', ')
      : '';
    const title = held
      ? `Ghế đang được ${held.byName || 'người khác'} chọn`
      : !free
        ? `Ghế đã có khách${occupied ? ` (${occupied})` : ''}`
        : shared && seg
          ? `Nối tuyến — đã có vé ${occupied}, còn trống ${segText(seg.from, seg.to)}`
          : on
            ? 'Bỏ chọn ghế'
            : 'Chọn ghế';
    return (
      <button
        key={seat.seatCode}
        type="button"
        className={cx(f.miniSeat, taken ? f.miniTaken : on ? f.miniOn : shared ? f.miniShared : f.miniEmpty)}
        disabled={taken || pending}
        aria-pressed={on}
        aria-label={`Ghế ${seatLabel(seat)}${title === 'Chọn ghế' || title === 'Bỏ chọn ghế' ? '' : ` — ${title}`}`}
        title={title}
        onClick={() => toggleSeat(seat)}
      >
        {seatLabel(seat)}
      </button>
    );
  };
  const floor = (title: string, list: TripSeat[]) =>
    list.length > 0 && (
      <div className={f.miniFloor}>
        <div className={f.miniTitle}>{title}</div>
        <div className={f.miniGrid} style={cols}>
          {list.map(seatTile)}
        </div>
      </div>
    );

  return (
    <div className={p.overlay} onMouseDown={(e) => e.target === e.currentTarget && !pending && onClose()}>
      <div className={cx(p.panel, f.rbPanel)} role="dialog" aria-modal="true" aria-label="Đặt lại vé">
        <div className={p.head}>
          <div>
            <h2>Đặt lại vé</h2>
            <div className={p.sub}>
              Đặt lại từ vé cũ {row.ticketNos.join(', ')}: {row.tripName || row.routeLabel} ({row.departTime} {formatDate(row.departDate)}) — Ghế {row.seatCodes.join(', ')}
            </div>
          </div>
          <button type="button" className={p.close} aria-label="Đóng" onClick={onClose} disabled={pending}>
            {CLOSE}
          </button>
        </div>

        <div className={f.rbBody}>
          <div className={f.rbLeft}>
            <fieldset className={cx(p.form, f.rbForm)} disabled={pending} style={{ border: 'none', margin: 0, padding: 0, minWidth: 0 }}>
              <h3 className={f.rbTitle}>Thông tin khách hàng</h3>
              <div className={cx(p.row, f.rbRow)} style={{ '--cols': 3 } as CSSProperties}>
                <div className={cx(p.field, f.rbField)}>
                  <label htmlFor="rbPhone">Số điện thoại {settings.requirePhone && <span className={p.req}>*</span>}</label>
                  <div className={p.phoneRow}>
                    <input
                      id="rbPhone"
                      type="tel"
                      className={cx(errors.phone && p.invalid)}
                      value={phone}
                      placeholder="09xxxxxxxx"
                      onChange={(e) => setPhone(e.target.value)}
                    />
                    <button
                      type="button"
                      className={p.squareBtn}
                      title="Thêm số điện thoại khác"
                      aria-label="Thêm số điện thoại khác"
                      onClick={() => setPhoneExtra([...phoneExtra, ''])}
                    >
                      +
                    </button>
                  </div>
                  {phoneExtra.length > 0 && (
                    <div className={p.extraList}>
                      {phoneExtra.map((ph, i) => (
                        <div key={i} className={p.phoneRow}>
                          <input
                            type="tel"
                            aria-label={`Số điện thoại phụ ${i + 1}`}
                            value={ph}
                            placeholder="Số khác"
                            onChange={(e) => setPhoneExtra(phoneExtra.map((x, j) => (j === i ? e.target.value : x)))}
                          />
                          <button
                            type="button"
                            className={p.squareBtn}
                            aria-label="Bỏ số này"
                            onClick={() => setPhoneExtra(phoneExtra.filter((_, j) => j !== i))}
                          >
                            −
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  {err('phone')}
                </div>
                <div className={cx(p.field, f.rbField)}>
                  <label htmlFor="rbName">Họ và tên {settings.requireName && <span className={p.req}>*</span>}</label>
                  <input
                    id="rbName"
                    className={cx(errors.customerName && p.invalid)}
                    value={name}
                    placeholder="Nguyễn Văn A"
                    onChange={(e) => setName(e.target.value)}
                  />
                  {err('customerName')}
                </div>
                <div className={cx(p.field, f.rbField)}>
                  <label htmlFor="rbGuest">Loại khách</label>
                  <select id="rbGuest" value={guestType} onChange={(e) => setGuestType(e.target.value as GuestType)}>
                    {GUEST_TYPES.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className={cx(p.row, f.rbRow)} style={{ '--cols': needsPickup ? 2 : 1 } as CSSProperties}>
                <div className={cx(p.field, f.rbField)}>
                  <label htmlFor="rbFrom">Trạm đi</label>
                  <SuggestInput
                    id="rbFrom"
                    className={cx((errors.firstStop || (map && stationHint(fromName, fromId, 'Trạm đi'))) && p.invalid)}
                    value={fromName}
                    placeholder="Chọn trạm đi..."
                    options={(map?.fromStations ?? allStations).filter((x) => !isSameStation(x, { id: toId ?? custToId, name: toName })).map((x) => x.name)}
                    emptyMessage="Không tìm thấy trạm"
                    onChange={setFromName}
                  />
                  {errors.firstStop
                    ? err('firstStop')
                    : stationHint(fromName, fromId, 'Trạm đi') && <span className={p.err}>{stationHint(fromName, fromId, 'Trạm đi')}</span>}
                </div>
                {needsPickup && (
                  <div className={cx(p.field, f.rbField)}>
                    <label htmlFor="rbPickup">
                      {guestType === 'Trung chuyển' ? 'Trung chuyển đi' : 'Địa điểm rước'} <span className={p.req}>*</span>
                    </label>
                    <SuggestInput
                      id="rbPickup"
                      className={cx(errors.pickupAddress && p.invalid)}
                      value={pickup}
                      placeholder={guestType === 'Trung chuyển' ? 'Nơi trung chuyển...' : 'Nhập địa điểm rước...'}
                      options={stopNamesFor(stops, fromId ?? custFromId)}
                      emptyMessage="Không tìm thấy địa điểm"
                      onChange={setPickup}
                      onPick={(v) => pickStopStation(v, setFromName, map?.fromStations ?? allStations, fromId ?? custFromId, toId ?? custToId)}
                    />
                    {err('pickupAddress')}
                  </div>
                )}
              </div>
              <div className={cx(p.row, f.rbRow)}>
                <div className={cx(p.field, f.rbField)}>
                  <label htmlFor="rbTo">
                    Trạm đến <span className={p.req}>*</span>
                  </label>
                  <SuggestInput
                    id="rbTo"
                    className={cx((errors.lastStop || stationClash || (map && stationHint(toName, toId, 'Trạm đến'))) && p.invalid)}
                    value={toName}
                    placeholder="Chọn trạm đến..."
                    options={(map?.toStations ?? allStations).filter((x) => !isSameStation(x, { id: fromId ?? custFromId, name: fromName })).map((x) => x.name)}
                    emptyMessage="Không tìm thấy trạm"
                    onChange={setToName}
                  />
                  {errors.lastStop
                    ? err('lastStop')
                    : stationClash
                      ? <span className={p.err}>{SAME_STATION_MESSAGE}</span>
                      : stationHint(toName, toId, 'Trạm đến') && <span className={p.err}>{stationHint(toName, toId, 'Trạm đến')}</span>}
                </div>
                <div className={cx(p.field, f.rbField)}>
                  <label htmlFor="rbDrop">Trung chuyển đến</label>
                  <SuggestInput
                    id="rbDrop"
                    value={dropoff}
                    placeholder="Nhập trung chuyển đến..."
                    options={stopNamesFor(stops, toId ?? custToId)}
                    emptyMessage="Không tìm thấy địa điểm"
                    onChange={setDropoff}
                    onPick={(v) => pickStopStation(v, setToName, map?.toStations ?? allStations, toId ?? custToId, fromId ?? custFromId)}
                  />
                </div>
              </div>
              <div className={cx(p.row, f.rbRow)}>
                <div className={cx(p.field, f.rbField)}>
                  <label htmlFor="rbNote">Ghi chú</label>
                  <input id="rbNote" value={note} placeholder="Ghi chú thêm..." onChange={(e) => setNote(e.target.value)} />
                </div>
                <div className={cx(p.field, f.rbField)}>
                  <span className={p.fieldLabel}>&nbsp;</span>
                  <label className={p.check}>
                    <input type="checkbox" checked={luggage} onChange={(e) => setLuggage(e.target.checked)} />
                    Có baga kèm theo
                  </label>
                </div>
              </div>
              {luggage && (
                <div className={cx(p.field, f.rbField)}>
                  <label htmlFor="rbLugNote">Ghi chú baga</label>
                  <input id="rbLugNote" value={luggageNote} placeholder="VD: 1 vali lớn, 2 túi xách..." onChange={(e) => setLuggageNote(e.target.value)} />
                </div>
              )}
            </fieldset>

            <div className={cx(p.form, f.rbForm)}>
              <h3 className={f.rbTitle}>Chọn phơi xe</h3>
              <div className={cx(p.row, f.rbRow)}>
                <div className={cx(p.field, f.rbField)}>
                  <DateInput aria-label="Ngày đi" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
                </div>
                <div className={cx(p.field, f.rbField)}>
                  <select aria-label="Khung giờ" value={hour} onChange={(e) => setHour(e.target.value as HourSlot | '')}>
                    <option value="">Tất cả khung giờ</option>
                    {HOUR_SLOTS.map((h) => (
                      <option key={h} value={h}>
                        {HOUR_SLOT_LABEL[h]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <TripPickList
                trips={trips}
                selectedId={tripId}
                onSelect={(t) => pickTrip(t.id)}
                loading={tripsQ.status === 'loading'}
                error={tripsQ.status === 'error' ? tripsQ.message : undefined}
                empty={
                  !showAll && openTrips.length
                    ? 'Không có phơi nào đi được giữa trạm đi / trạm đến của khách trong ngày này — đổi ngày, đổi trạm hoặc tick "Hiện tất cả phơi".'
                    : 'Không có phơi xe phù hợp với bộ lọc.'
                }
                fit={{
                  count: fitTrips.length,
                  total: openTrips.length,
                  showAll,
                  onShowAll: setShowAll,
                  title: `Phơi đi qua ${custFromId != null ? fromName.trim() : 'mọi trạm đi'} → ${custToId != null ? toName.trim() : 'mọi trạm đến'} của khách`,
                }}
                listClassName={f.rbTrips}
              />
            </div>
          </div>

          <div className={f.rbRight}>
            <h3 className={f.rbTitle}>
              Chọn ghế <span className={f.rbCount}>({seatCount} ghế)</span>
            </h3>
            <div className={f.miniMap}>
              {tripId == null ? (
                <div className={f.rbEmpty}>Vui lòng chọn phơi xe trước</div>
              ) : !map ? (
                <div className={f.rbEmpty}>{mapQ.status === 'error' ? mapQ.message : 'Đang tải sơ đồ ghế...'}</div>
              ) : (
                <>
                  <div className={f.miniFloors}>
                    {floor('TẦNG DƯỚI', seatsOn(map.seats, 'down'))}
                    {floor('TẦNG TRÊN', seatsOn(map.seats, 'up'))}
                  </div>
                  {floor('GHẾ PHỤ', [...seatsOn(map.seats, 'sub'), ...seatsOn(map.seats, 'extra').filter(isSellableSeat)])}
                  {seg && (
                    <div className={f.miniLegend}>
                      <span className={cx(f.miniDot, f.miniShared)} /> Nối tuyến (trống {segText(seg.from, seg.to)})
                    </div>
                  )}
                </>
              )}
            </div>

            <div className={cx(p.ticket, f.rbPrice)}>
              <div className={p.priceRow}>
                <label className={p.priceLabel} htmlFor="rbPrice">
                  Giá vé{seatCount > 1 ? ' / ghế' : ''}
                </label>
                <ThousandField
                  id="rbPrice"
                  className={p.priceInput}
                  wrapClassName={p.priceWrap}
                  autoWidth
                  suffixClassName={p.priceSuffix}
                  value={price}
                  placeholder="Nhập giá"
                  disabled={priceLocked || pending}
                  title={priceLocked ? 'Giá theo bảng giá — cần quyền đổi giá để sửa' : 'Nhấp để sửa giá vé'}
                  onChange={setPrice}
                />
              </div>
              {seatCount > 1 && (
                <div className={p.priceHint}>
                  Tổng {formatMoney(total)} cho {seatCount} ghế
                </div>
              )}
              {map && !fare && toId != null && <div className={p.priceHint}>Cặp trạm chưa có giá ở Quản lý giá — nhập tay.</div>}
              {errors.unitPrice && <div className={p.err}>{errors.unitPrice}</div>}
              {priceNum === 0 && (
                <div className={p.zeroReason}>
                  <label htmlFor="rbZero">
                    Lý do giá 0đ <span className={p.req}>*</span>
                  </label>
                  <input
                    id="rbZero"
                    value={zeroReason}
                    disabled={pending}
                    placeholder="VD: Vé mời, khách nội bộ..."
                    onChange={(e) => setZeroReason(e.target.value)}
                  />
                  {err('zeroPriceReason')}
                </div>
              )}
              <div className={p.dash} />
              <div className={p.blocks}>
                <label className={p.check}>
                  <input
                    type="checkbox"
                    checked={!!deposit}
                    disabled={pending || !seatCount}
                    onChange={(e) => (e.target.checked ? setDepositOpen(true) : setDeposit(null))}
                  />
                  {deposit ? `Đã cọc ${formatMoney(deposit.amount)} (${deposit.method})` : 'Đặt cọc'}
                </label>
                {hasDoubleSeat(fare) && fare && (
                  <label className={p.check} title={`Giá ghế đôi ${formatMoney(doublePrice(fare))}`}>
                    <input type="checkbox" checked={isDouble} disabled={pending} onChange={(e) => setIsDouble(e.target.checked)} />
                    Ghế đôi
                  </label>
                )}
              </div>
              {errors.deposit && <div className={p.err}>{errors.deposit}</div>}
              <div className={p.blocks}>
                <label className={p.check} style={agentOn ? { flex: '0 0 auto' } : undefined}>
                  <input
                    type="checkbox"
                    checked={agentOn}
                    disabled={pending}
                    onChange={(e) => {
                      setAgentOn(e.target.checked);
                      if (!e.target.checked) setAgentId(null);
                    }}
                  />
                  Đại lý
                </label>
                {agentOn && (
                  <select
                    className={cx(p.agentSelect, errors.agentId && p.invalid)}
                    aria-label="Chọn đại lý"
                    value={agentId ?? ''}
                    disabled={pending}
                    onChange={(e) => setAgentId(e.target.value ? Number(e.target.value) : null)}
                  >
                    <option value="">-- Chọn đại lý --</option>
                    {agents.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              {err('agentId')}
            </div>
          </div>
        </div>

        <div className={p.foot}>
          {serverError && <div className={cx(p.alert, p.note)}>{serverError}</div>}
          <button type="button" className={p.btn} onClick={onClose} disabled={pending}>
            Hủy
          </button>
          {perms.canBook && (
            <button type="button" className={cx(p.btn, p.btnPrimary)} onClick={book} disabled={pending || !map || !seatCount} aria-busy={pending || undefined}>
              {SAVE}
              {pending ? 'Đang lưu...' : 'Đặt vé'}
            </button>
          )}
          {perms.canSell && (
            <button
              type="button"
              className={cx(p.btn, p.btnSell)}
              onClick={() => check(0) && setSellOpen(true)}
              disabled={pending || !map || !seatCount || noVehicle}
              title={noVehicle ? 'Phơi chưa có xe — chỉ định xe trước khi bán vé' : undefined}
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
            setDepositOpen(false);
          }}
        />
      )}
      {sellOpen && (
        <SellPaymentModal
          lines={[`Ghế ${codes.join(', ')} • ${formatMoney(Number.isFinite(priceNum) ? priceNum : 0)} × ${seatCount}`]}
          due={total}
          onClose={() => setSellOpen(false)}
          onConfirm={sell}
        />
      )}
    </div>
  );
}
