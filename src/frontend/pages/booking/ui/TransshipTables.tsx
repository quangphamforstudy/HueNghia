import { useMemo, useState } from 'react';
import { mergePaxRows, noteWithReason, paxRows, phonesOf, shuttleTicketPrinted, ticketsOfRow } from '@/entities/ticket';
import type { PaxRow, SeatMap, Ticket } from '@/entities/ticket';
import { printTargets, transshipApi } from '@/entities/transship';
import { describeError } from '@/shared/api';
import { formatDate, formatMoney, usePaged } from '@/shared/lib';
import { cx, showToast, TableFooter } from '@/shared/ui';
import { maskPhone, printTable, printTransshipTickets } from '@/features/ticket-sale';
import { PRINT } from '@/shared/ui/icons';
import s from './BookingPage.module.css';

type Leg = 'pickup' | 'dropoff';
const NO_DRIVER = 'Chưa phân';
const STATUSES = ['Chờ đón', 'Chờ trả', 'Đã in vé', 'Đang trung chuyển', 'Đã đón', 'Đã trả'];
const PRINTED = 'Đã in vé';

/** Tài xế đã gán cho chặng của vé (ticket.shuttle_drivers, backend suy từ shuttle_assignment). */
const driverOf = (t: Ticket, leg: Leg) => t.shuttleDrivers.find((d) => d.leg === leg);

/**
 * Trạng thái chặng — MỘT trạng thái duy nhất, đi lần lượt: Chờ đón / Chờ trả → Đã in vé (khi bấm In vé trung chuyển) → Đang trung chuyển (khi được gán
 * tài xế ở trang Trung chuyển; chỉ chặng đón) → Đã đón (tài xế đã đón xong). Chặng trả: gán tài xế = Đã trả ngay (ERD_Trungchuyen TC-21 d, không có Đang
 * trung chuyển). Đã có tài xế thì trạng thái tài xế thắng "Đã in vé".
 */
function legStatus(t: Ticket, leg: Leg): string {
  const d = driverOf(t, leg);
  if (leg === 'dropoff') return d ? 'Đã trả' : shuttleTicketPrinted(t, leg) ? PRINTED : 'Chờ trả';
  if (d) return d.done ? 'Đã đón' : 'Đang trung chuyển';
  return shuttleTicketPrinted(t, leg) ? PRINTED : 'Chờ đón';
}

/**
 * Khách trung chuyển của phơi: ĐÓN = vé guest_type "Trung chuyển" có pickup_address; TRẢ = vé có dropoff_address (mọi loại khách).
 * Số liệu theo ERD_DatVe giai đoạn 1 (đọc từ ticket). Tài xế / trạng thái chặng thuộc shuttle_assignment — giai đoạn 2 (B15, B28):
 * chưa có dữ liệu nên hiện "Chưa phân" và trạng thái mặc định của chặng (waiting = Chờ đón / Chờ trả).
 */
