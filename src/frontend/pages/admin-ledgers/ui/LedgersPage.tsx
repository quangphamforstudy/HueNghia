import { useState } from 'react';
import type { ReactNode } from 'react';
import {
  accountingApi,
  COMPLIANCE_LABEL,
  DIRECTION_LABEL,
  EMPTY_OPTIONS,
  validateAsset,
  validateDebt,
  validateDebtPayment,
  validateFuel,
  accountingQueries,
} from '@/entities/accounting';
import type {
  AssetInput,
  ComplianceInput,
  ComplianceStatus,
  DebtInput,
  DebtPaymentInput,
  Direction,
  FuelInput,
  PartnerDebt,
  VehicleCompliance,
} from '@/entities/accounting';
import { usePermission } from '@/entities/session';
import { dataOr, useAction, useQuery } from '@/shared/api';
import type { QueryState } from '@/shared/api';
import { dongToThousandText, formatDate, formatMoney, usePaged } from '@/shared/lib';
import {
  AdminModal,
  ak,
  ConfirmModal,
  cx,
  EDIT_ICON,
  FieldError,
  fieldA11y,
  FilterField,
  Note,
  ReasonModal,
  RowMenu,
  SearchSelect,
  SectionBlock,
  showToast,
  StateRows,
  SubTabs,
  TableFooter,
  Toolbar,
  ToolbarActions,
  DateInput,
  ThousandField,
} from '@/shared/ui';
import type { ConfirmRequest } from '@/shared/ui';

type Tab = 'fuel' | 'assets' | 'debts' | 'compliance';
const TABS: ReadonlyArray<{ key: Tab; label: string }> = [
  { key: 'fuel', label: 'Nhật ký nhiên liệu' },
  { key: 'assets', label: 'Tài sản cố định' },
  { key: 'debts', label: 'Công nợ nhà cung cấp' },
  { key: 'compliance', label: 'Đăng kiểm & bảo hiểm' },
];
const money = (n: number) => <span className={ak.nowrap}>{formatMoney(n)}</span>;
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
const BADGE: Record<ComplianceStatus, string> = { Safe: ak.badgeOn, Warning: ak.badgeBlue, Expired: ak.badgeRed };

/** Ô nhập có nhãn + dòng lỗi — dùng cho các form nhỏ của trang này. */
function Field({ id, label, required, error, children }: { id: string; label: string; required?: boolean; error?: string; children: ReactNode }) {
  return (
    <div className={ak.fld}>
      <label htmlFor={id}>
        {label} {required && <span className={ak.req}>*</span>}
      </label>
      {children}
      <FieldError id={id} error={error} />
    </div>
  );
}

/** Khung tab: thanh công cụ (nút Thêm chỉ khi có manage_ledgers) + bảng có phân trang. */
function LedgerBlock<T>({
  title,
  q,
  rows,
  cols,
  head,
  row,
  addLabel,
  onAdd,
  filters,
  empty,
}: {
  title: string;
  q: QueryState<unknown>;
  rows: T[];
  cols: number;
  head: ReactNode;
  row: (r: T, i: number) => ReactNode;
  addLabel?: string;
  onAdd?: () => void;
  /** Ô lọc đặt CÙNG HÀNG với nút thêm (một thanh duy nhất, dàn đều theo chiều ngang). */
  filters?: ReactNode;
  empty: string;
}) {
  const paged = usePaged(rows, '');
  const reload = (q as { reload?: () => void }).reload ?? (() => undefined);
  return (
    <>
      {(onAdd || filters) && (
        <Toolbar even={!!filters}>
          {filters}
          {onAdd && (
            <ToolbarActions>
              <button type="button" className={cx(ak.btn, ak.btnPrimary)} onClick={onAdd}>
                {addLabel}
              </button>
            </ToolbarActions>
          )}
        </Toolbar>
      )}
      <SectionBlock title={title} count={q.status === 'success' ? `${rows.length} dòng` : undefined}>
        <table className={cx(ak.table, ak.fit)}>
          <thead>
            <tr>{head}</tr>
          </thead>
          <tbody>
            <StateRows state={q} onRetry={reload} colSpan={cols} count={rows.length} empty={empty}>
              {paged.pageItems.map((r, i) => row(r, paged.start + i))}
            </StateRows>
          </tbody>
        </table>
        <TableFooter page={paged.page} pageSize={paged.pageSize} total={paged.total} onPage={paged.setPage} onPageSize={paged.setPageSize} />
      </SectionBlock>
    </>
  );
}

