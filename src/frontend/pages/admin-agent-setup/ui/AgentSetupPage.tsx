import { useMemo, useState } from 'react';
import { agentApi, validateAgent, agentQueries } from '@/entities/agent';
import type { Agent, AgentField, AgentInput, Errors } from '@/entities/agent';
import { useAction, useQuery } from '@/shared/api';
import { usePaged } from '@/shared/lib';
import {
  AdminModal,
  ak,
  ConfirmModal,
  cx,
  EDIT_ICON,
  fieldA11y,
  FieldError,
  FilterField,
  focusFirstError,
  RowMenu,
  runWithToast,
  SearchSelect,
  SectionBlock,
  showToast,
  StatusBadge,
  StateRows,
  TableFooter,
  Toolbar,
  ToolbarActions,
} from '@/shared/ui';
import type { ConfirmRequest } from '@/shared/ui';

type StatusFilter = '' | 'active' | 'inactive';
const STATUS_OPTIONS = [
  { value: '' as StatusFilter, label: 'Trạng thái — Tất cả' },
  { value: 'active' as StatusFilter, label: 'Đang hoạt động' },
  { value: 'inactive' as StatusFilter, label: 'Đã ngừng hoạt động' },
];

const rateText = (n: number) => `${n.toLocaleString('vi-VN', { maximumFractionDigits: 2 })}%`;