export function transshipRows(map: SeatMap) {
  const all = paxRows(map);
  // Vé nhóm cùng thông tin (khách, điểm đón / trả...) gộp một dòng "Linh — A1, A2, A3" (mergePaxRows); khác thông tin thì dòng riêng.
  return {
    pickup: mergePaxRows(all.filter((r) => r.ticket.guestType === 'Trung chuyển' && r.ticket.pickupAddress.trim())),
    dropoff: mergePaxRows(all.filter((r) => r.ticket.dropoffAddress.trim())),
  };
}
const seatsOf = (rows: PaxRow[]) => rows.reduce((a, r) => a + r.seatCodes.length, 0);
const uniq = (list: string[]) => [...new Set(list.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi'));
const keyOf = (leg: Leg, r: PaxRow) => `${leg}:${r.ticket.id}`;

function Block({
  leg,
  rows,
  picked,
  onToggle,
  onToggleAll,
  resetKey,
}: {
  leg: Leg;
  rows: PaxRow[];
  picked: Set<string>;
  onToggle: (k: string) => void;
  onToggleAll: (keys: string[], on: boolean) => void;
  resetKey: string;
}) {
  const paged = usePaged(rows, resetKey);
  const pageKeys = paged.pageItems.map((r) => keyOf(leg, r));
  const allOn = pageKeys.length > 0 && pageKeys.every((k) => picked.has(k));
  const pickup = leg === 'pickup';
  const head = pickup
    ? ['STT', 'Tài xế', 'Địa chỉ đón', 'SL', 'Vị trí', 'Họ và tên', 'SĐT', 'Tổng tiền', 'Trạng thái', 'Ghi chú']
    : ['STT', 'Địa chỉ đón/trả', 'SL', 'Vị trí', 'Họ và tên', 'SĐT', 'Tổng tiền', 'Trạng thái', 'Ghi chú'];
  return (
    <div className={s.tsBlock}>
      <div className={s.tsHead}>
        <span className={cx(s.tsPin, pickup ? s.tsPinRed : s.tsPinBlue)} aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M12 22s-8-4.5-8-11.8A8 8 0 0 1 12 2a8 8 0 0 1 8 8.2c0 7.3-8 11.8-8 11.8z" />
            {pickup ? <circle cx="12" cy="10" r="3" /> : <path d="M12 13V7M9 10l3 3 3-3" />}
          </svg>
        </span>
        <h3>{pickup ? 'DANH SÁCH TRUNG CHUYỂN ĐÓN' : 'DANH SÁCH TRUNG CHUYỂN TRẢ'}</h3>
        <span className={cx(s.tsBadge, !pickup && s.tsBadgeBlue)}>{seatsOf(rows)} khách</span>
      </div>
      <div className={s.tableWrap}>
        <table className={s.table}>
          <thead>
            <tr>
              {head.map((h) => (
                <th key={h}>{h}</th>
              ))}
              <th className={s.checkCol}>
                <input
                  type="checkbox"
                  aria-label="Chọn tất cả trong trang"
                  checked={allOn}
                  disabled={!pageKeys.length}
                  onChange={(e) => onToggleAll(pageKeys, e.target.checked)}
                />
              </th>
            </tr>
          </thead>
          <tbody>
            {paged.pageItems.length ? (
              paged.pageItems.map((r, i) => {
                const k = keyOf(leg, r);
                const t = r.ticket;
                return (
                  <tr key={k} className={cx(picked.has(k) && s.rowPicked)}>
                    <td className={s.center}>{paged.start + i + 1}</td>
                    {pickup && <td className={cx(s.center, !driverOf(t, leg) && s.muted)}>{driverOf(t, leg)?.name || NO_DRIVER}</td>}
                    <td className={s.strong}>{pickup ? t.pickupAddress : t.dropoffAddress}</td>
                    <td className={s.center}>{r.seatCodes.length}</td>
                    <td className={cx(s.center, s.seatCodes)}>{r.seatCodes.join(', ')}</td>
                    <td className={s.strong}>{t.customerName || '—'}</td>
                    <td>{phonesOf(t).join(', ') || '—'}</td>
                    <td className={s.right}>{formatMoney(t.totalAmount)}</td>
                    <td className={s.center}>
                      <span className={cx(s.tsStatus, legStatus(t, leg) === PRINTED && s.tsPrinted)}>{legStatus(t, leg)}</span>
                    </td>
                    <td>{noteWithReason(t) || '—'}</td>
                    <td className={s.checkCol}>
                      <input type="checkbox" aria-label={`Chọn ${t.customerName || t.ticketNo}`} checked={picked.has(k)} onChange={() => onToggle(k)} />
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={head.length + 1} className={s.emptyCell}>
                  {pickup ? 'Phơi chưa có khách trung chuyển đón.' : 'Phơi chưa có khách trung chuyển trả.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <TableFooter page={paged.page} pageSize={paged.pageSize} total={paged.total} onPage={paged.setPage} onPageSize={paged.setPageSize} />
    </div>
  );
}

/**
 * Tab "Trung chuyển" (zone3Transship của ticketstaff.html): thanh lọc Trạng thái / Địa chỉ đón / Địa chỉ trả + In danh sách,
 * bảng TRUNG CHUYỂN ĐÓN và TRUNG CHUYỂN TRẢ, tick chọn khách → thanh nổi "In vé trung chuyển" (quyền print_transship_ticket).
 * Gán tài xế, cập nhật trạng thái chặng, ghi chú trung chuyển: giai đoạn 2 (shuttle_assignment), chưa có ở đây.
 */
export function TransshipTables({ map, canPrintTickets, onPrinted }: { map: SeatMap; canPrintTickets: boolean; onPrinted: () => void }) {
  const [status, setStatus] = useState('');
  const [pickF, setPickF] = useState('');
  const [dropF, setDropF] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const { pickup, dropoff } = useMemo(() => transshipRows(map), [map]);

  // Lọc Trạng thái theo chặng: "Chờ đón" chỉ giữ bảng đón, "Chờ trả" chỉ giữ bảng trả.
  const pick = pickup.filter(
    (r) =>
      (!status || legStatus(r.ticket, 'pickup') === status) && (!pickF || r.ticket.pickupAddress === pickF) && (!dropF || r.ticket.dropoffAddress === dropF),
  );
  const drop = dropoff.filter(
    (r) =>
      (!status || legStatus(r.ticket, 'dropoff') === status) && (!pickF || r.ticket.pickupAddress === pickF) && (!dropF || r.ticket.dropoffAddress === dropF),
  );
  const resetKey = JSON.stringify([map.trip.id, status, pickF, dropF]);

  const toggle = (k: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  const toggleAll = (keys: string[], on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev);
      keys.forEach((k) => (on ? next.add(k) : next.delete(k)));
      return next;
    });

  const selected = [
    ...pickup.filter((r) => picked.has(keyOf('pickup', r))).map((r) => ({ leg: 'pickup' as const, ticket: r.ticket, ticketIds: ticketsOfRow(r).map((x) => x.id) })),
    ...dropoff.filter((r) => picked.has(keyOf('dropoff', r))).map((r) => ({ leg: 'dropoff' as const, ticket: r.ticket, ticketIds: ticketsOfRow(r).map((x) => x.id) })),
  ];
  /**
   * In vé trung chuyển các khách đã chọn rồi ghi giờ "In lúc" (chỉ chặng đón) để trang Trung chuyển có cột In lúc đúng — như nút In vé trung chuyển
   * của trang đó. In được rồi mới ghi: trình duyệt chặn cửa sổ in → báo và không ghi giờ. Giữ lựa chọn để in lại / chọn tiếp.
   */
  const printSelected = async () => {
    const opened = printTransshipTickets(
      selected.map(({ leg, ticket: t }) => ({
        leg,
        ticketNo: t.ticketNo,
        customerName: t.customerName,
        phone: t.phone,
        phoneExtra: t.phoneExtra,
        route: map.trip.routeLabel || map.trip.name,
        time: map.trip.departTime,
        guestCount: t.seatCodes.length * (t.isDoubleSeat ? 2 : 1),
        address: leg === 'dropoff' ? t.dropoffAddress : t.pickupAddress,
      })),
    );
    if (!opened) return showToast('Trình duyệt chặn cửa sổ in vé trung chuyển — hãy cho phép cửa sổ bật lên cho trang này.', 'warning');
    // Dòng gộp có nhiều vé: ghi giờ In lúc cho MỌI vé của dòng.
    const targets = printTargets(selected.flatMap(({ leg, ticketIds }) => ticketIds.map((ticketId) => ({ leg, ticketId }))));
    if (!targets.length) return;
    try {
      await transshipApi.markTicketsPrinted(targets);
      onPrinted(); // tải lại sơ đồ để cột Trạng thái hiện "Đã in vé" và tag TC đổi màu
    } catch (e) {
      showToast(`Đã in nhưng không ghi được trạng thái Đã in vé: ${describeError(e)}`, 'error');
    }
  };
  const sub = `${map.trip.departTime} - ${map.trip.routeLabel || map.trip.name} • ${formatDate(map.trip.departDate)}${map.trip.plate ? ` • ${map.trip.plate}` : ''}`;
  const printList = () =>
    printTable(
      'Danh sách trung chuyển',
      sub,
      ['STT', 'Chặng', 'Địa chỉ', 'SL', 'Vị trí', 'Họ và tên', 'SĐT', 'Tổng tiền', 'Trạng thái', 'Ghi chú'],
      [...pick.map((r) => ['pickup', r] as const), ...drop.map((r) => ['dropoff', r] as const)].map(([leg, r], i) => [
        i + 1,
        leg === 'pickup' ? 'Đón' : 'Trả',
        leg === 'pickup' ? r.ticket.pickupAddress : r.ticket.dropoffAddress,
        r.seatCodes.length,
        r.seatCodes.join(', '),
        r.ticket.customerName,
        // Mọi SĐT (chính + phụ). Chặng đón (Rước liền / Trung chuyển đón) in đủ số; chặng trả che 4 số giữa (032****145).
        phonesOf(r.ticket)
          .map((p) => (leg === 'pickup' ? p : maskPhone(p)))
          .join(', '),
        formatMoney(r.ticket.totalAmount),
        legStatus(r.ticket, leg),
        noteWithReason(r.ticket),
      ]),
    );

  return (
    <>
      <section className={s.tableView}>
        <div className={s.tableToolbar}>
          <TsSelect label="Trạng thái" value={status} onChange={setStatus} options={STATUSES} all="Tất cả trạng thái" />
          <TsSelect label="Địa chỉ đón" value={pickF} onChange={setPickF} options={uniq(pickup.map((r) => r.ticket.pickupAddress))} all="Tất cả địa chỉ đón" />
          <TsSelect
            label="Địa chỉ trả"
            value={dropF}
            onChange={setDropF}
            options={uniq(dropoff.map((r) => r.ticket.dropoffAddress))}
            all="Tất cả địa chỉ trả"
          />
          <button
            type="button"
            className={s.clearBtn}
            onClick={() => {
              setStatus('');
              setPickF('');
              setDropF('');
            }}
          >
            Bỏ lọc
          </button>
          <div className={s.toolbarEnd}>
            <span className={s.toolbarHint}>
              {seatsOf(pickup)} đón | {seatsOf(dropoff)} trả
            </span>
            <button type="button" className={cx(s.pbtn, s.pbtnOutline)} onClick={printList}>
              {PRINT}
              In danh sách
            </button>
          </div>
        </div>
        <Block leg="pickup" rows={pick} picked={picked} onToggle={toggle} onToggleAll={toggleAll} resetKey={resetKey} />
        <Block leg="dropoff" rows={drop} picked={picked} onToggle={toggle} onToggleAll={toggleAll} resetKey={resetKey} />
      </section>
      {selected.length > 0 && (
        <div className={s.sticky} role="region" aria-label="In vé trung chuyển">
          <span className={s.stickyHint}>Đã chọn {selected.length} khách trung chuyển</span>
          <button type="button" className={cx(s.pbtn, s.pbtnOutline)} onClick={() => setPicked(new Set())}>
            Hủy
          </button>
          <button
            type="button"
            className={cx(s.pbtn, s.pbtnSell)}
            disabled={!canPrintTickets}
            title={canPrintTickets ? undefined : 'Cần quyền In vé trung chuyển (print_transship_ticket)'}
            onClick={() => void printSelected()}
          >
            {PRINT}
            In vé trung chuyển
          </button>
        </div>
      )}
    </>
  );
}

function TsSelect({ label, value, onChange, options, all }: { label: string; value: string; onChange: (v: string) => void; options: string[]; all: string }) {
  const id = `ts-${label}`;
  return (
    <div className={s.tf}>
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{all}</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </div>
  );
}
