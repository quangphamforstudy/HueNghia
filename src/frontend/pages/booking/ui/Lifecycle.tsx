import { useState } from 'react';
import type { ReactNode } from 'react';
import {
  closingApi,
  isDeltaEmpty,
  manifestActions,
  openReopen,
  pendingDelta,
  validateAdvanceGiven,
  validateAdvanceReturn,
  closingQueries,
} from '@/entities/closing';
import type { ClosingPerms, DepartPreview, TripManifest } from '@/entities/closing';
import { isRootAdmin, usePermission, useSession } from '@/entities/session';
import type { BookingTrip } from '@/entities/ticket';
import { panelStyles as p, AdminModal, cx, showToast, ThousandField } from '@/shared/ui';
import { describeError, useQuery } from '@/shared/api';
import { formatDateTime, formatMoney } from '@/shared/lib';
import { CAR, CHECK, DOC, DOLLAR, LOCK, REOPEN, WALLET } from '@/shared/ui/icons';
import { ManifestBody, PreviewBody, SummaryTable } from './ManifestView';
import { printManifest } from './printManifest';
import s from './Lifecycle.module.css';

/** Mục menu "Thao tác" của Zone 2 do vòng đời phơi thêm vào (TripHeader vẽ). */
export interface LifecycleItem {
  key: string;
  label: string;
  icon: ReactNode;
  red?: boolean;
  onClick: () => void;
}

type Modal = 'depart' | 'view' | 'reopen' | 'closeReopen' | 'freeze' | 'advanceReturn' | 'advanceEdit' | 'advanceGiven';

/* ---------- tiền ứng: ô nhập theo nghìn (ThousandField), form giữ chuỗi ĐỒNG ---------- */

const digitsOf = (v: string) => v.replace(/\D/g, '');
const readDong = (v: string) => (digitsOf(v) ? Number(digitsOf(v)) : NaN);

/* ---------- Khởi hành xe ---------- */

function DepartModal({
  tripId,
  onClose,
  onDone,
}: {
  tripId: number;
  onClose: () => void;
  onDone: (printAfter: boolean, includeRoadside: boolean) => Promise<void>;
}) {
  const q = useQuery(closingQueries.departPreview(tripId));
  const [advance, setAdvance] = useState('0');
  const [print, setPrint] = useState(true);
  const [roadside, setRoadside] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const preview: DepartPreview | null = q.status === 'success' ? q.data : null;
  const blocked = preview?.blockReason ?? '';

  const submit = async () => {
    if (!preview || blocked) return;
    const n = readDong(advance || '0');
    const bad = validateAdvanceGiven(n);
    if (bad) return setError(bad);
    setPending(true);
    setError(null);
    try {
      await closingApi.depart(tripId, { advanceAmount: n });
      await onDone(print, roadside);
    } catch (e) {
      setError(describeError(e));
      setPending(false);
    }
  };

  return (
    <AdminModal
      title="Khởi hành xe"
      xwide
      onClose={onClose}
      onSubmit={blocked || !preview ? undefined : () => void submit()}
      submitLabel="Xác nhận khởi hành"
      pending={pending}
      error={error}
      cancelLabel="Đóng"
    >
      {q.status === 'loading' && <p className={s.empty}>Đang tính số liệu phơi…</p>}
      {q.status === 'error' && <p className={s.fieldErr}>{q.message}</p>}
      {preview && (
        <div className={s.body}>
          {blocked && (
            <div className={cx(s.banner, s.bannerBlock)} role="alert">
              {blocked}
            </div>
          )}
          <PreviewBody p={preview} />
          {!blocked && (
            <>
              <div className={p.modalField}>
                <label htmlFor="departAdvance">Tiền ứng cho tài xế</label>
                <ThousandField id="departAdvance" value={advance} onChange={setAdvance} />
              </div>
              <label className={s.checkRow}>
                <input type="checkbox" checked={print} onChange={(e) => setPrint(e.target.checked)} />
                In phơi sau khi khởi hành
              </label>
              {print && (
                <label className={s.checkRow}>
                  <input type="checkbox" checked={roadside} onChange={(e) => setRoadside(e.target.checked)} />
                  In kèm danh sách rước đường
                </label>
              )}
            </>
          )}
        </div>
      )}
    </AdminModal>
  );
}

/* ---------- Re-open ---------- */