/* ---------------- Nhiên liệu ---------------- */
function FuelModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const optionsQ = useQuery(accountingQueries.options());
  const options = dataOr(optionsQ, EMPTY_OPTIONS);
  const action = useAction();
  const [f, setF] = useState<FuelInput>({
    logDate: today(),
    vehicleId: '',
    driverId: '',
    tripCode: '',
    distanceKm: '',
    fuelLiters: '',
    standardPer100: '',
    fuelCost: '',
    fuelStation: '',
    note: '',
  });
  const [e, setE] = useState<ReturnType<typeof validateFuel>>({});
  const set = <K extends keyof FuelInput>(k: K, v: string) => (setF((x) => ({ ...x, [k]: v })), setE((x) => ({ ...x, [k]: undefined })));
  const submit = async () => {
    const found = validateFuel(f);
    setE(found);
    if (!Object.keys(found).length && (await action.run(() => accountingApi.createFuel(f)))) {
      showToast('Đã ghi nhật ký nhiên liệu.');
      onSaved();
    }
  };
  return (
    <AdminModal
      title="Thêm nhật ký nhiên liệu"
      icon={EDIT_ICON}
      wide
      onClose={onClose}
      onSubmit={submit}
      cancelLabel="Hủy bỏ"
      pending={action.pending}
      error={action.error}
    >
      <div className={ak.fldRow}>
        <Field id="fuDate" label="Ngày" required error={e.logDate}>
          <DateInput {...fieldA11y('fuDate', e.logDate)} value={f.logDate} onChange={(x) => set('logDate', x.target.value)} />
        </Field>
        <Field id="fuVehicle" label="Biển số xe" required error={e.vehicleId}>
          <SearchSelect
            id="fuVehicle"
            value={f.vehicleId}
            onChange={(v) => set('vehicleId', v)}
            invalid={!!e.vehicleId}
            options={[{ value: '', label: '— Chọn xe —' }, ...options.vehicles.map((v) => ({ value: String(v.id), label: v.plate }))]}
          />
        </Field>
      </div>
      <div className={ak.fldRow}>
        <Field id="fuDriver" label="Tài xế">
          <SearchSelect
            id="fuDriver"
            value={f.driverId}
            onChange={(v) => set('driverId', v)}
            options={[{ value: '', label: '— Không chọn —' }, ...options.drivers.map((d) => ({ value: String(d.id), label: d.name }))]}
          />
        </Field>
        <Field id="fuTrip" label="Mã chuyến">
          <input id="fuTrip" value={f.tripCode} onChange={(x) => set('tripCode', x.target.value)} />
        </Field>
      </div>
      <div className={ak.fldRow}>
        <Field id="fuKm" label="Quãng đường (km)" required error={e.distanceKm}>
          <input {...fieldA11y('fuKm', e.distanceKm)} inputMode="numeric" value={f.distanceKm} onChange={(x) => set('distanceKm', x.target.value)} />
        </Field>
        <Field id="fuLiters" label="Dầu nạp (lít)" required error={e.fuelLiters}>
          <input {...fieldA11y('fuLiters', e.fuelLiters)} inputMode="decimal" value={f.fuelLiters} onChange={(x) => set('fuelLiters', x.target.value)} />
        </Field>
        <Field id="fuStd" label="Định mức (L/100km)" required error={e.standardPer100}>
          <input
            {...fieldA11y('fuStd', e.standardPer100)}
            inputMode="decimal"
            value={f.standardPer100}
            onChange={(x) => set('standardPer100', x.target.value)}
          />
        </Field>
      </div>
      <div className={ak.fldRow}>
        <Field id="fuCost" label="Thành tiền" required error={e.fuelCost}>
          <ThousandField {...fieldA11y('fuCost', e.fuelCost)} value={f.fuelCost} onChange={(v) => set('fuelCost', v)} />
        </Field>
        <Field id="fuStation" label="Cây xăng">
          <input id="fuStation" value={f.fuelStation} onChange={(x) => set('fuelStation', x.target.value)} />
        </Field>
      </div>
      <div className={ak.fieldHint}>Mức tiêu thụ thực tế (L/100km) do hệ thống tính từ quãng đường và số lít, không nhập tay.</div>
    </AdminModal>
  );
}

