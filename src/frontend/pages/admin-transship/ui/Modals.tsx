import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import {
  LEG_STATUS_LABEL,
  legOf,
  padTime,
  pickupInputOf,
  printedAtOf,
  suggestVehicle,
  todayStr,
  transshipApi,
  validateLabelTime,
  validateLegUpdate,
  validatePickup,
  vehicleTag,
} from '@/entities/transship';
import type { DriverVehiclePref, Errors, Leg, LegTarget, LegUpdateInput, PickupField, PickupInput, TransshipOptions, TransshipRow } from '@/entities/transship';
import { dataOr, isApiError, useAction, useQuery, UserFacingError } from '@/shared/api';
import { resolveStopId, stationOfStop, stopNamesFor, ticketQueries } from '@/entities/ticket';
import { SAME_STATION_MESSAGE } from '@/shared/lib';
import { AdminModal, ak, cx, fieldA11y, FieldError, focusFirstError, SearchSelect, showToast, SuggestInput, panelStyles as p } from '@/shared/ui';
import { CLOSE, SAVE } from '@/shared/ui/icons';
import s from './TransshipPage.module.css';

/** Đích của thao tác theo chặng: vé nếu đã có vé, không thì khách chờ (ERD: đúng 1 trong ticket_id / pickup_request_id). */
export const targetOf = (r: TransshipRow, leg: Leg): LegTarget => ({
  ticketId: r.ticketId,
  pickupRequestId: r.ticketId == null ? r.pickupRequestId : null,
  leg,
});

/* ---------- Rước liền: nhập khách mới (transship_pickup) — giao diện y như modal "Thông tin khách rước" của trang ticketstaff ----------
 * Dùng lại cho nút "Chi tiết" của dòng khách Rước liền (truyền `row`): xem thông tin khách / vé và sửa khi người dùng có transship_pickup
 * (`canEdit`). SĐT chính khóa, SĐT phụ đã có chỉ xem — chỉ thêm số mới (TC-21). Khách đã chỉ định xe vẫn sửa được (cập nhật cả vé) khi vé
 * trung chuyển CHƯA in và vé chưa hủy, nhưng khóa Số khách / Trạm đi / Trạm đến; đã in thì chỉ xem, sửa ở màn Đặt vé (`onOpenTicket`). */

const EMPTY_PICKUP: PickupInput = {
  customerName: '',
  phone: '',
  phoneExtra: '',
  ticketCount: 1,
  pickupDate: '', // điền lúc mở form: khách Rước liền mới luôn rước trong ngày; ô ngày không có trên form (ERD TC-9 vẫn cho backend nhận pickup_date)
  fromStationId: null,
  pickupAddress: '',
  pickupStopId: null,
  toStationId: null,
  dropoffAddress: '',
  dropoffStopId: null,
  note: '',
};

/** Các ô người dùng sửa được — so để biết form có đổi gì không (mã điểm dừng tự suy từ chữ nên không so). */
const EDITABLE_KEYS = ['customerName', 'phoneExtra', 'ticketCount', 'fromStationId', 'pickupAddress', 'toStationId', 'dropoffAddress', 'note'] as const;
const norm = (v: string | number | null) => (typeof v === 'string' ? v.trim() : v);
const dmy = (iso: string) => iso.split('-').reverse().join('/');
const TICKET_STATUS_LABEL = { hold: 'Đã đặt', sold: 'Đã bán', cancelled: 'Đã hủy' } as const;