function ReopenModal({ m, onClose, onDone }: { m: TripManifest; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    if (!reason.trim()) return setError('Vui lòng nhập lý do mở lại xe.');
    setPending(true);
    setError(null);
    try {
      await closingApi.openReopenEvent(m.tripId, reason);
      onDone();
    } catch (e) {
      setError(describeError(e));
      setPending(false);
    }
  };
  return (
    <AdminModal title="Re-open xe" onClose={onClose} onSubmit={() => void submit()} submitLabel="Mở Re-open" pending={pending} error={error}>
      <div className={p.summary}>
        <span>
          Chuyến: <b>{m.tripLabel}</b>
        </span>
        <span>
          Biển số: <b>{m.plate || '—'}</b> • Tài xế: <b>{m.driverName || '—'}</b>
        </span>
      </div>
      <div className={p.modalField}>
        <label htmlFor="reopenReason">
          Lý do mở lại xe <span className={p.req}>*</span>
        </label>
        <textarea id="reopenReason" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Lý do mở lại xe" />
      </div>
    </AdminModal>
  );
}

function CloseReopenModal({ m, onClose, onDone }: { m: TripManifest; onClose: () => void; onDone: () => void }) {
  const ev = openReopen(m);
  const d = pendingDelta(m);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setPending(true);
    setError(null);
    try {
      await closingApi.closeReopenEvent(m.tripId);
      onDone();
    } catch (e) {
      setError(describeError(e));
      setPending(false);
    }
  };
  const sg = (n: number) => (n > 0 ? `+${formatMoney(n)}` : formatMoney(n));
  return (
    <AdminModal
      title={`Đóng Re-open #${ev?.seq ?? ''}`}
      onClose={onClose}
      onSubmit={() => void submit()}
      submitLabel="Đóng Re-open"
      pending={pending}
      error={error}
    >
      <div className={s.body}>
        {ev && (
          <div className={p.summary}>
            <span>
              Lý do: <b>{ev.reason}</b>
            </span>
            <span>
              Mở bởi {ev.openedByName || '—'} lúc {formatDateTime(ev.openedAt)}
            </span>
          </div>
        )}
        <h4 className={s.secTitle}>Phát sinh sẽ được chụp</h4>
        {isDeltaEmpty(d) ? (
          <p className={s.empty}>Chưa có phát sinh nào trong lần Re-open này.</p>
        ) : (
          <table className={s.tbl}>
            <tbody>
              <tr>
                <td>Vé</td>
                <td className={cx(s.r, s.num)}>{d.ticketCount > 0 ? `+${d.ticketCount}` : d.ticketCount}</td>
              </tr>
              <tr>
                <td>Tổng tiền vé</td>
                <td className={cx(s.r, s.num)}>{sg(d.totalAmount)}</td>
              </tr>
              <tr>
                <td>Đã thu</td>
                <td className={cx(s.r, s.num)}>{sg(d.paidAmount)}</td>
              </tr>
              <tr>
                <td>Tiền mặt (ròng)</td>
                <td className={cx(s.r, s.num)}>{sg(d.cashAmount)}</td>
              </tr>
              <tr>
                <td>Chuyển khoản (ròng)</td>
                <td className={cx(s.r, s.num)}>{sg(d.transferAmount)}</td>
              </tr>
            </tbody>
          </table>
        )}
      </div>
    </AdminModal>
  );
}

/* ---------- Kết phơi = Đóng băng ---------- */