function FuelTab({ canEdit }: { canEdit: boolean }) {
  const q = useQuery(accountingQueries.fuel());
  const rows = q.status === 'success' ? q.data : [];
  const [adding, setAdding] = useState(false);
  return (
    <>
      <LedgerBlock
        title="Nhật ký nhiên liệu"
        q={q}
        rows={rows}
        cols={9}
        empty="Chưa có nhật ký nhiên liệu."
        addLabel="+ Thêm nhật ký"
        onAdd={canEdit ? () => setAdding(true) : undefined}
        head={
          <>
            <th className={ak.colDate}>Ngày</th>
            <th className={ak.colCode}>Biển số</th>
            <th className={ak.colName}>Tài xế / Chuyến</th>
            <th className={ak.colNumber}>Quãng đường</th>
            <th className={ak.colNumber}>Dầu nạp (L)</th>
            <th className={ak.colNumber}>Định mức</th>
            <th className={ak.colNumber}>Thực tế</th>
            <th className={ak.right}>Thành tiền</th>
            <th className={ak.colStatus}>Đánh giá</th>
          </>
        }
        row={(r) => (
          <tr key={r.id}>
            <td className={cx(ak.mono, ak.colDate)}>{formatDate(r.logDate)}</td>
            <td className={cx(ak.mono, ak.colCode)}>{r.plate}</td>
            <td className={ak.colName}>
              {r.driverName || '—'}
              <div className={ak.cellSub}>{r.tripCode}</div>
            </td>
            <td className={cx(ak.num, ak.colNumber)}>{r.distanceKm} km</td>
            <td className={cx(ak.num, ak.colNumber)}>{r.fuelLiters}</td>
            <td className={cx(ak.num, ak.colNumber)}>{r.standardPer100}</td>
            <td className={cx(ak.num, ak.colNumber, r.actualPer100 > r.standardPer100 && ak.textRed)}>{r.actualPer100}</td>
            <td className={ak.right}>{money(r.fuelCost)}</td>
            <td className={ak.colStatus}>
              <span className={cx(ak.badge, r.actualPer100 > r.standardPer100 ? ak.badgeRed : ak.badgeOn)}>
                {r.actualPer100 > r.standardPer100 ? 'Vượt định mức' : 'Trong định mức'}
              </span>
            </td>
          </tr>
        )}
      />
      {adding && <FuelModal onClose={() => setAdding(false)} onSaved={() => (setAdding(false), q.reload())} />}
    </>
  );
}

/* ---------------- Tài sản ---------------- */
function AssetModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const optionsQ = useQuery(accountingQueries.options());
  const options = dataOr(optionsQ, EMPTY_OPTIONS);
  const action = useAction();
  const [f, setF] = useState<AssetInput>({
    code: '',
    name: '',
    category: '',
    vehicleId: '',
    originalValue: '',
    usefulMonths: '',
    inServiceDate: today(),
    status: 'Đang sử dụng',
  });
  const [e, setE] = useState<ReturnType<typeof validateAsset>>({});
  const set = <K extends keyof AssetInput>(k: K, v: string) => (setF((x) => ({ ...x, [k]: v })), setE((x) => ({ ...x, [k]: undefined })));
  const submit = async () => {
    const found = validateAsset(f);
    setE(found);
    if (!Object.keys(found).length && (await action.run(() => accountingApi.createAsset(f)))) {
      showToast('Đã khai báo tài sản.');
      onSaved();
    }
  };
  return (
    <AdminModal
      title="Khai báo tài sản"
      icon={EDIT_ICON}
      wide
      onClose={onClose}
      onSubmit={submit}
      cancelLabel="Hủy bỏ"
      pending={action.pending}
      error={action.error}
    >
      <div className={ak.fldRow}>
        <Field id="asCode" label="Mã tài sản" required error={e.code}>
          <input {...fieldA11y('asCode', e.code)} value={f.code} onChange={(x) => set('code', x.target.value)} placeholder="VD: XE-51B66666" autoFocus />
        </Field>
        <Field id="asName" label="Tên tài sản" required error={e.name}>
          <input {...fieldA11y('asName', e.name)} value={f.name} onChange={(x) => set('name', x.target.value)} />
        </Field>
      </div>
      <div className={ak.fldRow}>
        <Field id="asCat" label="Loại tài sản" required error={e.category}>
          <input
            {...fieldA11y('asCat', e.category)}
            value={f.category}
            onChange={(x) => set('category', x.target.value)}
            placeholder="VD: Phương tiện vận tải"
          />
        </Field>
        <Field id="asVehicle" label="Xe (nếu là xe)">
          <SearchSelect
            id="asVehicle"
            value={f.vehicleId}
            onChange={(v) => set('vehicleId', v)}
            options={[{ value: '', label: '— Không phải xe —' }, ...options.vehicles.map((v) => ({ value: String(v.id), label: v.plate }))]}
          />
        </Field>
      </div>
      <div className={ak.fldRow}>
        <Field id="asValue" label="Nguyên giá" required error={e.originalValue}>
          <ThousandField {...fieldA11y('asValue', e.originalValue)} value={f.originalValue} onChange={(v) => set('originalValue', v)} />
        </Field>
        <Field id="asMonths" label="Khấu hao (tháng)" required error={e.usefulMonths}>
          <input {...fieldA11y('asMonths', e.usefulMonths)} inputMode="numeric" value={f.usefulMonths} onChange={(x) => set('usefulMonths', x.target.value)} />
        </Field>
        <Field id="asDate" label="Ngày bắt đầu khấu hao" required error={e.inServiceDate}>
          <DateInput {...fieldA11y('asDate', e.inServiceDate)} value={f.inServiceDate} onChange={(x) => set('inServiceDate', x.target.value)} />
        </Field>
      </div>
      <div className={ak.fieldHint}>Khấu hao tháng, hao mòn lũy kế và giá trị còn lại do hệ thống tính từ nguyên giá, số tháng và ngày bắt đầu.</div>
    </AdminModal>
  );
}

