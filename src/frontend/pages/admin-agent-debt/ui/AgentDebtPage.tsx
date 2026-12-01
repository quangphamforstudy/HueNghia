import { useState } from 'react';
import { agentApi, debtStatusLabel, PAY_METHODS, validateAdjustment, validatePayment, agentQueries } from '@/entities/agent';
import type { AgentDebt, DebtDetail, PayMethod } from '@/entities/agent';
import { isRootAdmin, useSession } from '@/entities/session';
import { useAction, useQuery } from '@/shared/api';
import { dongToThousandText, formatDate, formatDateTime, formatMoney, usePaged } from '@/shared/lib';
import {
  AdminModal,
  ak,
  ConfirmModal,
  cx,
  EDIT_ICON,
  FieldError,
  FilterField,
  FormSection,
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
  ThousandField,
} from '@/shared/ui';
import type { ConfirmRequest } from '@/shared/ui';

const STATUS_OPTIONS = [
  { value: '', label: 'Trạng thái — Tất cả' },
  { value: 'open', label: 'Còn nợ' },
  { value: 'settled', label: 'Đã hoàn tất' },
  { value: 'cancelled', label: 'Đã hủy' },
];
const BADGE: Record<string, string> = { 'Còn nợ': ak.badgeRed, 'Đã nộp một phần': ak.badgeBlue, 'Đã hoàn tất': ak.badgeOn, 'Đã hủy': ak.badgeOff };

const DebtBadge = ({ d }: { d: AgentDebt }) => {
  const label = debtStatusLabel(d);
  return <span className={cx(ak.badge, BADGE[label])}>{label}</span>;
};

const money = (n: number) => <span className={ak.nowrap}>{formatMoney(n)}</span>;

/* ---------------- Tạo công nợ từ kỳ đã chốt ---------------- */

function CreatableModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const q = useQuery(agentQueries.creatable());
  const action = useAction();
  const rows = q.status === 'success' ? q.data : [];
  const create = async (summaryId: number) => {
    if (await action.run(() => agentApi.createDebtFromSummary(summaryId))) {
      showToast('Đã tạo công nợ.');
      onCreated();
      q.reload();
    }
  };
  return (
    <AdminModal title="Tạo công nợ từ kỳ đã chốt" icon={EDIT_ICON} xwide onClose={onClose} pending={action.pending} error={action.error}>
      <div className={ak.tableWrap}>
        <table className={ak.table}>
          <thead>
            <tr>
              <th className={ak.colName}>Kỳ</th>
              <th className={ak.colName}>Đại lý</th>
              <th className={ak.right}>Doanh thu</th>
              <th className={ak.right}>Hoa hồng</th>
              <th className={ak.right}>Đại lý phải nộp</th>
              <th className={ak.rowActions}>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            <StateRows state={q} onRetry={q.reload} colSpan={6} count={rows.length} empty="Không còn dòng tổng hợp nào cần tạo công nợ.">
              {rows.map((r) => (
                <tr key={r.summaryId}>
                  <td className={ak.colName}>{r.periodName}</td>
                  <td className={cx(ak.cellStrong, ak.colName)}>{r.agentName}</td>
                  <td className={ak.right}>{money(r.revenueAmount)}</td>
                  <td className={ak.right}>{money(r.commissionAmount)}</td>
                  <td className={cx(ak.right, ak.cellStrong, ak.textRed)}>{money(r.revenueAmount - r.commissionAmount)}</td>
                  <td className={ak.rowActions}>
                    <button type="button" className={cx(ak.btn, ak.btnSm, ak.btnPrimary)} disabled={action.pending} onClick={() => create(r.summaryId)}>
                      Tạo công nợ
                    </button>
                  </td>
                </tr>
              ))}
            </StateRows>
          </tbody>
        </table>
      </div>
      <div className={ak.fieldHint}>Số phải nộp = doanh thu − hoa hồng, không sửa tay. Cần chỉnh sau khi tạo thì admin gốc ghi điều chỉnh.</div>
    </AdminModal>
  );
}

/* ---------------- Khoản nhập tay ---------------- */

function ManualModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const agents = useQuery(agentQueries.agents());
  const action = useAction();
  const [agentId, setAgentId] = useState('');
  const [category, setCategory] = useState('');
  const [amount, setAmount] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState<Partial<Record<'agent' | 'category' | 'amount', string>>>({});
  const options = [
    { value: '', label: '— Chọn đại lý —' },
    ...(agents.status === 'success' ? agents.data : []).map((a) => ({ value: String(a.id), label: a.isActive ? a.name : `${a.name} (đã ngừng)` })),
  ];

  const submit = async () => {
    const n = Number(amount);
    const found: typeof err = {};
    if (!agentId) found.agent = 'Chọn đại lý.';
    if (!category.trim()) found.category = 'Nhập hạng mục.';
    if (!Number.isInteger(n) || n <= 0) found.amount = 'Số phải nộp phải là số nguyên lớn hơn 0.';
    setErr(found);
    if (Object.keys(found).length) return;
    if (await action.run(() => agentApi.createManualDebt({ agentId: Number(agentId), category, amountDue: n, dueDate, note }))) {
      showToast('Đã tạo khoản nợ.');
      onSaved();
    }
  };
  return (
    <AdminModal
      title="Khoản nợ nhập tay"
      icon={EDIT_ICON}
      wide
      onClose={onClose}
      onSubmit={submit}
      submitLabel="Tạo khoản nợ"
      cancelLabel="Hủy bỏ"
      pending={action.pending}
      error={action.error}
    >
      <div className={ak.fld}>
        <label htmlFor="dbAgent">
          Đại lý <span className={ak.req}>*</span>
        </label>
        <SearchSelect id="dbAgent" value={agentId} onChange={setAgentId} options={options} invalid={!!err.agent} />
        <FieldError id="dbAgent" error={err.agent} />
      </div>
      <div className={ak.fldRow}>
        <div className={ak.fld}>
          <label htmlFor="dbCat">
            Hạng mục <span className={ak.req}>*</span>
          </label>
          <input
            id="dbCat"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            placeholder="VD: Vé đặt bán hộ"
            aria-invalid={err.category ? true : undefined}
          />
          <FieldError id="dbCat" error={err.category} />
        </div>
        <div className={ak.fld}>
          <label htmlFor="dbAmt">
            Số phải nộp <span className={ak.req}>*</span>
          </label>
          <ThousandField id="dbAmt" value={amount} onChange={setAmount} aria-invalid={err.amount ? true : undefined} />
          <FieldError id="dbAmt" error={err.amount} />
        </div>
      </div>
      <div className={ak.fldRow}>
        <div className={ak.fld}>
          <label htmlFor="dbDue">Hạn nộp</label>
          <DateInput id="dbDue" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
        </div>
        <div className={ak.fld}>
          <label htmlFor="dbNote">Ghi chú</label>
          <input id="dbNote" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      </div>
    </AdminModal>
  );
}

/* ---------------- Chi tiết khoản nợ: nộp tiền, hủy dòng nộp, điều chỉnh ---------------- */

type Sub = null | 'pay' | 'adjust';

