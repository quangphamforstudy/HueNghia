import { useMemo, useState } from 'react';
import {
  accountingApi,
  EMPTY_OPTIONS,
  ExpenseFields,
  PAYMENT_METHODS,
  REQUEST_STATUS_LABEL,
  REQUEST_STATUSES,
  RequestStatusBadge,
  validateVoucher,
  accountingQueries,
} from '@/entities/accounting';
import type {
  Errors,
  ExpenseGroup,
  ExpenseRequest,
  ExpenseVoucher,
  PaymentMethod,
  RequestFilters,
  VoucherField,
  VoucherFilters,
  VoucherInput,
} from '@/entities/accounting';
import { usePermission } from '@/entities/session';
import { dataOr, describeError, useAction, useQuery } from '@/shared/api';
import { formatDate, formatDateTime, formatMoney, usePaged, useSelection } from '@/shared/lib';
import {
  AdminModal,
  ak,
  BulkBar,
  cx,
  EDIT_ICON,
  FilterField,
  focusFirstError,
  Note,
  ReasonModal,
  RowMenu,
  SearchSelect,
  SectionBlock,
  showToast,
  StateRows,
  StatusBadge,
  SubTabs,
  TableFooter,
  Toolbar,
  ToolbarActions,
  DateInput,
} from '@/shared/ui';
import type { SelectOption } from '@/shared/ui';

type Tab = 'pending' | 'vouchers' | 'categories';
const money = (n: number) => <span className={ak.nowrap}>{formatMoney(n)}</span>;
const METHOD_OPTIONS = PAYMENT_METHODS.map((m) => ({ value: m, label: m }));

/* ---------------- Yêu cầu chờ duyệt (approve_expense_request) ---------------- */

/** Duyệt MỘT hoặc nhiều yêu cầu: gọi LẦN LƯỢT từng yêu cầu (mỗi yêu cầu một giao dịch, K7), báo kết quả từng dòng. */
function ApproveModal({ items, onClose, onDone }: { items: ExpenseRequest[]; onClose: () => void; onDone: () => void }) {
  const action = useAction();
  const [method, setMethod] = useState<PaymentMethod>('Tiền mặt');
  const [results, setResults] = useState<Array<{ code: string; ok: boolean; message: string }> | null>(null);
  const run = async () => {
    const out: NonNullable<typeof results> = [];
    await action.run(async () => {
      for (const r of items) {
        try {
          await accountingApi.approveRequest(r.id, r.revision, method);
          out.push({ code: r.code, ok: true, message: '' });
        } catch (e) {
          out.push({ code: r.code, ok: false, message: describeError(e) });
        }
      }
    });
    setResults(out);
    onDone();
  };
  const okCount = results?.filter((r) => r.ok).length ?? 0;
  return (
    <AdminModal
      title={items.length === 1 ? `Duyệt yêu cầu ${items[0].code}` : `Duyệt ${items.length} yêu cầu`}
      wide
      onClose={onClose}
      onSubmit={results ? undefined : run}
      submitLabel="Duyệt và lập phiếu chi"
      cancelLabel={results ? 'Đóng' : 'Hủy bỏ'}
      pending={action.pending}
      error={action.error}
    >
      {results ? (
        <>
          <p className={ak.confirmText}>
            {okCount} thành công, {results.length - okCount} bỏ qua.
          </p>
          {results
            .filter((r) => !r.ok)
            .map((r) => (
              <p key={r.code} className={ak.fieldHint}>
                {r.code}: {r.message}
              </p>
            ))}
        </>
      ) : (
        <>
          <p className={ak.confirmText}>Tổng {formatMoney(items.reduce((s, r) => s + r.amount, 0))}. Mỗi yêu cầu được duyệt riêng và sinh một phiếu chi.</p>
          <div className={ak.fld}>
            <label htmlFor="apMethod">Hình thức chi</label>
            <SearchSelect id="apMethod" value={method} onChange={setMethod} options={METHOD_OPTIONS} />
          </div>
        </>
      )}
    </AdminModal>
  );
}