function AssetsTab({ canEdit }: { canEdit: boolean }) {
  const q = useQuery(accountingQueries.assets());
  const rows = q.status === 'success' ? q.data : [];
  const [adding, setAdding] = useState(false);
  return (
    <>
      <LedgerBlock
        title="Tài sản cố định"
        q={q}
        rows={rows}
        cols={8}
        empty="Chưa khai báo tài sản nào."
        addLabel="+ Khai báo tài sản"
        onAdd={canEdit ? () => setAdding(true) : undefined}
        head={
          <>
            <th className={ak.colCode}>Mã TS</th>
            <th className={ak.colName}>Tên tài sản</th>
            <th className={ak.right}>Nguyên giá</th>
            <th className={ak.colNumber}>Thời gian KH</th>
            <th className={ak.right}>Khấu hao / tháng</th>
            <th className={ak.right}>Hao mòn lũy kế</th>
            <th className={ak.right}>Giá trị còn lại</th>
            <th className={ak.colStatus}>Trạng thái</th>
          </>
        }
        row={(r) => (
          <tr key={r.id}>
            <td className={cx(ak.mono, ak.cellStrong, ak.colCode)}>{r.code}</td>
            <td className={ak.colName}>
              <div className={ak.cellStrong}>{r.name}</div>
              <div className={ak.cellSub}>{r.category}</div>
            </td>
            <td className={ak.right}>{money(r.originalValue)}</td>
            <td className={cx(ak.num, ak.colNumber)}>
              {r.monthsUsed}/{r.usefulMonths} tháng
            </td>
            <td className={ak.right}>{money(r.monthlyDep)}</td>
            <td className={ak.right}>{money(r.accumulatedDep)}</td>
            <td className={cx(ak.right, ak.cellStrong)}>{money(r.remainingValue)}</td>
            <td className={ak.colStatus}>{r.status}</td>
          </tr>
        )}
      />
      {adding && <AssetModal onClose={() => setAdding(false)} onSaved={() => (setAdding(false), q.reload())} />}
    </>
  );
}

/* ---------------- Công nợ nhà cung cấp ---------------- */
function DebtModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const action = useAction();
  const [f, setF] = useState<DebtInput>({ direction: 'PAYABLE', partnerName: '', category: '', totalAmount: '', dueDate: '', note: '' });
  const [e, setE] = useState<ReturnType<typeof validateDebt>>({});
  const set = <K extends keyof DebtInput>(k: K, v: DebtInput[K]) => (setF((x) => ({ ...x, [k]: v })), setE((x) => ({ ...x, [k]: undefined })));
  const submit = async () => {
    const found = validateDebt(f);
    setE(found);
    if (!Object.keys(found).length && (await action.run(() => accountingApi.createDebt(f)))) {
      showToast('Đã ghi nhận khoản công nợ.');
      onSaved();
    }
  };
  return (
    <AdminModal
      title="Thêm khoản công nợ"
      icon={EDIT_ICON}
      wide
      onClose={onClose}
      onSubmit={submit}
      cancelLabel="Hủy bỏ"
      pending={action.pending}
      error={action.error}
    >
      <div className={ak.fldRow}>
        <Field id="dbDir" label="Phân loại">
          <SearchSelect
            id="dbDir"
            value={f.direction}
            onChange={(v) => set('direction', v)}
            options={(Object.keys(DIRECTION_LABEL) as Direction[]).map((d) => ({ value: d, label: DIRECTION_LABEL[d] }))}
          />
        </Field>
        <Field id="dbPartner" label="Đối tác / nhà cung cấp" required error={e.partnerName}>
          <input {...fieldA11y('dbPartner', e.partnerName)} value={f.partnerName} onChange={(x) => set('partnerName', x.target.value)} autoFocus />
        </Field>
      </div>
      <div className={ak.fldRow}>
        <Field id="dbCat" label="Hạng mục công nợ" required error={e.category}>
          <input
            {...fieldA11y('dbCat', e.category)}
            value={f.category}
            onChange={(x) => set('category', x.target.value)}
            placeholder="VD: Tiền dầu nợ gối đầu"
          />
        </Field>
        <Field id="dbTotal" label="Tổng nợ" required error={e.totalAmount}>
          <ThousandField {...fieldA11y('dbTotal', e.totalAmount)} value={f.totalAmount} onChange={(v) => set('totalAmount', v)} />
        </Field>
        <Field id="dbDue" label="Hạn thanh toán">
          <DateInput id="dbDue" value={f.dueDate} onChange={(x) => set('dueDate', x.target.value)} />
        </Field>
      </div>
      <div className={ak.fieldHint}>Công nợ đại lý nằm ở mục Đại lý › Công nợ đại lý, không nhập ở đây.</div>
    </AdminModal>
  );
}

