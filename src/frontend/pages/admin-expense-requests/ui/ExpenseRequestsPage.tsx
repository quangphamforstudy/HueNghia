import { useState } from 'react';
import {
  accountingApi,
  EMPTY_OPTIONS,
  ExpenseFields,
  REQUEST_STATUS_LABEL,
  REQUEST_STATUSES,
  RequestStatusBadge,
  validateRequest,
  accountingQueries,
} from '@/entities/accounting';
import type { AccountingOptions, Errors, ExpenseGroup, ExpenseRequest, RequestField, RequestFilters, RequestInput } from '@/entities/accounting';
import { dataOr, useAction, useQuery } from '@/shared/api';
import { formatDateTime, formatMoney, usePaged } from '@/shared/lib';
import {
  AdminModal,
  ak,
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
  TableFooter,
  Toolbar,
  ToolbarActions,
  DateInput,
} from '@/shared/ui';
import type { SelectOption } from '@/shared/ui';

const NO_FILTER: RequestFilters = { status: '', from: '', to: '', stationId: '', categoryId: '' };

function RequestModal({
  request,
  options,
  groups,
  onClose,
  onSaved,
}: {
  request: ExpenseRequest | null;
  options: AccountingOptions;
  groups: ExpenseGroup[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const action = useAction();
  const [form, setForm] = useState<RequestInput>({
    stationId: request ? String(request.stationId) : options.defaultStationId != null ? String(options.defaultStationId) : '',
    categoryId: request ? String(request.categoryId) : '',
    vehicleId: request?.vehicleId != null ? String(request.vehicleId) : '',
    payee: request?.payee ?? '',
    amount: request ? String(request.amount) : '',
    reason: request?.reason ?? '',
  });
  const [errors, setErrors] = useState<Errors<RequestField>>({});
  const set = <K extends keyof RequestInput>(key: K, value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const submit = async () => {
    const found = validateRequest(form);
    setErrors(found);
    if (Object.keys(found).length)
      return focusFirstError(found, [
        ['stationId', 'exStation'],
        ['categoryId', 'exCategory'],
        ['payee', 'exPayee'],
        ['amount', 'exAmount'],
        ['reason', 'rqReason'],
      ]);
    const save = () => (request ? accountingApi.updateRequest(request.id, form, request.revision) : accountingApi.createRequest(form));
    if (await action.run(save)) {
      showToast(request ? 'Đã lưu yêu cầu chi.' : 'Đã gửi yêu cầu chi.');
      onSaved();
    }
  };

  return (
    <AdminModal
      title={request ? `Sửa yêu cầu ${request.code}` : 'Tạo yêu cầu chi'}
      icon={EDIT_ICON}
      wide
      onClose={onClose}
      onSubmit={submit}
      submitLabel={request ? 'Lưu thay đổi' : 'Gửi yêu cầu'}
      cancelLabel="Hủy bỏ"
      pending={action.pending}
      error={action.error}
    >
      <ExpenseFields form={form} set={set} errors={errors} options={options} groups={groups} />
      <div className={ak.fld}>
        <label htmlFor="rqReason">
          Lý do đề nghị <span className={ak.req}>*</span>
        </label>
        <textarea id="rqReason" rows={3} value={form.reason} aria-invalid={errors.reason ? true : undefined} onChange={(e) => set('reason', e.target.value)} />
        {errors.reason && <p className={ak.fieldError}>{errors.reason}</p>}
      </div>
      <div className={ak.fieldHint}>Đây là khoản chi của công ty, bạn đứng tên đề nghị. Yêu cầu bị từ chối thì không sửa lại — hãy tạo yêu cầu mới.</div>
    </AdminModal>
  );
}

/**
 * Kế toán > Tạo yêu cầu chi — người NHẬP chỉ thấy và sửa / hủy yêu cầu CỦA MÌNH khi còn chờ duyệt; không có nút Duyệt (Plan/ERD_KeToan K4).
 * Bố cục như renderAccountingExpenseRequestsView() (admin-accounting.js) của source cũ.
 */
export function ExpenseRequestsPage() {
  const [f, setF] = useState<RequestFilters>(NO_FILTER);
  const q = useQuery(accountingQueries.requests('mine', f));
  const optionsQ = useQuery(accountingQueries.options());
  const groupsQ = useQuery(accountingQueries.groups());
  const options = dataOr(optionsQ, EMPTY_OPTIONS);
  const groups = dataOr(groupsQ, []);
  const rows = q.status === 'success' ? q.data : [];
  const paged = usePaged(rows, JSON.stringify(f));
  const [editing, setEditing] = useState<ExpenseRequest | null | undefined>(undefined);
  const [cancelling, setCancelling] = useState<ExpenseRequest | null>(null);

  const ready = optionsQ.status === 'success' && groupsQ.status === 'success';
  const open = (r: ExpenseRequest | null) =>
    ready ? setEditing(r) : showToast('Chưa tải xong danh sách trạm / hạng mục — vui lòng đợi hoặc tải lại trang.', 'warning');

  const statusOptions: SelectOption[] = [
    { value: '', label: 'Trạng thái — Tất cả' },
    ...REQUEST_STATUSES.map((s) => ({ value: s, label: REQUEST_STATUS_LABEL[s] })),
  ];
  const stationOptions: SelectOption[] = [{ value: '', label: 'Trạm — Tất cả' }, ...options.stations.map((s) => ({ value: String(s.id), label: s.name }))];

  return (
    <>
      <Toolbar even>
        <FilterField label="Trạng thái" size="select">
          <SearchSelect value={f.status} onChange={(v) => setF({ ...f, status: v })} options={statusOptions} />
        </FilterField>
        <FilterField label="Trạm xe" size="select">
          <SearchSelect value={f.stationId} onChange={(v) => setF({ ...f, stationId: v })} options={stationOptions} />
        </FilterField>
        <FilterField label="Từ ngày" size="date">
          <DateInput value={f.from} max={f.to || undefined} onChange={(e) => setF({ ...f, from: e.target.value })} />
        </FilterField>
        <FilterField label="Đến ngày" size="date">
          <DateInput value={f.to} min={f.from || undefined} onChange={(e) => setF({ ...f, to: e.target.value })} />
        </FilterField>
        <ToolbarActions>
          <button type="button" className={ak.btn} onClick={() => setF(NO_FILTER)}>
            Đặt lại
          </button>
          <button type="button" className={cx(ak.btn, ak.btnPrimary)} onClick={() => open(null)}>
            + Tạo yêu cầu chi
          </button>
        </ToolbarActions>
      </Toolbar>

      <SectionBlock title="Yêu cầu chi của tôi" count={q.status === 'success' ? `${rows.length} yêu cầu` : undefined}>
        <table className={cx(ak.table, ak.fit)}>
          <thead>
            <tr>
              <th className={ak.colStt}>STT</th>
              <th className={ak.colCode}>Mã YC</th>
              <th className={ak.colDate}>Thời gian</th>
              <th className={ak.colName}>Trạm</th>
              <th className={ak.colName}>Hạng mục chi</th>
              <th className={ak.colName}>Người nhận</th>
              <th className={ak.right}>Số tiền</th>
              <th className={ak.colText}>Lý do</th>
              <th className={ak.colStatus}>Trạng thái</th>
              <th className={ak.rowActions}>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            <StateRows state={q} onRetry={q.reload} colSpan={10} count={rows.length} empty="Bạn chưa có yêu cầu chi nào.">
              {paged.pageItems.map((r, i) => (
                <tr key={r.id}>
                  <td className={ak.colStt}>{paged.start + i + 1}</td>
                  <td className={cx(ak.mono, ak.cellStrong, ak.colCode)}>{r.code}</td>
                  <td className={cx(ak.mono, ak.colDate)}>{formatDateTime(r.requestedAt)}</td>
                  <td className={ak.colName}>{r.stationName || '—'}</td>
                  <td className={ak.colName}>
                    <div className={ak.cellStrong}>{r.categoryName}</div>
                    <div className={ak.cellSub}>{[r.groupName, r.plate].filter(Boolean).join(' · ')}</div>
                  </td>
                  <td className={ak.colName}>{r.payee}</td>
                  <td className={cx(ak.right, ak.nowrap, ak.cellStrong, ak.textRed)}>{formatMoney(r.amount)}</td>
                  <td className={ak.colText}>
                    {r.reason}
                    {r.status === 'REJECTED' && <div className={cx(ak.cellSub, ak.textRed)}>Từ chối: {r.rejectReason || '—'}</div>}
                    {r.status === 'CANCELLED' && <div className={ak.cellSub}>Đã hủy: {r.cancelReason || '—'}</div>}
                  </td>
                  <td className={ak.colStatus}>
                    <RequestStatusBadge status={r.status} />
                  </td>
                  <td className={ak.rowActions}>
                    {r.status === 'PENDING' ? (
                      <RowMenu
                        items={[
                          { label: 'Sửa', onClick: () => open(r) },
                          { label: 'Hủy yêu cầu', danger: true, onClick: () => setCancelling(r) },
                        ]}
                      />
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))}
            </StateRows>
          </tbody>
        </table>
        <TableFooter page={paged.page} pageSize={paged.pageSize} total={paged.total} onPage={paged.setPage} onPageSize={paged.setPageSize} />
      </SectionBlock>
      <Note>Chỉ sửa hoặc hủy được yêu cầu còn chờ duyệt. Người duyệt phải khác người nhập yêu cầu.</Note>

      {editing !== undefined && (
        <RequestModal
          request={editing}
          options={options}
          groups={groups}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            q.reload();
          }}
        />
      )}
      {cancelling && (
        <ReasonModal
          title="Hủy yêu cầu chi"
          message={`Hủy yêu cầu ${cancelling.code} (${formatMoney(cancelling.amount)})?`}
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