function FreezeModal({ m, onClose, onDone }: { m: TripManifest; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const t = m.summary.totals;
  const submit = async () => {
    setPending(true);
    setError(null);
    try {
      await closingApi.freezeTrip(m.tripId, note);
      onDone();
    } catch (e) {
      setError(describeError(e));
      setPending(false);
    }
  };
  return (
    <AdminModal title="Kết phơi (đóng băng)" xwide onClose={onClose} onSubmit={() => void submit()} submitLabel="Kết phơi" pending={pending} error={error}>
      <div className={s.body}>
        <div className={cx(s.banner, s.bannerBlock)} role="alert">
          Kết phơi chỉ làm một lần, không mở lại và không sửa vé / tiền được nữa.
        </div>
        {t.unpaidAmount > 0 && (
          <div className={cx(s.banner, s.bannerWarn)} role="note">
            Còn vé giữ chỗ chưa thu: {formatMoney(t.unpaidAmount)}
          </div>
        )}
        {m.advance.givenAmount > 0 && !m.advance.returned && (
          <div className={cx(s.banner, s.bannerWarn)} role="note">
            Chưa nhận lại tiền ứng: {formatMoney(m.advance.givenAmount)}
          </div>
        )}
        <SummaryTable totals={t} />
        <div className={p.modalField}>
          <label htmlFor="freezeNote">Ghi chú</label>
          <textarea id="freezeNote" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      </div>
    </AdminModal>
  );
}

/* ---------- Tiền ứng ---------- */

function AdvanceReturnModal({ m, edit, onClose, onDone }: { m: TripManifest; edit: boolean; onClose: () => void; onDone: () => void }) {
  const cur = m.advance.returned;
  const [amount, setAmount] = useState(cur ? String(cur.returnedAmount) : String(m.advance.givenAmount));
  const [reason, setReason] = useState(cur?.shortfallReason ?? '');
  const [note, setNote] = useState(cur?.note ?? '');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const given = m.advance.givenAmount;
  const n = readDong(amount || '');
  const short = Number.isFinite(n) ? given - n : 0;
  const submit = async () => {
    const input = { returnedAmount: n, shortfallReason: reason, note };
    const errs = validateAdvanceReturn(input, given);
    const first = errs.returnedAmount ?? errs.shortfallReason;
    if (first) return setError(first);
    setPending(true);
    setError(null);
    try {
      await closingApi.saveAdvanceReturn(m.tripId, input, edit);
      onDone();
    } catch (e) {
      setError(describeError(e));
      setPending(false);
    }
  };
  return (
    <AdminModal
      title={edit ? 'Sửa nhận lại tiền ứng' : 'Nhận lại tiền ứng'}
      onClose={onClose}
      onSubmit={() => void submit()}
      submitLabel={edit ? 'Lưu' : 'Xác nhận nhận lại'}
      pending={pending}
      error={error}
    >
      <div className={p.summary}>
        <span>
          Chuyến: <b>{m.tripLabel}</b> • Tài xế: <b>{m.driverName || '—'}</b>
        </span>
        <span>
          Đã ứng lúc khởi hành: <b>{formatMoney(given)}</b>
        </span>
        {!edit && <span className={s.neg}>Sau khi lưu không sửa được tiền ứng đã đưa.</span>}
      </div>
      <div className={p.modalField}>
        <label htmlFor="advRet">
          Tài xế giao lại <span className={p.req}>*</span>
        </label>
        <ThousandField id="advRet" value={amount} onChange={setAmount} autoFocus />
        {short > 0 && <p className={s.hint}>Thiếu {formatMoney(short)}</p>}
      </div>
      {short > 0 && (
        <div className={p.modalField}>
          <label htmlFor="advReason">
            Lý do thiếu <span className={p.req}>*</span>
          </label>
          <input id="advReason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Lý do thiếu" />
        </div>
      )}
      <div className={p.modalField}>
        <label htmlFor="advNote">Ghi chú</label>
        <input id="advNote" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
    </AdminModal>
  );
}

function AdvanceGivenModal({ m, onClose, onDone }: { m: TripManifest; onClose: () => void; onDone: () => void }) {
  const [amount, setAmount] = useState(String(m.advance.givenAmount));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    const n = readDong(amount || '0');
    const bad = validateAdvanceGiven(n);
    if (bad) return setError(bad);
    setPending(true);
    setError(null);
    try {
      await closingApi.editAdvanceGiven(m.tripId, n);
      onDone();
    } catch (e) {
      setError(describeError(e));
      setPending(false);
    }
  };
  return (
    <AdminModal title="Sửa tiền ứng đã đưa" onClose={onClose} onSubmit={() => void submit()} submitLabel="Lưu" pending={pending} error={error}>
      <div className={p.modalField}>
        <label htmlFor="advGiven">Tiền ứng cho tài xế</label>
        <ThousandField id="advGiven" value={amount} onChange={setAmount} autoFocus />
      </div>
    </AdminModal>
  );
}

/* ---------- Xem phơi ---------- */

function ViewModal({ m, canFreeze, onFreeze, onClose }: { m: TripManifest; canFreeze: boolean; onFreeze: () => void; onClose: () => void }) {
  const [roadside, setRoadside] = useState(false);
  return (
    <AdminModal
      title="Phơi chuyến xe"
      xwide
      onClose={onClose}
      onSubmit={canFreeze ? onFreeze : undefined}
      submitLabel="Kết phơi"
      cancelLabel="Đóng"
      leftActions={
        <>
          <label className={s.checkRow}>
            <input type="checkbox" checked={roadside} onChange={(e) => setRoadside(e.target.checked)} />
            In kèm danh sách rước đường
          </label>
          <button
            type="button"
            className={s.btnGhost}
            onClick={() => !printManifest(m, { includeRoadside: roadside }) && showToast('Trình duyệt chặn cửa sổ in — cho phép cửa sổ bật lên.', 'warning')}
          >
            {DOC}
            In phơi
          </button>
        </>
      }
    >
      <ManifestBody m={m} />
    </AdminModal>
  );
}

/* ---------- hook ghép vào TripHeader ---------- */

