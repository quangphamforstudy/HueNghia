import { useState } from 'react';
import { chargedDays, isParked, parkingApi, parkingQueries, PLATE_REQUIRED_TYPES, quote, validateReceive, VEHICLE_TYPES } from '@/entities/parking';
import type { ParkingTicket, ReceiveField, ReceiveInput, TicketStatus } from '@/entities/parking';
import { useAction, useQuery } from '@/shared/api';
import { formatDateTime, formatMoney, useDebounced, useNow, useServerPaged } from '@/shared/lib';
import {
  ak,
  BulkBar,
  cx,
  fieldA11y,
  FieldError,
  FilterField,
  RowMenu,
  SearchSelect,
  SectionBlock,
  showToast,
  StateRows,
  StatusBadge,
  TableFooter,
  Toolbar,
  ToolbarActions,
} from '@/shared/ui';
import { printLabel, printLabels, printReceipt, printReceipts } from '../lib/print';
import { ReturnModal } from './ReturnModal';
import styles from './ParkingPage.module.css';

type StatusFilter = '' | TicketStatus;
const STATUS_OPTIONS = [
  { value: '' as StatusFilter, label: 'Trạng thái — Tất cả' },
  { value: 'parked' as StatusFilter, label: 'Đang giữ' },
  { value: 'returned' as StatusFilter, label: 'Đã trả' },
];
const TYPE_OPTIONS = VEHICLE_TYPES.map((t) => ({ value: t as string, label: t }));
const EMPTY: ReceiveInput = { vehicleType: VEHICLE_TYPES[0], licensePlate: '', customerName: '', phone: '', note: '' };

/** Ngày giờ hai dòng: dd/MM/yyyy trên, HH:mm dưới (như cột Cập nhật của các trang khác). */
function Stamp({ at }: { at: number | null }) {
  if (at === null) return <>—</>;
  const [date, time] = formatDateTime(at).split(' ');
  return (
    <>
      {date}
      <div className={ak.cellSub}>{time}</div>
    </>
  );
}