function PendingTab() {
  const [f, setF] = useState<RequestFilters>({ status: 'PENDING', from: '', to: '', stationId: '', categoryId: '' });
  const q = useQuery(accountingQueries.requests('all', f));
  const optionsQ = useQuery(accountingQueries.options());
  const groupsQ = useQuery(accountingQueries.groups());
  const options = dataOr(optionsQ, EMPTY_OPTIONS);
  const data = q.status === 'success' ? q.data : null;
  const rows = useMemo(() => data ?? [], [data]);
  const paged = usePaged(rows, JSON.stringify(f));
  const sel = useSelection<number>();
  const [approving, setApproving] = useState<ExpenseRequest[] | null>(null);
  const [rejecting, setRejecting] = useState<ExpenseRequest | null>(null);
  const [cancelling, setCancelling] = useState<ExpenseRequest | null>(null);
  const picked = rows.filter((r) => r.status === 'PENDING' && sel.selected.has(r.id));
  const pendingInPage = paged.pageItems.filter((r) => r.status === 'PENDING');
  const allChecked = pendingInPage.length > 0 && pendingInPage.every((r) => sel.selected.has(r.id));
  const categories = (groupsQ.status === 'success' ? groupsQ.data : []).flatMap((g) =>
    g.categories.map((c) => ({ value: String(c.id), label: `${g.name} › ${c.name}` })),
  );

  return (
    <>
      <Toolbar even>
        <FilterField label="Trạng thái" size="select">
          <SearchSelect
            value={f.status}
            onChange={(v) => setF({ ...f, status: v })}
            options={[{ value: '', label: 'Trạng thái — Tất cả' }, ...REQUEST_STATUSES.map((s) => ({ value: s, label: REQUEST_STATUS_LABEL[s] }))]}
          />
        </FilterField>
        <FilterField label="Trạm xe" size="select">
          <SearchSelect
            value={f.stationId}
            onChange={(v) => setF({ ...f, stationId: v })}
            options={[{ value: '', label: 'Trạm — Tất cả' }, ...options.stations.map((s) => ({ value: String(s.id), label: s.name }))]}
          />
        </FilterField>
        <FilterField label="Hạng mục" size="select">
          <SearchSelect
            value={f.categoryId}
            onChange={(v) => setF({ ...f, categoryId: v })}
            options={[{ value: '', label: 'Hạng mục — Tất cả' }, ...categories]}
          />
        </FilterField>
        <FilterField label="Từ ngày" size="date">
          <DateInput value={f.from} max={f.to || undefined} onChange={(e) => setF({ ...f, from: e.target.value })} />
        </FilterField>
        <FilterField label="Đến ngày" size="date">
          <DateInput value={f.to} min={f.from || undefined} onChange={(e) => setF({ ...f, to: e.target.value })} />
        </FilterField>
      </Toolbar>

      <SectionBlock title="Yêu cầu chi" count={q.status === 'success' ? `${rows.length} yêu cầu` : undefined}>
        <table className={cx(ak.table, ak.fit)}>
          <thead>
            <tr>
              <th className={ak.colStt}>STT</th>
              <th className={ak.colCode}>Mã YC</th>
              <th className={ak.colDate}>Thời gian</th>
              <th className={ak.colName}>Người đề nghị</th>
              <th className={ak.colName}>Hạng mục chi</th>
              <th className={ak.colName}>Người nhận</th>
              <th className={ak.right}>Số tiền</th>
              <th className={ak.colText}>Lý do</th>
              <th className={ak.colStatus}>Trạng thái</th>
              <th className={ak.rowActions}>Thao tác</th>
              <th className={ak.colCheck}>
                <input
                  type="checkbox"
                  aria-label="Chọn tất cả yêu cầu chờ duyệt trong trang"
                  checked={allChecked}
                  disabled={!pendingInPage.length}
                  onChange={(e) => (e.target.checked ? sel.addMany : sel.removeMany)(pendingInPage.map((r) => r.id))}
                />
              </th>
            </tr>
          </thead>
          <tbody>
            <StateRows state={q} onRetry={q.reload} colSpan={11} count={rows.length} empty="Không có yêu cầu chi nào.">
              {paged.pageItems.map((r, i) => (
                <tr key={r.id} className={sel.selected.has(r.id) ? ak.selectedRow : undefined}>
                  <td className={ak.colStt}>{paged.start + i + 1}</td>
                  <td className={cx(ak.mono, ak.cellStrong, ak.colCode)}>{r.code}</td>
                  <td className={cx(ak.mono, ak.colDate)}>{formatDateTime(r.requestedAt)}</td>
                  <td className={ak.colName}>
                    {r.requesterName}
                    <div className={ak.cellSub}>{r.stationName}</div>
                  </td>
                  <td className={ak.colName}>
                    <div className={ak.cellStrong}>{r.categoryName}</div>
                    <div className={ak.cellSub}>{[r.groupName, r.plate].filter(Boolean).join(' · ')}</div>
                  </td>
                  <td className={ak.colName}>{r.payee}</td>
                  <td className={cx(ak.right, ak.cellStrong, ak.textRed)}>{money(r.amount)}</td>
                  <td className={ak.colText}>
                    {r.reason}
                    {r.status === 'REJECTED' && <div className={cx(ak.cellSub, ak.textRed)}>Từ chối: {r.rejectReason}</div>}
                    {r.status === 'CANCELLED' && <div className={ak.cellSub}>Đã hủy: {r.cancelReason}</div>}
                    {r.status === 'APPROVED' && <div className={ak.cellSub}>Phiếu chi {r.voucherCode}</div>}
                  </td>
                  <td className={ak.colStatus}>
                    <RequestStatusBadge status={r.status} />
                  </td>
                  <td className={ak.rowActions}>
                    {r.status === 'PENDING' ? (
                      <RowMenu
                        items={[
                          { label: 'Duyệt', onClick: () => setApproving([r]) },
                          { label: 'Từ chối', onClick: () => setRejecting(r) },
                          { label: 'Hủy yêu cầu', danger: true, onClick: () => setCancelling(r) },
                        ]}
                      />
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className={ak.colCheck}>
                    <input
                      type="checkbox"
                      aria-label={`Chọn ${r.code}`}
                      disabled={r.status !== 'PENDING'}
                      checked={sel.selected.has(r.id)}
                      onChange={(e) => sel.toggle(r.id, e.target.checked)}
                    />
                  </td>
                </tr>
              ))}
            </StateRows>
          </tbody>
        </table>
        <TableFooter page={paged.page} pageSize={paged.pageSize} total={paged.total} onPage={paged.setPage} onPageSize={paged.setPageSize} />
      </SectionBlock>
      <Note>Không sửa được nội dung yêu cầu: thấy sai thì từ chối kèm lý do để người nhập tạo lại. Bạn không duyệt được yêu cầu do chính mình nhập.</Note>

      {picked.length > 0 && (
        <BulkBar hint={`Đã chọn ${picked.length} yêu cầu`}>
          <button type="button" className={ak.btn} onClick={sel.clear}>
            Hủy
          </button>
          <button type="button" className={cx(ak.btn, ak.btnPrimary)} onClick={() => setApproving(picked)}>
            Duyệt các yêu cầu đã chọn
          </button>
        </BulkBar>
      )}
      {approving && (
        <ApproveModal
          items={approving}
          onClose={() => {
            setApproving(null);
            sel.clear();
          }}
          onDone={q.reload}
        />
      )}
      {rejecting && (
        <ReasonModal
          title="Từ chối yêu cầu"
          message={`Từ chối ${rejecting.code} (${formatMoney(rejecting.amount)})? Yêu cầu bị từ chối không sửa lại được.`}
          confirmLabel="Từ chối"
          onClose={() => setRejecting(null)}
          run={async (reason) => {
            await accountingApi.rejectRequest(rejecting.id, rejecting.revision, reason);
            showToast('Đã từ chối yêu cầu.');
            q.reload();
          }}
        />
      )}
      {cancelling && (
        <ReasonModal
          title="Hủy yêu cầu của người khác"
          message={`Hủy ${cancelling.code} của ${cancelling.requesterName}?`}
          confirmLabel="Hủy yêu cầu"
          onClose={() => setCancelling(null)}
          run={async (reason) => {
            await accountingApi.cancelRequest(cancelling.id, reason);
            showToast('Đã hủy yêu cầu.');
            q.reload();
          }}
        />
      )}
    </>
  );
}

/* ---------------- Phiếu chi (manage_chi_ledger) ---------------- */

function VoucherModal({
  options,
  groups,
  onClose,
  onSaved,
}: {
  options: typeof EMPTY_OPTIONS;
  groups: ExpenseGroup[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const action = useAction();
  const [form, setForm] = useState<VoucherInput>({
    stationId: options.defaultStationId != null ? String(options.defaultStationId) : '',
    categoryId: '',
    vehicleId: '',
    payee: '',
    amount: '',
    voucherDate: new Date().toLocaleDateString('sv-SE'),
    paymentMethod: 'Tiền mặt',
    note: '',
  });
  const [errors, setErrors] = useState<Errors<VoucherField>>({});
  const set = <K extends keyof VoucherInput>(key: K, value: VoucherInput[K]) => {
    setForm((x) => ({ ...x, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };
  const submit = async () => {
    const found = validateVoucher(form);
    setErrors(found);
    if (Object.keys(found).length)
      return focusFirstError(found, [
        ['stationId', 'exStation'],
        ['categoryId', 'exCategory'],
        ['payee', 'exPayee'],
        ['amount', 'exAmount'],
        ['voucherDate', 'vcDate'],
      ]);
    if (await action.run(() => accountingApi.createVoucher(form))) {
      showToast('Đã lập phiếu chi.');
      onSaved();
    }
  };
  return (
    <AdminModal
      title="Thêm phiếu chi"
      icon={EDIT_ICON}
      wide
      onClose={onClose}
      onSubmit={submit}
      submitLabel="Lập phiếu chi"
      cancelLabel="Hủy bỏ"
      pending={action.pending}
      error={action.error}
    >
      <ExpenseFields form={form} set={(k, v) => set(k, v)} errors={errors} options={options} groups={groups} />
      <div className={ak.fldRow}>
        <div className={ak.fld}>
          <label htmlFor="vcDate">
            Ngày chi <span className={ak.req}>*</span>
          </label>
          <DateInput
            id="vcDate"
            value={form.voucherDate}
            aria-invalid={errors.voucherDate ? true : undefined}
            onChange={(e) => set('voucherDate', e.target.value)}
          />
          {errors.voucherDate && <p className={ak.fieldError}>{errors.voucherDate}</p>}
        </div>
        <div className={ak.fld}>
          <label htmlFor="vcMethod">Hình thức chi</label>
          <SearchSelect id="vcMethod" value={form.paymentMethod} onChange={(v) => set('paymentMethod', v)} options={METHOD_OPTIONS} />
        </div>
      </div>
      <div className={ak.fld}>
        <label htmlFor="vcNote">Ghi chú</label>
        <input id="vcNote" value={form.note} onChange={(e) => set('note', e.target.value)} />
      </div>
      <div className={ak.fieldHint}>Phiếu chi không sửa được sau khi lập: nhập sai thì hủy phiếu rồi lập lại.</div>
    </AdminModal>
  );
}

function VouchersTab() {
  const [f, setF] = useState<VoucherFilters>({ status: '', from: '', to: '', stationId: '', categoryId: '' });
  const q = useQuery(accountingQueries.vouchers(f));
  const optionsQ = useQuery(accountingQueries.options());
  const groupsQ = useQuery(accountingQueries.groups());
  const options = dataOr(optionsQ, EMPTY_OPTIONS);
  const groups = dataOr(groupsQ, []);
  const rows = q.status === 'success' ? q.data : [];
  const paged = usePaged(rows, JSON.stringify(f));
  const total = rows.filter((v) => v.status === 'PAID').reduce((s, v) => s + v.amount, 0);
  const [adding, setAdding] = useState(false);
  const [voiding, setVoiding] = useState<ExpenseVoucher | null>(null);
  const ready = optionsQ.status === 'success' && groupsQ.status === 'success';
  const categories: SelectOption[] = groups.flatMap((g) => g.categories.map((c) => ({ value: String(c.id), label: `${g.name} › ${c.name}` })));

  return (
    <>
      <Toolbar even>
        <FilterField label="Trạng thái" size="select">
          <SearchSelect
            value={f.status}
            onChange={(v) => setF({ ...f, status: v })}
            options={[
              { value: '', label: 'Trạng thái — Tất cả' },
              { value: 'PAID', label: 'Đã chi' },
              { value: 'VOID', label: 'Đã hủy' },
            ]}
          />
        </FilterField>
        <FilterField label="Trạm xe" size="select">
          <SearchSelect
            value={f.stationId}
            onChange={(v) => setF({ ...f, stationId: v })}
            options={[{ value: '', label: 'Trạm — Tất cả' }, ...options.stations.map((s) => ({ value: String(s.id), label: s.name }))]}
          />
        </FilterField>
        <FilterField label="Hạng mục" size="select">
          <SearchSelect
            value={f.categoryId}
            onChange={(v) => setF({ ...f, categoryId: v })}
            options={[{ value: '', label: 'Hạng mục — Tất cả' }, ...categories]}
          />
        </FilterField>
        <FilterField label="Từ ngày" size="date">
          <DateInput value={f.from} max={f.to || undefined} onChange={(e) => setF({ ...f, from: e.target.value })} />
        </FilterField>
        <FilterField label="Đến ngày" size="date">
          <DateInput value={f.to} min={f.from || undefined} onChange={(e) => setF({ ...f, to: e.target.value })} />
        </FilterField>
        <ToolbarActions>
          <button
            type="button"
            className={cx(ak.btn, ak.btnPrimary)}
            onClick={() => (ready ? setAdding(true) : showToast('Chưa tải xong danh sách trạm / hạng mục.', 'warning'))}
          >
            + Thêm phiếu chi
          </button>
        </ToolbarActions>
      </Toolbar>

      <SectionBlock title="Sổ phiếu chi" count={q.status === 'success' ? `${rows.length} phiếu · đã chi ${formatMoney(total)}` : undefined}>
        <table className={cx(ak.table, ak.fit)}>
          <thead>
            <tr>
              <th className={ak.colStt}>STT</th>
              <th className={ak.colCode}>Mã phiếu</th>
              <th className={ak.colDate}>Ngày chi</th>
              <th className={ak.colName}>Hạng mục chi</th>
              <th className={ak.colName}>Người nhận</th>
              <th className={ak.right}>Số tiền</th>
              <th className={ak.colStatus}>Hình thức</th>
              <th className={ak.colStatus}>Trạng thái</th>
              <th className={ak.rowActions}>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            <StateRows state={q} onRetry={q.reload} colSpan={9} count={rows.length} empty="Chưa có phiếu chi nào.">
              {paged.pageItems.map((v, i) => (
                <tr key={v.id} style={v.status === 'VOID' ? { opacity: 0.6 } : undefined}>
                  <td className={ak.colStt}>{paged.start + i + 1}</td>
                  <td className={cx(ak.mono, ak.cellStrong, ak.colCode)}>
                    {v.code}
                    <div className={ak.cellSub}>{v.source === 'REQUEST' ? v.requestCode : 'Lập trực tiếp'}</div>
                  </td>
                  <td className={cx(ak.mono, ak.colDate)}>{formatDate(v.voucherDate)}</td>
                  <td className={ak.colName}>
                    <div className={ak.cellStrong}>{v.categoryName}</div>
                    <div className={ak.cellSub}>{[v.groupName, v.stationName, v.plate].filter(Boolean).join(' · ')}</div>
                  </td>
                  <td className={ak.colName}>
                    {v.payee}
                    {v.note && <div className={ak.cellSub}>{v.note}</div>}
                  </td>
                  <td className={cx(ak.right, ak.cellStrong, ak.textRed)} style={v.status === 'VOID' ? { textDecoration: 'line-through' } : undefined}>
                    {money(v.amount)}
                  </td>
                  <td className={ak.colStatus}>{v.paymentMethod || '—'}</td>
                  <td className={ak.colStatus}>
                    <StatusBadge tone={v.status === 'PAID' ? 'on' : 'off'}>{v.status === 'PAID' ? 'Đã chi' : 'Đã hủy'}</StatusBadge>
                    {v.status === 'VOID' && <div className={ak.cellSub}>{v.voidReason}</div>}
                  </td>
                  <td className={ak.rowActions}>
                    {v.status === 'PAID' ? <RowMenu items={[{ label: 'Hủy phiếu', danger: true, onClick: () => setVoiding(v) }]} /> : '—'}
                  </td>
                </tr>
              ))}
            </StateRows>
          </tbody>
        </table>
        <TableFooter page={paged.page} pageSize={paged.pageSize} total={paged.total} onPage={paged.setPage} onPageSize={paged.setPageSize} />
      </SectionBlock>

      {adding && (
        <VoucherModal
          options={options}
          groups={groups}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            q.reload();
          }}
        />
      )}
      {voiding && (
        <ReasonModal
          title="Hủy phiếu chi"
          message={`Hủy phiếu ${voiding.code} (${formatMoney(voiding.amount)})? Phiếu được giữ lại trong sổ nhưng không tính vào báo cáo.`}
          confirmLabel="Hủy phiếu"
          onClose={() => setVoiding(null)}
          run={async (reason) => {
            await accountingApi.voidVoucher(voiding.id, reason);
            showToast('Đã hủy phiếu chi.');
            q.reload();
          }}
        />
      )}
    </>
  );
}

/* ---------------- Danh mục chi (manage_chi_categories) ---------------- */

interface NameTarget {
  kind: 'group' | 'category';
  id: number | null;
  groupId: number;
  name: string;
  isActive: boolean;
}

function NameModal({ target, groups, onClose, onSaved }: { target: NameTarget; groups: ExpenseGroup[]; onClose: () => void; onSaved: () => void }) {
  const action = useAction();
  const [groupId, setGroupId] = useState(target.groupId ? String(target.groupId) : '');
  const [groupInvalid, setGroupInvalid] = useState(false);
  const pickGroup = target.kind === 'category' && target.id == null;
  const [name, setName] = useState(target.name);
  const [active, setActive] = useState(target.isActive);
  const [invalid, setInvalid] = useState(false);
  const noun = target.kind === 'group' ? 'nhóm chi' : 'hạng mục chi';
  const submit = async () => {
    if (!name.trim()) return setInvalid(true);
    if (pickGroup && !groupId) return setGroupInvalid(true);
    const save = () => {
      if (target.kind === 'group') return target.id == null ? accountingApi.createGroup(name) : accountingApi.updateGroup(target.id, name, active);
      return target.id == null ? accountingApi.createCategory(Number(groupId), name) : accountingApi.updateCategory(target.id, name, active);
    };
    if (await action.run(save)) {
      showToast(`Đã lưu ${noun}.`);
      onSaved();
    }
  };
  return (
    <AdminModal
      title={`${target.id == null ? 'Thêm' : 'Sửa'} ${noun}`}
      icon={EDIT_ICON}
      onClose={onClose}
      onSubmit={submit}
      cancelLabel="Hủy bỏ"
      pending={action.pending}
      error={action.error}
    >
      {pickGroup && (
        <div className={ak.fld}>
          <label htmlFor="nmGroup">
            Nhóm chi <span className={ak.req}>*</span>
          </label>
          <SearchSelect
            id="nmGroup"
            value={groupId}
            onChange={(v) => (setGroupId(v), setGroupInvalid(false))}
            invalid={groupInvalid}
            options={[{ value: '', label: '— Chọn nhóm chi —' }, ...groups.filter((g) => g.isActive).map((g) => ({ value: String(g.id), label: g.name }))]}
          />
          {groupInvalid && <p className={ak.fieldError}>Vui lòng chọn nhóm chi.</p>}
        </div>
      )}
      <div className={ak.fld}>
        <label htmlFor="nmName">
          Tên {noun} <span className={ak.req}>*</span>
        </label>
        <input id="nmName" value={name} aria-invalid={invalid ? true : undefined} onChange={(e) => (setName(e.target.value), setInvalid(false))} autoFocus />
        {invalid && <p className={ak.fieldError}>Vui lòng nhập tên.</p>}
      </div>
      {target.id != null && (
        <label className={ak.checkLabel}>
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Đang sử dụng
        </label>
      )}
      <div className={ak.fieldHint}>Không xóa được nhóm / hạng mục đã có yêu cầu hoặc phiếu dùng — hãy bỏ chọn “Đang sử dụng” để ẩn khỏi ô chọn.</div>
    </AdminModal>
  );
}

function CategoriesTab() {
  const q = useQuery(accountingQueries.groups());
  const groups = q.status === 'success' ? q.data : [];
  const [target, setTarget] = useState<NameTarget | null>(null);
  const flat = groups.flatMap((g) => g.categories.map((c) => ({ g, c })));
  const edit = (t: NameTarget) => setTarget(t);

  return (
    <>
      <Toolbar>
        <ToolbarActions>
          <button type="button" className={cx(ak.btn, ak.btnPrimary)} onClick={() => edit({ kind: 'group', id: null, groupId: 0, name: '', isActive: true })}>
            + Thêm nhóm chi
          </button>
          <button
            type="button"
            className={cx(ak.btn, ak.btnPrimary)}
            disabled={!groups.some((g) => g.isActive)}
            onClick={() => edit({ kind: 'category', id: null, groupId: 0, name: '', isActive: true })}
          >
            + Thêm hạng mục chi
          </button>
        </ToolbarActions>
      </Toolbar>
      <SectionBlock title="Nhóm chi" count={q.status === 'success' ? `${groups.length} nhóm` : undefined}>
        <table className={ak.table}>
          <thead>
            <tr>
              <th className={ak.colStt}>STT</th>
              <th className={ak.colName}>Tên nhóm chi</th>
              <th className={ak.colNumber}>Số hạng mục</th>
              <th className={ak.colStatus}>Trạng thái</th>
              <th className={ak.rowActions}>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            <StateRows state={q} onRetry={q.reload} colSpan={5} count={groups.length} empty="Chưa có nhóm chi nào.">
              {groups.map((g, i) => (
                <tr key={g.id}>
                  <td className={ak.colStt}>{i + 1}</td>
                  <td className={cx(ak.cellStrong, ak.colName)}>{g.name}</td>
                  <td className={cx(ak.num, ak.colNumber)}>{g.categories.length}</td>
                  <td className={ak.colStatus}>
                    <StatusBadge tone={g.isActive ? 'on' : 'off'}>{g.isActive ? 'Đang dùng' : 'Đã tắt'}</StatusBadge>
                  </td>
                  <td className={ak.rowActions}>
                    <RowMenu
                      items={[
                        { label: 'Sửa nhóm', onClick: () => edit({ kind: 'group', id: g.id, groupId: g.id, name: g.name, isActive: g.isActive }) },
                        { label: 'Thêm hạng mục', onClick: () => edit({ kind: 'category', id: null, groupId: g.id, name: '', isActive: true }) },
                      ]}
                    />
                  </td>
                </tr>
              ))}
            </StateRows>
          </tbody>
        </table>
      </SectionBlock>
      <SectionBlock title="Hạng mục chi" count={q.status === 'success' ? `${flat.length} hạng mục` : undefined}>
        <table className={ak.table}>
          <thead>
            <tr>
              <th className={ak.colStt}>STT</th>
              <th className={ak.colName}>Nhóm chi</th>
              <th className={ak.colName}>Hạng mục chi</th>
              <th className={ak.colStatus}>Trạng thái</th>
              <th className={ak.rowActions}>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            <StateRows state={q} onRetry={q.reload} colSpan={5} count={flat.length} empty="Chưa có hạng mục chi nào.">
              {flat.map(({ g, c }, i) => (
                <tr key={c.id}>
                  <td className={ak.colStt}>{i + 1}</td>
                  <td className={ak.colName}>{g.name}</td>
                  <td className={cx(ak.cellStrong, ak.colName)}>{c.name}</td>
                  <td className={ak.colStatus}>
                    <StatusBadge tone={c.isActive ? 'on' : 'off'}>{c.isActive ? 'Đang dùng' : 'Đã tắt'}</StatusBadge>
                  </td>
                  <td className={ak.rowActions}>
                    <RowMenu
                      items={[{ label: 'Sửa', onClick: () => edit({ kind: 'category', id: c.id, groupId: g.id, name: c.name, isActive: c.isActive }) }]}
                    />
                  </td>
                </tr>
              ))}
            </StateRows>
          </tbody>
        </table>
      </SectionBlock>
      {target && (
        <NameModal
          target={target}
          groups={groups}
          onClose={() => setTarget(null)}
          onSaved={() => {
            setTarget(null);
            q.reload();
          }}
        />
      )}
    </>
  );
}

/**
 * Kế toán > Chi phí (CHI) — gộp 3 khối, mỗi khối hiện THEO TỪNG KHÓA (Plan/ERD_KeToan K15 c): Yêu cầu chờ duyệt (approve_expense_request),
 * Phiếu chi (manage_chi_ledger), Danh mục chi (manage_chi_categories). Bố cục như renderAccountingChiView() của source cũ.
 */
export function ExpensesPage() {
  const canApprove = usePermission('approve_expense_request');
  const canLedger = usePermission('manage_chi_ledger');
  const canCategories = usePermission('manage_chi_categories');
  const tabs = (
    [
      canApprove && { key: 'pending', label: 'Yêu cầu chờ duyệt' },
      canLedger && { key: 'vouchers', label: 'Phiếu chi' },
      canCategories && { key: 'categories', label: 'Nhóm & hạng mục chi' },
    ] as Array<{ key: Tab; label: string } | false>
  ).filter((t): t is { key: Tab; label: string } => !!t);
  const [picked, setPicked] = useState<Tab | null>(null);
  const tab = tabs.find((t) => t.key === picked)?.key ?? tabs[0]?.key;
  if (!tab) return <Note>Bạn chưa được cấp khóa quyền nào của trang Chi phí.</Note>;
  return (
    <>
      <SubTabs tabs={tabs} value={tab} onChange={setPicked} />
      {tab === 'pending' && <PendingTab key="pending" />}
      {tab === 'vouchers' && <VouchersTab key="vouchers" />}
      {tab === 'categories' && <CategoriesTab key="categories" />}
    </>
  );
}