export function PickupModal({
  options,
  row,
  canEdit = true,
  onOpenTicket,
  onClose,
  onSaved,
}: {
  options: TransshipOptions;
  /** Có = mở từ nút "Chi tiết" của dòng khách Rước liền này; không có = nhập khách mới. */
  row?: TransshipRow;
  /** Người dùng có transship_pickup (chỉ dùng khi có `row`). */
  canEdit?: boolean;
  /** Mở vé của khách ở màn Đặt vé (khách đã chỉ định xe). */
  onOpenTicket?: () => void;
  onClose: () => void;
  onSaved: () => void;
}) {
  const action = useAction();
  const detail = row != null;
  const assigned = row?.ticketId != null;
  // Đã chỉ định xe: vẫn sửa được (cả vé) khi vé trung chuyển CHƯA in và vé chưa hủy; khi đó khóa Số khách / Trạm đi / Trạm đến (FRONTEND_TODO 0).
  const printed = row != null && printedAtOf(row, 'pickup') != null;
  const ticketLocked = assigned && (printed || row?.ticketStatus === 'cancelled');
  const editable = !row || (canEdit && row.pickupRequestId != null && !ticketLocked);
  const fixedTrip = assigned; // ô Số khách, Trạm đi, Trạm đến khóa khi đã có vé
  const [initial] = useState<PickupInput>(() => (row ? pickupInputOf(row) : { ...EMPTY_PICKUP, pickupDate: todayStr() }));
  const [f, setF] = useState<PickupInput>(initial);
  // SĐT phụ đã lưu: chỉ xem, không sửa / xóa (TC-21). Các ô SĐT phụ mới (nút + / −) gộp với số cũ thành chuỗi phoneExtra khi kiểm tra / lưu.
  const lockedExtras = row?.phoneExtra ?? [];
  const [extras, setExtras] = useState<string[]>([]);
  const [errors, setErrors] = useState<Errors<PickupField>>({});
  const set = <K extends keyof PickupInput>(k: K, v: PickupInput[K]) => {
    setF((x) => ({ ...x, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };
  const idOf = (v: string) => (v ? Number(v) : null);
  // Điểm dừng gợi ý cho ô Trung chuyển đi / đến — cùng nguồn với form Đặt vé (ERD_DatVe C29); chọn điểm dừng thì tự điền trạm gắn với điểm dừng đó.
  const stopsQ = useQuery(ticketQueries.stopOptions());
  const stops = dataOr(stopsQ, []);
  const pickStation = (stopName: string, key: 'fromStationId' | 'toStationId', current: number | null) => {
    if (fixedTrip) return; // đã có vé: không đổi trạm theo điểm dừng
    const stationId = stationOfStop(stops, stopName, current);
    if (stationId == null || stationId === current || !options.stations.some((x) => x.id === stationId)) return;
    const other = key === 'fromStationId' ? f.toStationId : f.fromStationId;
    if (stationId === other) return showToast(`Điểm dừng này thuộc trạm ${nameOf(stationId)} — trùng với ${key === 'fromStationId' ? 'trạm đến' : 'trạm đi'}, không tự điền.`, 'warning');
    set(key, stationId);
  };
  const nameOf = (id: number | null) => options.stations.find((x) => x.id === id)?.name ?? '';
  const input = (): PickupInput => ({
    ...f,
    // Mã điểm dừng như form Đặt vé (C29): chữ khớp đúng một điểm dừng của trạm đi / trạm đến thì lưu id, gõ tay thì null.
    pickupStopId: resolveStopId(stops, f.fromStationId, f.pickupAddress),
    dropoffStopId: resolveStopId(stops, f.toStationId, f.dropoffAddress),
    phoneExtra: [...lockedExtras, ...extras]
      .map((x) => x.trim())
      .filter(Boolean)
      .join(', '),
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !action.pending && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [action.pending, onClose]);

  const submit = async () => {
    if (!editable) return;
    const data = input();
    if (detail && EDITABLE_KEYS.every((k) => norm(data[k]) === norm(initial[k]))) {
      showToast('Không có thay đổi nào để lưu.');
      return onClose();
    }
    const found = validatePickup(data);
    setErrors(found);
    if (Object.keys(found).length)
      return focusFirstError(found, [
        ['phone', 'tpPhone'],
        ['customerName', 'tpName'],
        ['fromStationId', 'tpFrom'],
        ['pickupAddress', 'tpFromT'],
        ['toStationId', 'tpTo'],
        ['ticketCount', 'tpCount'],
      ]);
    const id = row?.pickupRequestId;
    const save = async () => {
      try {
        await (id != null ? transshipApi.updatePickup(id, data) : transshipApi.createPickup(data));
      } catch (e) {
        // Vé trung chuyển vừa được in / vé vừa bị hủy hoặc đổi ở máy khác → câu dễ hiểu thay cho câu chung.
        if (isApiError(e) && e.code === 'PICKUP_PRINTED')
          throw new UserFacingError('Vé trung chuyển của khách đã được in nên không sửa được nữa. Hãy sửa thông tin vé ở màn Đặt vé.');
        if (isApiError(e) && e.code === 'PICKUP_CHANGED')
          throw new UserFacingError(e.serverMessage ?? 'Vé của khách vừa bị hủy hoặc đổi. Hãy tải lại danh sách.');
        throw e;
      }
    };
    if (await action.run(save)) {
      showToast(`${detail ? 'Đã cập nhật' : 'Đã thêm'} khách rước liền: ${f.customerName.trim()}`);
      onSaved();
    }
  };

  const err = (k: PickupField) => (errors[k] ? <span className={p.err}>{errors[k]}</span> : null);
  const phones = [f.phone, ...lockedExtras, ...extras].filter((x) => x.trim()).join(', ');
  const title = detail ? 'Chi tiết khách rước liền' : 'Thông tin khách rước';
  const sub = !row
    ? 'Nhập thông tin khách rước để lưu vào hệ thống'
    : assigned
      ? ticketLocked
        ? `Đã chỉ định xe (vé ${row.ticketNo || '—'}) — ${printed ? 'vé trung chuyển đã in' : 'vé đã hủy'}, chỉ xem; sửa thông tin vé ở màn Đặt vé`
        : !canEdit
          ? 'Chỉ xem — cần quyền nhập khách Rước liền (transship_pickup) để sửa'
          : `Đã chỉ định xe (vé ${row.ticketNo || '—'}), chưa in vé trung chuyển — sửa được tên, SĐT phụ, địa chỉ đón / trả, ghi chú (cập nhật cả vé)`
      : editable
        ? 'Xem và sửa thông tin khách rước liền đang chờ'
        : 'Chỉ xem — cần quyền nhập khách Rước liền (transship_pickup) để sửa';
  // Dòng thêm ở đầu thẻ vé bên phải: khách chờ → trạng thái + ngày rước; đã chỉ định → mã vé, phơi, ghế.
  const ticketInfo: (readonly [string, string])[] = !row
    ? []
    : assigned
      ? [
          ['Mã vé', row.ticketNo],
          ['Phơi', [row.departTime, row.departDate && dmy(row.departDate), row.tripName].filter(Boolean).join(' · ')],
          ['Ghế', row.seatCodes.join(', ')],
          ['Trạng thái vé', row.ticketStatus ? TICKET_STATUS_LABEL[row.ticketStatus] : ''],
        ]
      : [
          ['Trạng thái', 'Chờ chỉ định xe'],
          ['Ngày rước', row.pickupDay ? dmy(row.pickupDay) : ''],
        ];

  return (
    <div className={p.overlay} onMouseDown={(e) => e.target === e.currentTarget && !action.pending && onClose()}>
      <div className={p.panel} role="dialog" aria-modal="true" aria-label={title}>
        <div className={p.head}>
          <div>
            <h2>{title}</h2>
            <div className={p.sub}>{sub}</div>
          </div>
          <button type="button" className={p.close} aria-label="Đóng" onClick={onClose} disabled={action.pending}>
            {CLOSE}
          </button>
        </div>

        <div className={p.body}>
          <fieldset className={p.form} disabled={action.pending || !editable} style={{ border: 'none', margin: 0, padding: 0, minWidth: 0 }}>
            <div className={p.row} style={{ '--cols': 2 } as CSSProperties}>
              <div className={p.field}>
                <label htmlFor="tpPhone">
                  Số điện thoại <span className={p.req}>*</span>
                </label>
                <div className={p.phoneRow}>
                  <input
                    id="tpPhone"
                    type="tel"
                    autoFocus={!detail}
                    readOnly={detail}
                    title={detail ? 'SĐT chính không sửa được sau khi nhập — chỉ thêm SĐT phụ' : undefined}
                    className={cx(errors.phone && p.invalid)}
                    value={f.phone}
                    placeholder="09xxxxxxxx"
                    onChange={(e) => set('phone', e.target.value)}
                  />
                  <button
                    type="button"
                    className={p.squareBtn}
                    title="Thêm số điện thoại khác"
                    aria-label="Thêm số điện thoại khác"
                    onClick={() => setExtras([...extras, ''])}
                  >
                    +
                  </button>
                </div>
                {lockedExtras.length > 0 && (
                  <div className={p.extraList}>
                    {lockedExtras.map((ph, i) => (
                      <input
                        key={ph}
                        type="tel"
                        aria-label={`Số điện thoại phụ đã lưu ${i + 1}`}
                        value={ph}
                        readOnly
                        title="SĐT phụ đã lưu không sửa / xóa được"
                      />
                    ))}
                  </div>
                )}
                {extras.length > 0 && (
                  <div className={p.extraList}>
                    {extras.map((ph, i) => (
                      <div key={i} className={p.phoneRow}>
                        <input
                          type="tel"
                          aria-label={`Số điện thoại phụ ${i + 1}`}
                          value={ph}
                          placeholder="Số khác"
                          onChange={(e) => setExtras(extras.map((x, j) => (j === i ? e.target.value : x)))}
                        />
                        <button
                          type="button"
                          className={p.squareBtn}
                          aria-label="Bỏ số này"
                          title="Bỏ số này"
                          onClick={() => setExtras(extras.filter((_, j) => j !== i))}
                        >
                          −
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                {err('phone')}
              </div>
              <div className={p.field}>
                <label htmlFor="tpName">
                  Họ và tên <span className={p.req}>*</span>
                </label>
                <input
                  id="tpName"
                  autoFocus={detail && editable}
                  className={cx(errors.customerName && p.invalid)}
                  value={f.customerName}
                  placeholder="Nguyễn Văn A"
                  onChange={(e) => set('customerName', e.target.value)}
                />
                {err('customerName')}
              </div>
            </div>

            <div className={p.row} style={{ '--cols': 2 } as CSSProperties}>
              <div className={p.field}>
                <label htmlFor="tpFrom">
                  Trạm đi <span className={p.req}>*</span>
                </label>
                <SearchSelect
                  id="tpFrom"
                  disabled={fixedTrip}
                  invalid={!!errors.fromStationId}
                  value={f.fromStationId == null ? '' : String(f.fromStationId)}
                  onChange={(v) => set('fromStationId', idOf(v))}
                  options={[{ value: '', label: 'Chọn trạm đi' }, ...options.stations.filter((x) => x.id !== f.toStationId).map((x) => ({ value: String(x.id), label: x.name }))]}
                />
                {err('fromStationId')}
              </div>
              <div className={p.field}>
                <label htmlFor="tpFromT">
                  Trung chuyển đi <span className={p.req}>*</span>
                </label>
                <SuggestInput
                  id="tpFromT"
                  className={cx(errors.pickupAddress && p.invalid)}
                  value={f.pickupAddress}
                  placeholder="Nhập trung chuyển đi"
                  options={stopNamesFor(stops, f.fromStationId)}
                  emptyMessage="Không tìm thấy địa điểm"
                  onChange={(v) => set('pickupAddress', v)}
                  onPick={(v) => pickStation(v, 'fromStationId', f.fromStationId)}
                />
                {err('pickupAddress')}
              </div>
            </div>

            <div className={p.row} style={{ '--cols': 2 } as CSSProperties}>
              <div className={p.field}>
                <label htmlFor="tpTo">
                  Trạm đến <span className={p.req}>*</span>
                </label>
                <SearchSelect
                  id="tpTo"
                  disabled={fixedTrip}
                  invalid={!!errors.toStationId}
                  value={f.toStationId == null ? '' : String(f.toStationId)}
                  onChange={(v) => set('toStationId', idOf(v))}
                  options={[{ value: '', label: 'Chọn trạm đến' }, ...options.stations.filter((x) => x.id !== f.fromStationId).map((x) => ({ value: String(x.id), label: x.name }))]}
                />
                {err('toStationId') ?? (f.toStationId != null && f.toStationId === f.fromStationId ? <span className={p.err}>{SAME_STATION_MESSAGE}</span> : null)}
              </div>
              <div className={p.field}>
                <label htmlFor="tpToT">Trung chuyển đến</label>
                <SuggestInput
                  id="tpToT"
                  value={f.dropoffAddress}
                  placeholder="Nhập trung chuyển đến"
                  options={stopNamesFor(stops, f.toStationId)}
                  emptyMessage="Không tìm thấy địa điểm"
                  onChange={(v) => set('dropoffAddress', v)}
                  onPick={(v) => pickStation(v, 'toStationId', f.toStationId)}
                />
              </div>
            </div>

            <div className={p.row} style={{ '--cols': 2 } as CSSProperties}>
              <div className={p.field}>
                <label htmlFor="tpCount">
                  Số lượng vé <span className={p.req}>*</span>
                </label>
                <input
                  id="tpCount"
                  type="number"
                  min={1}
                  max={10}
                  disabled={fixedTrip}
                  title={fixedTrip ? 'Đã chỉ định xe: số khách theo số ghế của vé, không đổi ở đây' : undefined}
                  className={cx(errors.ticketCount && p.invalid)}
                  value={f.ticketCount}
                  onChange={(e) => set('ticketCount', Number(e.target.value))}
                />
                {err('ticketCount')}
              </div>
              <div className={p.field}>
                <label htmlFor="tpNote">Ghi chú</label>
                <input id="tpNote" value={f.note} placeholder="Ghi chú thêm..." onChange={(e) => set('note', e.target.value)} />
              </div>
            </div>
          </fieldset>

          <div className={p.ticketWrap}>
            <div className={p.ticket}>
              <div className={p.tHead}>
                <div>
                  <div className={p.tRoute}>Khách rước</div>
                  <div className={p.tTime}>{assigned ? 'Thông tin vé' : 'Thông tin điểm đón'}</div>
                </div>
              </div>
              <div className={p.dash} />
              {(
                [
                  ...ticketInfo,
                  ['Khách', f.customerName],
                  ['SĐT', phones],
                  ['Số lượng vé', `${f.ticketCount || 1} vé`],
                  ['Trạm đi', nameOf(f.fromStationId)],
                  ['Trung chuyển đi', f.pickupAddress],
                  ['Trạm đến', nameOf(f.toStationId)],
                  ['Trung chuyển đến', f.dropoffAddress],
                  ['Ghi chú', f.note],
                ] as const
              ).map(([k, v]) => (
                <div key={k} className={p.kv}>
                  <span>{k}</span>
                  <span>{v.trim() || '—'}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className={p.foot}>
          {action.error && <div className={cx(p.alert, p.note)}>{action.error}</div>}
          {assigned && onOpenTicket && (
            <button type="button" className={p.btn} onClick={onOpenTicket}>
              Mở vé ở Đặt vé
            </button>
          )}
          <button type="button" className={p.btn} onClick={onClose} disabled={action.pending}>
            Đóng
          </button>
          {editable && (
            <button
              type="button"
              className={cx(p.btn, p.btnPrimary)}
              onClick={() => void submit()}
              disabled={action.pending}
              aria-busy={action.pending || undefined}
            >
              {SAVE}
              {action.pending ? 'Đang lưu...' : detail ? 'Lưu thay đổi' : 'Lưu thông tin'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/* ---------- Ghi chú (tài xế / Phòng vé) ---------- */

export function NoteModal({
  title,
  label,
  placeholder,
  initial,
  save,
  onClose,
  onSaved,
}: {
  title: string;
  label: string;
  placeholder: string;
  initial: string;
  save: (note: string) => Promise<unknown>;
  onClose: () => void;
  onSaved: () => void;
}) {
  const action = useAction();
  const [note, setNote] = useState(initial);
  const submit = async () => {
    if (await action.run(() => save(note))) {
      showToast('Đã lưu ghi chú.');
      onSaved();
    }
  };
  return (
    <AdminModal title={title} onClose={onClose} onSubmit={submit} cancelLabel="Đóng" pending={action.pending} error={action.error}>
      <div className={ak.fld}>
        <label htmlFor="ntText">{label}</label>
        <textarea id="ntText" rows={4} value={note} onChange={(e) => setNote(e.target.value)} placeholder={placeholder} autoFocus />
      </div>
    </AdminModal>
  );
}

/* ---------- Giờ rước (print_transship_list, TC-5; trước gọi là "In rước"): ghi giờ HH:MM hiện ở đầu trang ---------- */

export function PrintRuocModal({ onClose, onConfirm }: { onClose: () => void; onConfirm: (labelTime: string) => Promise<void> }) {
  const action = useAction();
  const [time, setTime] = useState(() => {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  });
  const [error, setError] = useState<string>();
  const submit = async () => {
    const found = validateLabelTime(time);
    setError(found);
    if (found) return document.getElementById('prTime')?.focus();
    await action.run(() => onConfirm(padTime(time)));
  };
  return (
    <AdminModal title="Giờ rước" onClose={onClose} onSubmit={submit} submitLabel="Lưu giờ" cancelLabel="Đóng" pending={action.pending} error={action.error}>
      <p className={s.subLine}>Ghi giờ rước. Giờ này hiện ở đầu trang màn Trung chuyển cho mọi người xem được; không cần chọn khách.</p>
      <div className={ak.fld}>
        <label htmlFor="prTime">Giờ</label>
        <input
          {...fieldA11y('prTime', error)}
          value={time}
          onChange={(e) => (setTime(e.target.value), setError(undefined))}
          placeholder="VD: 14:30"
          autoFocus
        />
        <FieldError id="prTime" error={error} />
      </div>
    </AdminModal>
  );
}

/* ---------- Gán / đổi / bỏ tài xế và xe (transship_assign) — trạng thái chặng TỰ cập nhật, không chọn tay (TC-21) ---------- */

const CLEAR = '__clear';

export function UpdateModal({
  rows,
  leg,
  options,
  onPrefsChange,
  onClose,
  onSaved,
}: {
  rows: TransshipRow[];
  leg: Leg;
  options: TransshipOptions;
  /** Sau khi Gán / Bỏ ghi nhớ: trang giữ danh sách mới để lần mở form sau vẫn thấy. */
  onPrefsChange: (next: DriverVehiclePref[]) => void;
  onClose: () => void;
  onSaved: () => void;
}) {
  const action = useAction();
  const first = legOf(rows[0], leg);
  const bulk = rows.length > 1;
  const anyDone = rows.some((r) => legOf(r, leg).status === 'done');
  const [driverId, setDriverId] = useState<number | null>(bulk ? null : first.driverId);
  const [clearDriver, setClearDriver] = useState(false);
  const [vehicleId, setVehicleId] = useState<number | null>(bulk ? null : first.vehicleId);
  const [typeName, setTypeName] = useState(() => options.vehicles.find((v) => v.id === (bulk ? null : first.vehicleId))?.vehicleTypeName ?? '');
  const [errors, setErrors] = useState<Errors<'driverId'>>({});

  const totalPax = rows.reduce((n, r) => n + r.guestCount, 0);
  const sub = bulk
    ? `Đang chọn ${rows.length} khách hàng (${totalPax} pax) — Trạng thái hiện tại: "${LEG_STATUS_LABEL[leg][first.status]}"`
    : `Khách hàng: ${rows[0].customerName || '—'} (${rows[0].phone || '—'})`;

  const typeNames = [...new Set(options.vehicles.map((v) => v.vehicleTypeName).filter(Boolean))];
  const rank = (v: (typeof options.vehicles)[number]) => ({ 'đã gán': 0, 'mặc định': 1, '': 2 })[vehicleTag(options, driverId, v)];
  const plates = options.vehicles.filter((v) => !typeName || v.vehicleTypeName === typeName).sort((a, b) => rank(a) - rank(b));
  const owner = vehicleId == null ? undefined : options.vehicles.find((v) => v.id === vehicleId)?.defaultDriverId;
  const pickDriver = (v: string) => {
    setErrors({});
    if (v === CLEAR) {
      setClearDriver(true);
      setDriverId(null);
      setVehicleId(null);
      return;
    }
    setClearDriver(false);
    const id = v ? Number(v) : null;
    setDriverId(id);
    const sug = id == null ? null : suggestVehicle(options, id);
    if (sug) {
      setTypeName(sug.vehicleTypeName);
      setVehicleId(sug.id);
    }
  };
  const prefOf = (id: number | null) => (id == null ? undefined : options.driverVehicles.find((x) => x.driverId === id));
  const driverName = (id: number | null) => options.drivers.find((d) => d.id === id)?.name ?? '';
  // Nút Gán: lần sau chọn tài xế này, form tự điền xe này (dùng chung mọi người, không hết hạn). Không đổi xe mặc định ở Quản lý xe.
  const saveDefault = async () => {
    if (driverId == null) return showToast('Hãy chọn tài xế trước khi gán loại xe / biển số.', 'warning');
    if (vehicleId == null) return showToast('Hãy chọn biển số xe để gán cho tài xế.', 'warning');
    try {
      await transshipApi.setDriverVehicle(driverId, vehicleId);
    } catch (e) {
      return showToast(e instanceof Error ? e.message : 'Không lưu được xe đã gán.', 'error');
    }
    onPrefsChange([...options.driverVehicles.filter((x) => x.driverId !== driverId), { driverId, vehicleId }]);
    showToast(`Đã gán xe cho tài xế ${driverName(driverId)}. Lần sau chọn tài xế này sẽ tự điền xe.`);
  };
  const forget = async () => {
    if (driverId == null) return;
    try {
      await transshipApi.clearDriverVehicle(driverId);
    } catch (e) {
      return showToast(e instanceof Error ? e.message : 'Không bỏ được ghi nhớ.', 'error');
    }
    onPrefsChange(options.driverVehicles.filter((x) => x.driverId !== driverId));
    showToast(`Đã bỏ ghi nhớ xe của tài xế ${driverName(driverId)}.`);
  };

  const submit = async () => {
    const input: LegUpdateInput = { driverId, vehicleId, clearDriver };
    const found = validateLegUpdate(input, anyDone);
    setErrors(found);
    if (Object.keys(found).length) return focusFirstError(found, [['driverId', 'upDriver']]);
    const driver = options.drivers.find((d) => d.id === driverId);
    if (
      await action.run(() =>
        transshipApi.updateLegs(
          rows.map((r) => targetOf(r, leg)),
          input,
        ),
      )
    ) {
      const what = clearDriver
        ? 'Đã bỏ tài xế'
        : `${bulk ? `Đã cập nhật ${rows.length} khách hàng` : 'Đã cập nhật'}${driver ? ` · tài xế ${driver.name}` : ''}`;
      showToast(`${what}.`);
      // Gán tài xế KHÔNG in vé nữa (11/2026): in bằng nút "In vé trung chuyển" riêng trên thanh chọn nhiều, trước hay sau khi gán đều được.
      onSaved();
    }
  };

  return (
    <AdminModal
      title={bulk ? 'Cập nhật trạng thái hàng loạt' : 'Cập nhật trạng thái khách hàng'}
      onClose={onClose}
      onSubmit={submit}
      cancelLabel="Hủy"
      pending={action.pending}
      error={action.error}
      leftActions={
        <button type="button" className={ak.btn} style={{ borderColor: 'var(--red)', color: 'var(--red)' }} onClick={() => void saveDefault()}>
          Gán
        </button>
      }
    >
      <p className={s.subLine}>{sub}</p>
      <div className={ak.fld}>
        <label htmlFor="upDriver">Tài xế trung chuyển</label>
        <SearchSelect
          id="upDriver"
          value={clearDriver ? CLEAR : driverId == null ? '' : String(driverId)}
          onChange={pickDriver}
          invalid={!!errors.driverId}
          options={[
            { value: '', label: bulk || first.driverId == null ? '-- Giữ nguyên / chưa gán --' : `-- Giữ nguyên (${first.driverName}) --` },
            {
              value: CLEAR,
              label: anyDone ? '-- Bỏ tài xế (không dùng được: có chặng đã hoàn tất) --' : '-- Bỏ tài xế (về Chờ điều phối) --',
              disabled: anyDone,
            },
            ...options.drivers.map((d) => ({
              value: String(d.id),
              label: `Tài xế ${d.name} — SĐT: ${d.phone || '—'}${d.license ? ` (${d.license.replace(/^Bằng\s*/i, '')})` : ''}`,
            })),
          ]}
        />
        <FieldError id="upDriver" error={errors.driverId} />
        {!clearDriver && prefOf(driverId) && (
          <span className={s.optionNote}>
            Đang nhớ xe {options.vehicles.find((v) => v.id === prefOf(driverId)?.vehicleId)?.plate ?? '—'} cho tài xế này.{' '}
            <button type="button" className={s.linkBtn} onClick={() => void forget()}>
              Bỏ ghi nhớ
            </button>
          </span>
        )}
      </div>
      {!clearDriver && (
        <div className={ak.fldRow}>
          <div className={ak.fld}>
            <label htmlFor="upType">Loại xe</label>
            <SearchSelect
              id="upType"
              value={typeName}
              onChange={(v) => {
                setTypeName(v);
                if (vehicleId != null && options.vehicles.find((x) => x.id === vehicleId)?.vehicleTypeName !== v) setVehicleId(null);
              }}
              options={[{ value: '', label: '— Chưa chọn —' }, ...typeNames.map((t) => ({ value: t, label: t }))]}
            />
          </div>
          <div className={ak.fld}>
            <label htmlFor="upPlate">Biển số xe</label>
            <SearchSelect
              id="upPlate"
              value={vehicleId == null ? '' : String(vehicleId)}
              onChange={(v) => {
                const id = v ? Number(v) : null;
                setVehicleId(id);
                setErrors({});
                const veh = options.vehicles.find((x) => x.id === id);
                if (veh) setTypeName(veh.vehicleTypeName);
              }}
              options={[
                { value: '', label: '— Chưa chọn —' },
                ...plates.map((v) => ({
                  value: String(v.id),
                  label: `${v.plate}${vehicleTag(options, driverId, v) ? ` (${vehicleTag(options, driverId, v)})` : ''}`,
                })),
              ]}
            />
          </div>
        </div>
      )}
      {!clearDriver && owner != null && owner !== driverId && (
        <span className={s.optionNote}>Xe này đang là xe mặc định của tài xế {driverName(owner) || 'khác'}.</span>
      )}
    </AdminModal>
  );
}