/** Thẻ "Nhận xe": ghi nhận xe vào bãi. Biển số bắt buộc với xe máy / ô tô; mã phiếu và bảng giá chụp do backend cấp. */
function ReceiveCard({ ratesReady, onReceived }: { ratesReady: boolean; onReceived: (t: ParkingTicket) => void }) {
  const action = useAction();
  const [form, setForm] = useState<ReceiveInput>(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<ReceiveField, string>>>({});
  const set = <K extends keyof ReceiveInput>(key: K, value: ReceiveInput[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };
  const required = PLATE_REQUIRED_TYPES.includes(form.vehicleType);

  const submit = async () => {
    const found = validateReceive(form);
    setErrors(found);
    if (found.licensePlate) return document.getElementById('pkPlate')?.focus();
    let saved: ParkingTicket | undefined;
    if (await action.run(async () => void (saved = await parkingApi.receiveVehicle(form)))) {
      if (saved) onReceived(saved);
      setForm(EMPTY);
    }
  };

  return (
    <form
      className={styles.receive}
      noValidate
      aria-labelledby="pkReceiveTitle"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <h2 id="pkReceiveTitle">Nhận xe</h2>
      <div className={styles.receiveRow}>
        <div className={ak.field}>
          <label htmlFor="pkType">Loại xe</label>
          <SearchSelect id="pkType" value={form.vehicleType} options={TYPE_OPTIONS} onChange={(v) => set('vehicleType', v)} />
        </div>
        <div className={ak.field}>
          <label htmlFor="pkPlate">Biển số{required ? '' : ' (nếu có)'}</label>
          <input
            {...fieldA11y('pkPlate', errors.licensePlate)}
            value={form.licensePlate}
            maxLength={24}
            autoComplete="off"
            onChange={(e) => set('licensePlate', e.target.value.toUpperCase())}
          />
          <FieldError id="pkPlate" error={errors.licensePlate} />
        </div>
        <div className={ak.field}>
          <label htmlFor="pkName">Tên khách</label>
          <input id="pkName" value={form.customerName} maxLength={80} autoComplete="off" onChange={(e) => set('customerName', e.target.value)} />
        </div>
        <div className={ak.field}>
          <label htmlFor="pkPhone">Số điện thoại</label>
          <input id="pkPhone" type="tel" value={form.phone} maxLength={24} autoComplete="off" onChange={(e) => set('phone', e.target.value)} />
        </div>
        <div className={ak.field}>
          <label htmlFor="pkNote">Ghi chú / vị trí đỗ</label>
          <input id="pkNote" value={form.note} maxLength={160} autoComplete="off" onChange={(e) => set('note', e.target.value)} />
        </div>
        <button type="submit" className={cx(ak.btn, ak.btnPrimary, styles.receiveBtn)} disabled={!ratesReady || action.pending}>
          Ghi nhận xe
        </button>
      </div>
      {action.error && (
        <p className={styles.error} role="alert">
          {action.error}
        </p>
      )}
      {!ratesReady && <p className={styles.error}>Hãy thiết lập giá giữ xe trước khi ghi nhận xe đầu tiên.</p>}
    </form>
  );
}

function FeeCell({ ticket, now }: { ticket: ParkingTicket; now: number }) {
  if (!isParked(ticket)) {
    return (
      <>
        <div className={styles.money}>{formatMoney(ticket.total ?? 0)}</div>
        <div className={ak.cellSub}>{ticket.chargedDays ?? '—'} ngày</div>
      </>
    );
  }
  const days = chargedDays(ticket.receivedAt, now);
  const fee = quote(ticket.bands, days);
  return (
    <>
      <div className={cx(styles.money, styles.estimate)}>{fee ? formatMoney(fee.total) : '—'}</div>
      <div className={ak.cellSub}>{fee ? `${days} ngày (tạm)` : `${days} ngày (chưa có giá)`}</div>
    </>
  );
}

/** Sổ giữ xe: thẻ Nhận xe + danh sách phiếu (tìm, lọc trạng thái, in, trả xe). Danh sách phân trang ở backend. */
export function JournalPanel({ hasRates, ratesLoaded }: { hasRates: boolean; ratesLoaded: boolean }) {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<StatusFilter>('');
  const keyword = useDebounced(search);
  const filters = { q: keyword, status };
  const ps = useServerPaged(JSON.stringify(filters), 15);
  const res = useQuery(parkingQueries.tickets(filters, ps));
  const now = useNow();
  const [returning, setReturning] = useState<ParkingTicket | null>(null);
  // Phiếu đang tick chọn để in hàng loạt (theo mã phiếu; giữ cả phiếu để vẫn in được khi đã sang trang khác).
  const [picked, setPicked] = useState<Map<string, ParkingTicket>>(new Map());

  const items = res.status === 'success' ? res.data.items : [];
  const total = res.status === 'success' ? res.data.total : 0;
  const counts = res.status === 'success' ? `${res.data.parkedCount} đang giữ · ${res.data.returnedCount} đã trả` : undefined;
  const print = (fn: (t: ParkingTicket) => boolean, t: ParkingTicket) => {
    if (!fn(t)) showToast('Trình duyệt đã chặn cửa sổ in. Hãy cho phép cửa sổ bật lên rồi thử lại.', 'error');
  };
  const chosen = [...picked.values()];
  const chosenParked = chosen.filter(isParked);
  const toggle = (t: ParkingTicket, on: boolean) =>
    setPicked((prev) => {
      const next = new Map(prev);
      if (on) next.set(t.code, t);
      else next.delete(t.code);
      return next;
    });
  const toggleAll = (on: boolean) =>
    setPicked((prev) => {
      const next = new Map(prev);
      items.forEach((t) => (on ? next.set(t.code, t) : next.delete(t.code)));
      return next;
    });
  const allChecked = items.length > 0 && items.every((t) => picked.has(t.code));
  const printMany = (kind: 'receipt' | 'label') => {
    const list = kind === 'receipt' ? chosen : chosenParked;
    if (!list.length) return showToast('Tem dán chỉ in cho xe đang giữ — các phiếu đã chọn đều đã trả xe.', 'warning');
    if (!(kind === 'receipt' ? printReceipts(list) : printLabels(list))) showToast('Trình duyệt đã chặn cửa sổ in. Hãy cho phép cửa sổ bật lên rồi thử lại.', 'error');
  };

  return (
    <>
      <ReceiveCard
        ratesReady={!ratesLoaded || hasRates}
        onReceived={(t) => {
          setSearch('');
          setStatus('');
          showToast(`Đã nhận xe. Phiếu ${t.code} sẵn sàng để in biên lai và tem dán.`);
          res.reload();
        }}
      />

      <Toolbar even>
        <FilterField label="Tìm kiếm" size="search">
          <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Mã phiếu, biển số, tên khách, SĐT..." />
        </FilterField>
        <FilterField label="Trạng thái" size="select">
          <SearchSelect value={status} onChange={setStatus} options={STATUS_OPTIONS} />
        </FilterField>
        <ToolbarActions>
          <button
            type="button"
            className={ak.btn}
            onClick={() => {
              setSearch('');
              setStatus('');
            }}
          >
            Đặt lại
          </button>
        </ToolbarActions>
      </Toolbar>

      <SectionBlock title="Danh sách xe" count={counts}>
        <table className={cx(ak.table, ak.fit)}>
          <thead>
            <tr>
              <th className={ak.colStt}>STT</th>
              <th className={ak.colCode}>Mã phiếu</th>
              <th className={ak.colText}>Xe</th>
              <th className={ak.colName}>Khách gửi</th>
              <th className={ak.colPhone}>SĐT</th>
              <th className={ak.colDate}>Nhận xe</th>
              <th className={ak.colDate}>Trả xe</th>
              <th className={ak.colNumber}>Phí giữ xe</th>
              <th className={ak.colStatus}>Trạng thái</th>
              <th className={ak.rowActions}>Thao tác</th>
              <th className={ak.colCheck}>
                <input type="checkbox" aria-label="Chọn tất cả phiếu trong trang" checked={allChecked} disabled={!items.length} onChange={(e) => toggleAll(e.target.checked)} />
              </th>
            </tr>
          </thead>
          <tbody>
            <StateRows state={res} onRetry={res.reload} colSpan={11} count={items.length} empty={keyword || status ? 'Không tìm thấy phiếu phù hợp.' : 'Chưa có phiếu giữ xe.'}>
              {items.map((t, i) => {
                const parked = isParked(t);
                return (
                  <tr key={t.code} className={picked.has(t.code) ? ak.selectedRow : undefined}>
                    <td className={ak.colStt}>{(ps.page - 1) * ps.pageSize + i + 1}</td>
                    <td className={cx(ak.mono, ak.cellStrong, ak.colCode)}>{t.code}</td>
                    <td className={ak.colText}>
                      <div className={styles.vehicle}>
                        {t.licensePlate ? <span className={ak.plate}>{t.licensePlate}</span> : <span>—</span>}
                        <span className={ak.cellSub}>{t.vehicleType}</span>
                        {t.note && <span className={cx(ak.cellSub, styles.noteText)}>{t.note}</span>}
                      </div>
                    </td>
                    <td className={cx(ak.cellStrong, ak.colName)}>{t.customerName || '—'}</td>
                    <td className={cx(ak.mono, ak.colPhone)}>{t.phone || '—'}</td>
                    <td className={cx(ak.colDate, styles.stamp)} title={t.receivedByName || undefined}>
                      <Stamp at={t.receivedAt} />
                    </td>
                    <td className={cx(ak.colDate, styles.stamp)} title={t.returnedByName || undefined}>
                      <Stamp at={t.checkoutAt} />
                    </td>
                    <td className={cx(ak.num, ak.colNumber)}>
                      <FeeCell ticket={t} now={now} />
                    </td>
                    <td className={ak.colStatus}>
                      <StatusBadge tone={parked ? 'on' : 'off'}>{parked ? 'Đang giữ' : 'Đã trả'}</StatusBadge>
                    </td>
                    <td className={ak.rowActions}>
                      <RowMenu
                        label="Thao tác"
                        items={[
                          ...(parked ? [{ label: 'Trả xe', onClick: () => setReturning(t) }] : []),
                          ...(parked ? [{ label: 'In tem dán', onClick: () => print(printLabel, t) }] : []),
                          { label: 'In biên lai', onClick: () => print(printReceipt, t) },
                        ]}
                      />
                    </td>
                    <td className={ak.colCheck}>
                      <input type="checkbox" aria-label={`Chọn phiếu ${t.code} để in`} checked={picked.has(t.code)} onChange={(e) => toggle(t, e.target.checked)} />
                    </td>
                  </tr>
                );
              })}
            </StateRows>
          </tbody>
        </table>
        <TableFooter page={ps.page} pageSize={ps.pageSize} total={total} pageSizes={[15, 25, 50, 100]} onPage={ps.setPage} onPageSize={ps.setPageSize} />
      </SectionBlock>

      {chosen.length > 0 && (
        <BulkBar hint={`Đã chọn ${chosen.length} phiếu`}>
          <button type="button" className={ak.btn} onClick={() => setPicked(new Map())}>
            Hủy
          </button>
          <button type="button" className={ak.btn} onClick={() => printMany('label')}>
            In tem dán ({chosenParked.length})
          </button>
          <button type="button" className={cx(ak.btn, ak.btnPrimary)} onClick={() => printMany('receipt')}>
            In biên lai ({chosen.length})
          </button>
        </BulkBar>
      )}

      {returning && (
        <ReturnModal
          ticket={returning}
          onClose={() => setReturning(null)}
          onDone={(t) => {
            setReturning(null);
            showToast(`Đã trả xe ${t.code}. Có thể in biên lai từ danh sách.`);
            res.reload();
          }}
        />
      )}
    </>
  );
}