function DebtModal({ debtId, onClose, onChanged }: { debtId: number; onClose: () => void; onChanged: () => void }) {
  const session = useSession();
  const root = !!session && isRootAdmin(session);
  const q = useQuery(agentQueries.debt(debtId));
  const action = useAction();
  const [sub, setSub] = useState<Sub>(null);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PayMethod>('Tiền mặt');
  const [reference, setReference] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [voiding, setVoiding] = useState<number | null>(null);
  const d: DebtDetail | null = q.status === 'success' ? q.data : null;

  const done = (msg: string) => {
    showToast(msg);
    setSub(null);
    setAmount('');
    setReference('');
    setText('');
    setError(undefined);
    q.reload();
    onChanged();
  };
  const open = (s: Sub) => {
    setSub(s);
    setAmount('');
    setText('');
    setError(undefined);
  };
  const savePayment = async () => {
    if (!d) return;
    const n = Number(amount);
    const e = validatePayment(n, d.remainingAmount);
    setError(e.amount);
    if (e.amount) return;
    if (await action.run(() => agentApi.addPayment(d.id, { amount: n, method, reference, note: text }))) done('Đã xác nhận nhận tiền.');
  };
  const saveAdjust = async () => {
    if (!d) return;
    const n = Number(amount);
    const e = validateAdjustment(n, text, d.dueNow, d.paidAmount);
    setError(e.amount ?? e.reason);
    if (e.amount || e.reason) return;
    if (await action.run(() => agentApi.addAdjustment(d.id, n, text))) done('Đã ghi điều chỉnh.');
  };
  const locked = !d || d.status === 'cancelled';
  return (
    <AdminModal
      title={d ? `Công nợ ${d.agentName}` : 'Công nợ đại lý'}
      icon={EDIT_ICON}
      xwide
      onClose={onClose}
      pending={action.pending}
      error={q.status === 'error' ? q.message : action.error}
    >
      {d && (
        <>
          <FormSection>Thông tin khoản nợ</FormSection>
          <div className={ak.fldRow}>
            <div className={ak.fld}>
              <label>Hạng mục</label>
              <div className={ak.cellStrong}>
                {d.category || '—'}
                {d.periodName && <span className={ak.cellSub}> · {d.periodName}</span>}
              </div>
            </div>
            <div className={ak.fld}>
              <label>Hạn nộp</label>
              <div className={ak.cellStrong}>{formatDate(d.dueDate)}</div>
            </div>
            <div className={ak.fld}>
              <label>Trạng thái</label>
              <div>
                <DebtBadge d={d} />
              </div>
            </div>
          </div>
          <div className={ak.fldRow}>
            <div className={ak.fld}>
              <label>Số gốc</label>
              <div className={ak.cellStrong}>{money(d.amountDue)}</div>
            </div>
            <div className={ak.fld}>
              <label>Điều chỉnh</label>
              <div className={ak.cellStrong}>{money(d.adjustedAmount)}</div>
            </div>
            <div className={ak.fld}>
              <label>Phải nộp</label>
              <div className={ak.cellStrong}>{money(d.dueNow)}</div>
            </div>
            <div className={ak.fld}>
              <label>Đã nhận</label>
              <div className={ak.cellStrong}>{money(d.paidAmount)}</div>
            </div>
            <div className={ak.fld}>
              <label>Còn lại</label>
              <div className={cx(ak.cellStrong, ak.textRed)}>{money(d.remainingAmount)}</div>
            </div>
          </div>

          <FormSection spaced>Các lần đã nhận tiền</FormSection>
          <div className={ak.tableWrap}>
            <table className={ak.table}>
              <thead>
                <tr>
                  <th className={ak.colDate}>Thời gian</th>
                  <th className={ak.right}>Số tiền</th>
                  <th className={ak.colStatus}>Hình thức</th>
                  <th className={ak.colText}>Ghi chú</th>
                  <th className={ak.colName}>Người ghi</th>
                  <th className={ak.rowActions} />
                </tr>
              </thead>
              <tbody>
                {d.payments.length ? (
                  d.payments.map((p) => (
                    <tr key={p.id} style={p.voidedAt ? { opacity: 0.55 } : undefined}>
                      <td className={cx(ak.mono, ak.colDate)}>{formatDateTime(p.paidAt)}</td>
                      <td className={cx(ak.right, ak.cellStrong)} style={p.voidedAt ? { textDecoration: 'line-through' } : undefined}>
                        {money(p.amount)}
                      </td>
                      <td className={ak.colStatus}>{p.method}</td>
                      <td className={ak.colText}>
                        {[p.reference && `Mã GD ${p.reference}`, p.note, p.voidedAt && `Đã hủy: ${p.voidReason || '—'}`].filter(Boolean).join(' · ') || '—'}
                      </td>
                      <td className={ak.colName}>{p.createdByName || '—'}</td>
                      <td className={ak.rowActions}>
                        {!p.voidedAt && !locked && (
                          <button type="button" className={cx(ak.btn, ak.btnSm)} onClick={() => setVoiding(p.id)}>
                            Hủy dòng
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={6} className={ak.emptyState}>
                      Chưa nhận khoản tiền nào.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {d.adjustments.length > 0 && (
            <>
              <FormSection spaced>Điều chỉnh số phải nộp</FormSection>
              <div className={ak.tableWrap}>
                <table className={ak.table}>
                  <thead>
                    <tr>
                      <th className={ak.colDate}>Thời gian</th>
                      <th className={ak.right}>Số điều chỉnh</th>
                      <th className={ak.colText}>Lý do</th>
                      <th className={ak.colName}>Người ghi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.adjustments.map((a) => (
                      <tr key={a.id}>
                        <td className={cx(ak.mono, ak.colDate)}>{formatDateTime(a.createdAt)}</td>
                        <td
                          className={cx(ak.right, ak.cellStrong, a.amount > 0 && ak.textRed)}
                        >{`${a.amount > 0 ? '+' : ''}${a.amount.toLocaleString('vi-VN')}đ`}</td>
                        <td className={ak.colText}>{a.reason}</td>
                        <td className={ak.colName}>{a.createdByName || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {sub === 'pay' && (
            <>
              <FormSection spaced>Xác nhận đã nhận tiền</FormSection>
              <div className={ak.fldRow}>
                <div className={ak.fld}>
                  <label htmlFor="dpAmt">Số tiền</label>
                  <ThousandField id="dpAmt" value={amount} onChange={setAmount} placeholder={`Tối đa ${dongToThousandText(d.remainingAmount)}`} autoFocus />
                </div>
                <div className={ak.fld}>
                  <label htmlFor="dpMethod">Hình thức</label>
                  <SearchSelect id="dpMethod" value={method} onChange={setMethod} options={PAY_METHODS.map((m) => ({ value: m, label: m }))} />
                </div>
                <div className={ak.fld}>
                  <label htmlFor="dpRef">Mã giao dịch</label>
                  <input id="dpRef" value={reference} onChange={(e) => setReference(e.target.value)} />
                </div>
              </div>
              <div className={ak.fld}>
                <label htmlFor="dpNote">Ghi chú</label>
                <input id="dpNote" value={text} onChange={(e) => setText(e.target.value)} />
              </div>
              <FieldError id="dpAmt" error={error} />
              <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
                <button type="button" className={cx(ak.btn, ak.btnPrimary)} disabled={action.pending} onClick={savePayment}>
                  Xác nhận đã nhận
                </button>
                <button type="button" className={ak.btn} onClick={() => setSub(null)}>
                  Bỏ qua
                </button>
              </div>
            </>
          )}
          {sub === 'adjust' && (
            <>
              <FormSection spaced>Điều chỉnh số phải nộp</FormSection>
              <div className={ak.fldRow}>
                <div className={ak.fld}>
                  <label htmlFor="daAmt">Số điều chỉnh (âm = giảm)</label>
                  <ThousandField id="daAmt" allowNegative value={amount} onChange={setAmount} placeholder="VD: -200" autoFocus />
                </div>
                <div className={ak.fld}>
                  <label htmlFor="daReason">Lý do</label>
                  <input id="daReason" value={text} onChange={(e) => setText(e.target.value)} placeholder="VD: chốt nhầm kỳ" />
                </div>
              </div>
              <FieldError id="daAmt" error={error} />
              <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
                <button type="button" className={cx(ak.btn, ak.btnPrimary)} disabled={action.pending} onClick={saveAdjust}>
                  Lưu điều chỉnh
                </button>
                <button type="button" className={ak.btn} onClick={() => setSub(null)}>
                  Bỏ qua
                </button>
              </div>
            </>
          )}
          {!sub && !locked && (
            <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
              {d.remainingAmount > 0 && (
                <button type="button" className={cx(ak.btn, ak.btnPrimary)} onClick={() => open('pay')}>
                  + Xác nhận đã nhận tiền
                </button>
              )}
              {root && (
                <button type="button" className={ak.btn} onClick={() => open('adjust')}>
                  Điều chỉnh số phải nộp
                </button>
              )}
            </div>
          )}
        </>
      )}
      {voiding != null && d && (
        <ReasonModal
          title="Hủy xác nhận"
          message="Xác nhận bị hủy (ghi nhầm) vẫn được giữ trong lịch sử nhưng không tính vào số đã nhận."
          confirmLabel="Hủy xác nhận"
          onClose={() => setVoiding(null)}
          run={async (reason) => {
            await agentApi.voidPayment(d.id, voiding, reason);
            done('Đã hủy xác nhận.');
          }}
        />
      )}
    </AdminModal>
  );
}

/**
 * Đại lý > Công nợ đại lý — khoản đại lý phải nộp lại nhà xe = doanh thu − hoa hồng của kỳ đã chốt (Plan/ERD_DaiLy A7, C9).
 * Màn mới (source cũ chỉ có dòng "Phải thu" gõ tay trong sổ công nợ Kế toán). Số tiền do backend tính, trang chỉ hiển thị.
 */
export function AgentDebtPage() {
  const agents = useQuery(agentQueries.agents());
  const [agentId, setAgentId] = useState('');
  const [status, setStatus] = useState('');
  const q = useQuery(agentQueries.debts(agentId, status));
  const rows = q.status === 'success' ? q.data : [];
  const paged = usePaged(rows, JSON.stringify([agentId, status]));
  const [viewing, setViewing] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const [manual, setManual] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);

  const agentOptions = [
    { value: '', label: 'Tất cả đại lý' },
    ...(agents.status === 'success' ? agents.data : []).map((a) => ({ value: String(a.id), label: a.isActive ? a.name : `${a.name} (đã ngừng)` })),
  ];
  const owing = rows.filter((r) => r.status !== 'cancelled').reduce((t, r) => t + r.remainingAmount, 0);

  const cancel = (d: AgentDebt) =>
    setConfirm({
      title: 'Hủy khoản nợ',
      message: `Hủy khoản nợ "${d.category}" của ${d.agentName}? Chỉ hủy được khi chưa có dòng nộp tiền nào còn hiệu lực.`,
      confirmLabel: 'Hủy khoản nợ',
      run: async () => {
        await agentApi.cancelDebt(d.id);
        showToast('Đã hủy khoản nợ.');
        q.reload();
      },
    });

  return (
    <>
      <Toolbar even>
        <FilterField label="Đại lý" size="select">
          <SearchSelect value={agentId} onChange={setAgentId} options={agentOptions} />
        </FilterField>
        <FilterField label="Trạng thái" size="select">
          <SearchSelect value={status} onChange={setStatus} options={STATUS_OPTIONS} />
        </FilterField>
        <ToolbarActions>
          <button type="button" className={ak.btn} onClick={() => setManual(true)}>
            Khoản nhập tay
          </button>
          <button type="button" className={cx(ak.btn, ak.btnPrimary)} onClick={() => setCreating(true)}>
            + Tạo công nợ từ kỳ
          </button>
        </ToolbarActions>
      </Toolbar>

      <SectionBlock title="Công nợ đại lý" count={q.status === 'success' ? `${rows.length} khoản · còn ${formatMoney(owing)}` : undefined}>
        <table className={cx(ak.table, ak.fit)}>
          <thead>
            <tr>
              <th className={ak.colStt}>STT</th>
              <th className={ak.colName}>Đại lý</th>
              <th className={ak.colText}>Hạng mục</th>
              <th className={ak.right}>Phải nộp</th>
              <th className={ak.right}>Đã nhận</th>
              <th className={ak.right}>Còn lại</th>
              <th className={ak.colDate}>Hạn nộp</th>
              <th className={ak.colStatus}>Trạng thái</th>
              <th className={ak.rowActions}>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            <StateRows state={q} onRetry={q.reload} colSpan={9} count={rows.length} empty="Chưa có khoản công nợ nào.">
              {paged.pageItems.map((d, i) => (
                <tr key={d.id}>
                  <td className={ak.colStt}>{paged.start + i + 1}</td>
                  <td className={cx(ak.cellStrong, ak.colName)}>{d.agentName}</td>
                  <td className={ak.colText}>
                    <div className={ak.cellStrong}>{d.category || '—'}</div>
                    {d.periodName && <div className={ak.cellSub}>{d.periodName}</div>}
                  </td>
                  <td className={ak.right}>{money(d.dueNow)}</td>
                  <td className={ak.right}>{money(d.paidAmount)}</td>
                  <td className={cx(ak.right, ak.cellStrong, d.remainingAmount > 0 && d.status !== 'cancelled' && ak.textRed)}>{money(d.remainingAmount)}</td>
                  <td className={cx(ak.mono, ak.colDate)}>{formatDate(d.dueDate)}</td>
                  <td className={ak.colStatus}>
                    <DebtBadge d={d} />
                  </td>
                  <td className={ak.rowActions}>
                    <RowMenu
                      items={[
                        { label: 'Chi tiết / Xác nhận đã nhận tiền', onClick: () => setViewing(d.id) },
                        ...(d.status !== 'cancelled' && d.paidAmount === 0 ? [{ label: 'Hủy khoản nợ', danger: true, onClick: () => cancel(d) }] : []),
                      ]}
                    />
                  </td>
                </tr>
              ))}
            </StateRows>
          </tbody>
        </table>
        <TableFooter page={paged.page} pageSize={paged.pageSize} total={paged.total} onPage={paged.setPage} onPageSize={paged.setPageSize} />
      </SectionBlock>
      <Note>Kế toán xác nhận đã nhận tiền mỗi khi đại lý nộp. Còn lại = số phải nộp − tiền đã nộp. Điều chỉnh số phải nộp chỉ dành cho admin gốc.</Note>

      {confirm && <ConfirmModal request={confirm} onClose={() => setConfirm(null)} />}
      {viewing != null && <DebtModal debtId={viewing} onClose={() => setViewing(null)} onChanged={q.reload} />}
      {creating && <CreatableModal onClose={() => setCreating(false)} onCreated={q.reload} />}
      {manual && (
        <ManualModal
          onClose={() => setManual(false)}
          onSaved={() => {
            setManual(false);
            q.reload();
          }}
        />
      )}
    </>
  );
}