function AgentModal({ agent, onClose, onSaved }: { agent: Agent | null; onClose: () => void; onSaved: () => void }) {
  const action = useAction();
  const [form, setForm] = useState<AgentInput>({
    name: agent?.name ?? '',
    phone: agent?.phone ?? '',
    note: agent?.note ?? '',
    commissionRate: agent ? String(agent.commissionRate) : '',
  });
  const [errors, setErrors] = useState<Errors<AgentField>>({});
  const set = <K extends keyof AgentInput>(key: K, value: AgentInput[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const submit = async () => {
    const found = validateAgent(form);
    setErrors(found);
    if (Object.keys(found).length)
      return focusFirstError(found, [
        ['name', 'agName'],
        ['commissionRate', 'agRate'],
      ]);
    const save = () => (agent ? agentApi.updateAgent(agent.id, form) : agentApi.createAgent(form));
    if (await action.run(save)) {
      showToast(agent ? 'Đã lưu đại lý.' : 'Đã thêm đại lý.');
      onSaved();
    }
  };

  return (
    <AdminModal
      title={agent ? 'Cập nhật đại lý' : 'Thêm đại lý'}
      icon={EDIT_ICON}
      wide
      onClose={onClose}
      onSubmit={submit}
      submitLabel={agent ? 'Lưu thay đổi' : 'Thêm đại lý'}
      cancelLabel="Hủy bỏ"
      pending={action.pending}
      error={action.error}
    >
      {agent && (
        <div className={ak.fld}>
          <label htmlFor="agCode">Mã đại lý</label>
          <input id="agCode" value={agent.code} disabled />
        </div>
      )}
      <div className={ak.fld}>
        <label htmlFor="agName">
          Tên đại lý <span className={ak.req}>*</span>
        </label>
        <input
          {...fieldA11y('agName', errors.name)}
          value={form.name}
          onChange={(e) => set('name', e.target.value)}
          placeholder="VD: Đại lý Thanh Hà"
          autoFocus
        />
        <FieldError id="agName" error={errors.name} />
      </div>
      <div className={ak.fldRow}>
        <div className={ak.fld}>
          <label htmlFor="agPhone">Số điện thoại</label>
          <input id="agPhone" inputMode="tel" value={form.phone} onChange={(e) => set('phone', e.target.value)} />
        </div>
        <div className={ak.fld}>
          <label htmlFor="agRate">Hoa hồng (%)</label>
          <input
            {...fieldA11y('agRate', errors.commissionRate)}
            inputMode="decimal"
            value={form.commissionRate}
            onChange={(e) => set('commissionRate', e.target.value)}
            placeholder="0 – 100, để trống = 0"
          />
          <FieldError id="agRate" error={errors.commissionRate} />
        </div>
      </div>
      <div className={ak.fld}>
        <label htmlFor="agNote">Ghi chú</label>
        <textarea id="agNote" rows={3} value={form.note} onChange={(e) => set('note', e.target.value)} />
      </div>
      <div className={ak.fieldHint}>Đổi tỷ lệ hoa hồng chỉ áp cho vé đặt từ sau đó; vé đã đặt giữ tỷ lệ lúc đặt.</div>
    </AdminModal>
  );
}

/**
 * Đại lý > Thiết lập đại lý — danh sách đại lý và % hoa hồng riêng (Plan/ERD_DaiLy A1–A4). Không xoá cứng: "Ngừng hoạt động" / "Kích hoạt lại".
 * Bố cục như renderAgentSetupView() (admin-agents.js) của source cũ.
 */
export function AgentSetupPage() {
  const q = useQuery(agentQueries.agents());
  const data = q.status === 'success' ? q.data : null;
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<StatusFilter>('');
  const [editing, setEditing] = useState<Agent | null | undefined>(undefined);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);

  const filtered = useMemo(() => {
    const kw = search.trim().toLowerCase();
    return (data ?? []).filter((a) => {
      if (kw && !`${a.code} ${a.name} ${a.phone}`.toLowerCase().includes(kw)) return false;
      if (status === 'active' && !a.isActive) return false;
      if (status === 'inactive' && a.isActive) return false;
      return true;
    });
  }, [data, search, status]);
  const paged = usePaged(filtered, JSON.stringify([search, status]));

  const deactivate = (a: Agent) =>
    setConfirm({
      title: 'Ngừng hoạt động đại lý',
      message: `Ngừng hoạt động đại lý "${a.name}"? Đại lý sẽ không còn hiện ở ô Đại lý khi đặt / bán vé mới; vé đã đặt và thống kê cũ vẫn giữ nguyên.`,
      confirmLabel: 'Ngừng hoạt động',
      run: async () => {
        await agentApi.deactivateAgent(a.id);
        showToast('Đã ngừng hoạt động đại lý.');
        q.reload();
      },
    });
  const activate = async (a: Agent) => {
    if (await runWithToast(() => agentApi.activateAgent(a.id), `Đã kích hoạt lại đại lý "${a.name}".`)) q.reload();
  };

  return (
    <>
      <Toolbar even>
        <FilterField label="Tìm kiếm" size="search">
          <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Mã, tên đại lý, SĐT..." />
        </FilterField>
        <FilterField label="Trạng thái" size="select">
          <SearchSelect value={status} onChange={setStatus} options={STATUS_OPTIONS} />
        </FilterField>
        <ToolbarActions>
          <button type="button" className={cx(ak.btn, ak.btnPrimary)} onClick={() => setEditing(null)}>
            + Thêm đại lý
          </button>
        </ToolbarActions>
      </Toolbar>

      <SectionBlock title="Danh sách đại lý" count={q.status === 'success' ? `${filtered.length} đại lý` : undefined}>
        <table className={ak.table}>
          <thead>
            <tr>
              <th className={ak.colStt}>STT</th>
              <th className={ak.colCode}>Mã</th>
              <th className={ak.colName}>Tên đại lý</th>
              <th className={ak.colPhone}>SĐT</th>
              <th className={ak.colNumber}>Hoa hồng</th>
              <th className={ak.colText}>Ghi chú</th>
              <th className={ak.colStatus}>Trạng thái</th>
              <th className={ak.rowActions}>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            <StateRows
              state={q}
              onRetry={q.reload}
              colSpan={8}
              count={filtered.length}
              empty={search || status ? 'Không tìm thấy đại lý nào.' : 'Chưa có đại lý nào.'}
            >
              {paged.pageItems.map((a, i) => (
                <tr key={a.id}>
                  <td className={ak.colStt}>{paged.start + i + 1}</td>
                  <td className={cx(ak.mono, ak.cellStrong, ak.colCode)}>{a.code}</td>
                  <td className={cx(ak.cellStrong, ak.colName)}>{a.name}</td>
                  <td className={cx(ak.mono, ak.colPhone)}>{a.phone || '—'}</td>
                  <td className={cx(ak.num, ak.colNumber)}>{rateText(a.commissionRate)}</td>
                  <td className={ak.colText}>{a.note || '—'}</td>
                  <td className={ak.colStatus}>
                    <StatusBadge tone={a.isActive ? 'on' : 'off'}>{a.isActive ? 'Đang hoạt động' : 'Đã ngừng'}</StatusBadge>
                  </td>
                  <td className={ak.rowActions}>
                    <RowMenu
                      items={[
                        { label: 'Sửa', onClick: () => setEditing(a) },
                        a.isActive
                          ? { label: 'Ngừng hoạt động', danger: true, onClick: () => deactivate(a) }
                          : { label: 'Kích hoạt lại', onClick: () => activate(a) },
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

      {confirm && <ConfirmModal request={confirm} onClose={() => setConfirm(null)} />}
      {editing !== undefined && (
        <AgentModal
          agent={editing}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            q.reload();
          }}
        />
      )}
    </>
  );
}