function DebtDetailModal({ debt, canEdit, onClose, onChanged }: { debt: PartnerDebt; canEdit: boolean; onClose: () => void; onChanged: () => void }) {
  const q = useQuery(accountingQueries.debt(debt.id));
  const d = q.status === 'success' ? q.data : debt;
  const action = useAction();
  const [f, setF] = useState<DebtPaymentInput>({ paidAt: today(), amount: '', method: 'Tiền mặt', note: '' });
  const [e, setE] = useState<ReturnType<typeof validateDebtPayment>>({});
  const [voiding, setVoiding] = useState<number | null>(null);
  const locked = d.status === 'CANCELLED' || d.remainingAmount <= 0;
  const refresh = () => (q.reload(), onChanged());
  const pay = async () => {
    const found = validateDebtPayment(f, d.remainingAmount);
    setE(found);
    if (!Object.keys(found).length && (await action.run(() => accountingApi.addDebtPayment(debt.id, f)))) {
      showToast('Đã ghi nhận thanh toán.');
      setF({ ...f, amount: '', note: '' });
      refresh();
    }
  };
  return (
    <AdminModal
      title={`${d.code} · ${d.partnerName}`}
      icon={EDIT_ICON}
      xwide
      onClose={onClose}
      pending={action.pending}
      error={q.status === 'error' ? q.message : action.error}
    >
      <p className={ak.confirmText}>
        {DIRECTION_LABEL[d.direction]} · {d.category} · Tổng {formatMoney(d.totalAmount)} · Đã thanh toán {formatMoney(d.paidAmount)} · Còn nợ{' '}
        {formatMoney(d.remainingAmount)}
      </p>
      <div className={ak.tableWrap}>
        <table className={ak.table}>
          <thead>
            <tr>
              <th className={ak.colDate}>Ngày</th>
              <th className={ak.right}>Số tiền</th>
              <th className={ak.colStatus}>Hình thức</th>
              <th className={ak.colText}>Ghi chú</th>
              <th className={ak.rowActions} />
            </tr>
          </thead>
          <tbody>
            {q.status === 'success' && q.data.payments.length ? (
              q.data.payments.map((p) => (
                <tr key={p.id} style={p.voidedAt ? { opacity: 0.55 } : undefined}>
                  <td className={cx(ak.mono, ak.colDate)}>{formatDate(p.paidAt)}</td>
                  <td className={cx(ak.right, ak.cellStrong)} style={p.voidedAt ? { textDecoration: 'line-through' } : undefined}>
                    {money(p.amount)}
                  </td>
                  <td className={ak.colStatus}>{p.method}</td>
                  <td className={ak.colText}>
                    {[p.voucherCode && `Phiếu ${p.voucherCode}`, p.note, p.voidedAt && `Đã hủy: ${p.voidReason}`].filter(Boolean).join(' · ') || '—'}
                  </td>
                  <td className={ak.rowActions}>
                    {canEdit && !p.voidedAt && d.status !== 'CANCELLED' && (
                      <button type="button" className={cx(ak.btn, ak.btnSm)} onClick={() => setVoiding(p.id)}>
                        Hủy dòng
                      </button>
                    )}
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={5} className={ak.emptyState}>
                  Chưa có lần thanh toán nào.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {canEdit && !locked && (
        <div className={ak.fldRow}>
          <Field id="dpDate" label="Ngày" error={e.paidAt}>
            <DateInput {...fieldA11y('dpDate', e.paidAt)} value={f.paidAt} onChange={(x) => setF({ ...f, paidAt: x.target.value })} />
          </Field>
          <Field id="dpAmount" label="Số tiền" error={e.amount}>
            <ThousandField
              {...fieldA11y('dpAmount', e.amount)}
              value={f.amount}
              onChange={(v) => (setF({ ...f, amount: v }), setE({}))}
              placeholder={`Tối đa ${dongToThousandText(d.remainingAmount)}`}
            />
          </Field>
          <Field id="dpMethod" label="Hình thức">
            <SearchSelect
              id="dpMethod"
              value={f.method}
              onChange={(v) => setF({ ...f, method: v })}
              options={['Tiền mặt', 'Chuyển khoản'].map((m) => ({ value: m, label: m }))}
            />
          </Field>
          <div className={ak.fld}>
            <label>&nbsp;</label>
            <button type="button" className={cx(ak.btn, ak.btnPrimary)} disabled={action.pending} onClick={pay}>
              Ghi thanh toán
            </button>
          </div>
        </div>
      )}
      {voiding != null && (
        <ReasonModal
          title="Hủy dòng thanh toán"
          message="Dòng bị hủy vẫn được giữ trong lịch sử nhưng không tính vào số đã thanh toán."
          confirmLabel="Hủy dòng"
          onClose={() => setVoiding(null)}
          run={async (reason) => {
            await accountingApi.voidDebtPayment(debt.id, voiding, reason);
            showToast('Đã hủy dòng thanh toán.');
            refresh();
          }}
        />
      )}
    </AdminModal>
  );
}

function DebtsTab({ canEdit }: { canEdit: boolean }) {
  const [direction, setDirection] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const q = useQuery(accountingQueries.debts({ direction, from, to }));
  const rows = q.status === 'success' ? q.data : [];
  const [adding, setAdding] = useState(false);
  const [viewing, setViewing] = useState<PartnerDebt | null>(null);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const cancel = (d: PartnerDebt) =>
    setConfirm({
      title: 'Hủy khoản công nợ',
      message: `Hủy khoản ${d.code} của ${d.partnerName}? Chỉ hủy được khi chưa có dòng thanh toán nào còn hiệu lực.`,
      confirmLabel: 'Hủy khoản nợ',
      run: async () => {
        await accountingApi.cancelDebt(d.id);
        showToast('Đã hủy khoản công nợ.');
        q.reload();
      },
    });
  return (
    <>
      <LedgerBlock
        title="Công nợ nhà cung cấp"
        q={q}
        rows={rows}
        cols={8}
        empty="Chưa có khoản công nợ nào."
        addLabel="+ Thêm khoản công nợ"
        onAdd={canEdit ? () => setAdding(true) : undefined}
        filters={
          <>
            <FilterField label="Phân loại" size="select">
              <SearchSelect
                value={direction}
                onChange={setDirection}
                options={[
                  { value: '', label: 'Phân loại — Tất cả' },
                  ...(Object.keys(DIRECTION_LABEL) as Direction[]).map((d) => ({ value: d, label: DIRECTION_LABEL[d] })),
                ]}
              />
            </FilterField>
            <FilterField label="Hạn từ ngày" size="date">
              <DateInput value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
            </FilterField>
            <FilterField label="Hạn đến ngày" size="date">
              <DateInput value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
            </FilterField>
          </>
        }
        head={
          <>
            <th className={ak.colCode}>Mã CN</th>
            <th className={ak.colName}>Đối tác / hạng mục</th>
            <th className={ak.right}>Tổng nợ</th>
            <th className={ak.right}>Đã thanh toán</th>
            <th className={ak.right}>Còn nợ</th>
            <th className={ak.colDate}>Hạn</th>
            <th className={ak.colStatus}>Trạng thái</th>
            <th className={ak.rowActions}>Thao tác</th>
          </>
        }
        row={(d) => (
          <tr key={d.id}>
            <td className={cx(ak.mono, ak.cellStrong, ak.colCode)}>{d.code}</td>
            <td className={ak.colName}>
              <div className={ak.cellStrong}>{d.partnerName}</div>
              <div className={ak.cellSub}>
                {DIRECTION_LABEL[d.direction]} · {d.category}
              </div>
            </td>
            <td className={ak.right}>{money(d.totalAmount)}</td>
            <td className={ak.right}>{money(d.paidAmount)}</td>
            <td className={cx(ak.right, ak.cellStrong, d.remainingAmount > 0 && d.status === 'OPEN' && ak.textRed)}>{money(d.remainingAmount)}</td>
            <td className={cx(ak.mono, ak.colDate)}>{formatDate(d.dueDate)}</td>
            <td className={ak.colStatus}>
              <span
                className={cx(
                  ak.badge,
                  d.status === 'SETTLED' ? ak.badgeOn : d.status === 'CANCELLED' ? ak.badgeOff : d.paidAmount > 0 ? ak.badgeBlue : ak.badgeRed,
                )}
              >
                {d.status === 'SETTLED' ? 'Đã hoàn tất' : d.status === 'CANCELLED' ? 'Đã hủy' : d.paidAmount > 0 ? 'Đã trả một phần' : 'Còn nợ'}
              </span>
            </td>
            <td className={ak.rowActions}>
              <RowMenu
                items={[
                  { label: 'Chi tiết / Thanh toán', onClick: () => setViewing(d) },
                  ...(canEdit && d.status === 'OPEN' && d.paidAmount === 0 ? [{ label: 'Hủy khoản nợ', danger: true, onClick: () => cancel(d) }] : []),
                ]}
              />
            </td>
          </tr>
        )}
      />
      {confirm && <ConfirmModal request={confirm} onClose={() => setConfirm(null)} />}
      {adding && <DebtModal onClose={() => setAdding(false)} onSaved={() => (setAdding(false), q.reload())} />}
      {viewing && <DebtDetailModal debt={viewing} canEdit={canEdit} onClose={() => setViewing(null)} onChanged={q.reload} />}
    </>
  );
}

/* ---------------- Đăng kiểm & bảo hiểm ---------------- */
function ComplianceModal({ row, onClose, onSaved }: { row: VehicleCompliance; onClose: () => void; onSaved: () => void }) {
  const action = useAction();
  const [f, setF] = useState<ComplianceInput>({
    inspectionDue: row.inspectionDue,
    compulsoryDue: row.compulsoryDue,
    hullDue: row.hullDue,
    badgeDue: row.badgeDue,
    note: row.note,
  });
  const date = (id: string, label: string, key: 'inspectionDue' | 'compulsoryDue' | 'hullDue' | 'badgeDue') => (
    <Field id={id} label={label}>
      <DateInput id={id} value={f[key]} onChange={(x) => setF({ ...f, [key]: x.target.value })} />
    </Field>
  );
  const submit = async () => {
    if (await action.run(() => accountingApi.saveCompliance(row.vehicleId, f))) {
      showToast('Đã lưu hạn đăng kiểm / bảo hiểm.');
      onSaved();
    }
  };
  return (
    <AdminModal
      title={`Hạn giấy tờ xe ${row.plate}`}
      icon={EDIT_ICON}
      wide
      onClose={onClose}
      onSubmit={submit}
      cancelLabel="Hủy bỏ"
      pending={action.pending}
      error={action.error}
    >
      <div className={ak.fldRow}>
        {date('cpInsp', 'Hạn đăng kiểm', 'inspectionDue')}
        {date('cpComp', 'Hạn bảo hiểm bắt buộc', 'compulsoryDue')}
      </div>
      <div className={ak.fldRow}>
        {date('cpHull', 'Hạn bảo hiểm thân vỏ', 'hullDue')}
        {date('cpBadge', 'Hạn phù hiệu xe', 'badgeDue')}
      </div>
      <Field id="cpNote" label="Ghi chú">
        <input id="cpNote" value={f.note} onChange={(x) => setF({ ...f, note: x.target.value })} />
      </Field>
    </AdminModal>
  );
}

/** Chọn xe để nhập hạn giấy tờ (mỗi xe một dòng, lưu theo PUT nên thêm mới và cập nhật dùng chung). */
function PickVehicleModal({ rows, onClose, onPick }: { rows: VehicleCompliance[]; onClose: () => void; onPick: (r: VehicleCompliance) => void }) {
  const [id, setId] = useState('');
  const [invalid, setInvalid] = useState(false);
  const blank = (r: VehicleCompliance) => !r.inspectionDue && !r.compulsoryDue && !r.hullDue && !r.badgeDue;
  const submit = () => {
    const r = rows.find((x) => String(x.vehicleId) === id);
    if (r) onPick(r);
    else setInvalid(true);
  };
  return (
    <AdminModal title="Thêm hạn giấy tờ xe" icon={EDIT_ICON} onClose={onClose} onSubmit={submit} submitLabel="Tiếp tục" cancelLabel="Hủy bỏ">
      <Field id="pvVehicle" label="Biển số xe" required error={invalid ? 'Chọn xe.' : undefined}>
        <SearchSelect
          id="pvVehicle"
          value={id}
          onChange={(v) => (setId(v), setInvalid(false))}
          invalid={invalid}
          options={[
            { value: '', label: '— Chọn xe —' },
            ...[...rows]
              .sort((a, b) => Number(blank(b)) - Number(blank(a)))
              .map((r) => ({ value: String(r.vehicleId), label: blank(r) ? `${r.plate} (chưa có hạn)` : r.plate })),
          ]}
        />
      </Field>
      <div className={ak.fieldHint}>Xe đã có hạn sẽ được mở để cập nhật.</div>
    </AdminModal>
  );
}

function ComplianceTab({ canEdit }: { canEdit: boolean }) {
  const q = useQuery(accountingQueries.compliance());
  const rows = q.status === 'success' ? q.data : [];
  const [editing, setEditing] = useState<VehicleCompliance | null>(null);
  const [picking, setPicking] = useState(false);
  const due = (v: string) => <span className={cx(ak.mono, ak.nowrap)}>{formatDate(v)}</span>;
  return (
    <>
      <LedgerBlock
        title="Đăng kiểm, bảo hiểm, phù hiệu"
        q={q}
        rows={rows}
        cols={8}
        empty="Chưa có xe nào."
        addLabel="+ Thêm hạn giấy tờ"
        onAdd={canEdit ? () => setPicking(true) : undefined}
        head={
          <>
            <th className={ak.colCode}>Biển số</th>
            <th className={ak.colName}>Loại xe</th>
            <th className={ak.colDate}>Hạn đăng kiểm</th>
            <th className={ak.colDate}>BH bắt buộc</th>
            <th className={ak.colDate}>BH thân vỏ</th>
            <th className={ak.colDate}>Phù hiệu</th>
            <th className={ak.colStatus}>Tình trạng</th>
            {canEdit && <th className={ak.rowActions}>Thao tác</th>}
          </>
        }
        row={(r) => (
          <tr key={r.vehicleId}>
            <td className={cx(ak.mono, ak.cellStrong, ak.colCode)}>{r.plate}</td>
            <td className={ak.colName}>{r.vehicleTypeName || '—'}</td>
            <td className={ak.colDate}>{due(r.inspectionDue)}</td>
            <td className={ak.colDate}>{due(r.compulsoryDue)}</td>
            <td className={ak.colDate}>{due(r.hullDue)}</td>
            <td className={ak.colDate}>{due(r.badgeDue)}</td>
            <td className={ak.colStatus}>
              <span className={cx(ak.badge, BADGE[r.status])}>{COMPLIANCE_LABEL[r.status]}</span>
            </td>
            {canEdit && (
              <td className={ak.rowActions}>
                <button type="button" className={cx(ak.btn, ak.btnSm)} onClick={() => setEditing(r)}>
                  Cập nhật hạn
                </button>
              </td>
            )}
          </tr>
        )}
      />
      {picking && <PickVehicleModal rows={rows} onClose={() => setPicking(false)} onPick={(r) => (setPicking(false), setEditing(r))} />}
      {editing && <ComplianceModal row={editing} onClose={() => setEditing(null)} onSaved={() => (setEditing(null), q.reload())} />}
    </>
  );
}

/**
 * Kế toán > Sổ & bảng nghiệp vụ — nhiên liệu, tài sản, công nợ nhà cung cấp, đăng kiểm (Plan/ERD_KeToan K12). XEM = view_ledgers, NHẬP = manage_ledgers.
 * Các giá trị suy ra (mức tiêu thụ, khấu hao, đã trả / còn nợ, tình trạng đăng kiểm) do backend trả về, không nhập tay. Bỏ tab Bảng lương (K16).
 */
export function LedgersPage() {
  const canEdit = usePermission('manage_ledgers');
  const [tab, setTab] = useState<Tab>('fuel');
  return (
    <>
      <SubTabs tabs={TABS} value={tab} onChange={setTab} />
      {tab === 'fuel' && <FuelTab key="fuel" canEdit={canEdit} />}
      {tab === 'assets' && <AssetsTab key="assets" canEdit={canEdit} />}
      {tab === 'debts' && <DebtsTab key="debts" canEdit={canEdit} />}
      {tab === 'compliance' && <ComplianceTab key="compliance" canEdit={canEdit} />}
      {!canEdit && <Note>Bạn chỉ có quyền xem các sổ này.</Note>}
    </>
  );
}