/**
 * Vòng đời của phơi trên màn Đặt vé (ERD_KetPhoi): Khởi hành xe → Re-open / Đóng Re-open → Nhận lại tiền ứng → Kết phơi (= Đóng băng).
 * Trả các mục cho menu "Thao tác", cờ đã kết phơi, và các modal (TripHeader chỉ việc vẽ). Nút nào hiện do trạng thái phơi + khóa quyền;
 * backend vẫn kiểm lại ở từng hàm. `onChanged` để trang tải lại sơ đồ ghế + danh sách phơi sau mỗi thao tác.
 */
export function useTripLifecycle(
  trip: BookingTrip,
  onChanged: () => void,
): { items: LifecycleItem[]; frozen: boolean; manifest: TripManifest | null; modals: ReactNode } {
  const session = useSession();
  const perms: ClosingPerms = {
    assignDepartReopen: usePermission('assign_depart_reopen'),
    editAfterDeparture: usePermission('edit_after_departure'),
    freezeTrip: usePermission('freeze_trip'),
    isRoot: !!session && isRootAdmin(session),
  };
  const started = trip.status === 'departed' || trip.status === 'reopened';
  const q = useQuery(closingQueries.manifest(trip.id, trip.status, started));
  const m = q.status === 'success' ? q.data : null;
  const [modal, setModal] = useState<Modal | null>(null);
  const acts = m ? manifestActions(m, perms) : null;

  const done = (msg: string) => {
    showToast(msg);
    setModal(null);
    q.reload();
    onChanged();
  };

  const items: LifecycleItem[] = [];
  if (trip.status === 'open' && perms.assignDepartReopen)
    items.push({ key: 'depart', label: 'Khởi hành xe', icon: CAR, red: true, onClick: () => setModal('depart') });
  if (m && acts) {
    items.push({ key: 'view', label: 'Xem phơi', icon: DOC, onClick: () => setModal('view') });
    if (acts.reopen) items.push({ key: 'reopen', label: 'Re-open', icon: REOPEN, onClick: () => setModal('reopen') });
    if (acts.closeReopen) items.push({ key: 'closeReopen', label: 'Đóng Re-open', icon: CHECK, onClick: () => setModal('closeReopen') });
    if (acts.receiveAdvance) items.push({ key: 'advRet', label: 'Nhận lại tiền ứng', icon: WALLET, onClick: () => setModal('advanceReturn') });
    if (acts.editAdvanceReturn) items.push({ key: 'advEdit', label: 'Sửa nhận lại tiền ứng', icon: WALLET, onClick: () => setModal('advanceEdit') });
    if (acts.editAdvanceGiven) items.push({ key: 'advGiven', label: 'Sửa tiền ứng đã đưa', icon: DOLLAR, onClick: () => setModal('advanceGiven') });
    if (acts.freeze) items.push({ key: 'freeze', label: 'Kết phơi', icon: LOCK, red: true, onClick: () => setModal('freeze') });
  }

  const close = () => setModal(null);
  let modals: ReactNode = null;
  if (modal === 'depart') {
    modals = (
      <DepartModal
        tripId={trip.id}
        onClose={close}
        onDone={async (printAfter, includeRoadside) => {
          if (printAfter) {
            try {
              const fresh = await closingApi.getManifest(trip.id);
              if (!printManifest(fresh, { includeRoadside }))
                showToast('Trình duyệt chặn cửa sổ in — cho phép cửa sổ bật lên rồi bấm Xem phơi › In phơi.', 'warning');
            } catch {
              /* khởi hành đã xong; in lỗi thì người dùng in lại ở Xem phơi */
            }
          }
          done('Xe đã khởi hành, đã tạo phơi.');
        }}
      />
    );
  } else if (m) {
    if (modal === 'view') modals = <ViewModal m={m} canFreeze={!!acts?.freeze} onFreeze={() => setModal('freeze')} onClose={close} />;
    else if (modal === 'reopen') modals = <ReopenModal m={m} onClose={close} onDone={() => done('Đã Re-open xe — có thể bán / sửa vé phát sinh.')} />;
    else if (modal === 'closeReopen') modals = <CloseReopenModal m={m} onClose={close} onDone={() => done('Đã đóng Re-open.')} />;
    else if (modal === 'freeze') modals = <FreezeModal m={m} onClose={close} onDone={() => done('Đã kết phơi (đóng băng).')} />;
    else if (modal === 'advanceReturn') modals = <AdvanceReturnModal m={m} edit={false} onClose={close} onDone={() => done('Đã nhận lại tiền ứng.')} />;
    else if (modal === 'advanceEdit') modals = <AdvanceReturnModal m={m} edit onClose={close} onDone={() => done('Đã sửa nhận lại tiền ứng.')} />;
    else if (modal === 'advanceGiven') modals = <AdvanceGivenModal m={m} onClose={close} onDone={() => done('Đã sửa tiền ứng đã đưa.')} />;
  }

  return { items, frozen: m?.frozenAt != null, manifest: m, modals };
}
