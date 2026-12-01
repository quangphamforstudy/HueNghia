import { useMemo, useState } from 'react';
import { agentApi, amountOwed, sumStats, summarizeByAgent, todayVN, validatePeriod, agentQueries } from '@/entities/agent';
import type { AgentFilters, AgentPeriod, AgentSummary, AgentTripStat, PeriodField, PeriodInput, Errors } from '@/entities/agent';
import { isRootAdmin, usePermission, useSession } from '@/entities/session';
import { useAction, useQuery } from '@/shared/api';
import { formatDate, formatDateTime, formatMoney, usePaged } from '@/shared/lib';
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
  Note,
  RowMenu,
  SearchSelect,
  SectionBlock,
  showToast,
  StateRows,
  StatCard,
  StatsGrid,
  StatusBadge,
  SubTabs,
  TableFooter,
  Toolbar,
  ToolbarActions,
  DateInput,
} from '@/shared/ui';
import type { ConfirmRequest } from '@/shared/ui';

type Tab = 'summary' | 'detail' | 'periods';
const TABS: ReadonlyArray<{ key: Tab; label: string }> = [
  { key: 'summary', label: 'Tổng hợp theo đại lý' },
  { key: 'detail', label: 'Vé và doanh thu theo phơi' },
  { key: 'periods', label: 'Kỳ đã chốt' },
];
const NO_FILTER: AgentFilters = { agentId: '', from: '', to: '' };

/* ---------------- Bảng dùng chung ---------------- */

/** Bảng tổng hợp theo đại lý — dùng cho tab Tổng hợp (sống) và bản chụp của kỳ đã chốt. */
function SummaryTable({ rows }: { rows: AgentSummary[] }) {
  const t = sumStats(rows);
  return (
    <table className={ak.table}>
      <thead>
        <tr>
          <th className={ak.colName}>Đại lý</th>
          <th className={ak.colNumber}>Số phơi</th>
          <th className={ak.colNumber}>Số vé</th>
          <th className={ak.right}>Doanh thu</th>
          <th className={ak.right}>Hoa hồng</th>
          <th className={ak.right}>Đại lý phải nộp</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.agentId}>
            <td className={cx(ak.cellStrong, ak.colName)}>{r.agentName || '—'}</td>
            <td className={cx(ak.num, ak.colNumber)}>{r.tripCount}</td>
            <td className={cx(ak.num, ak.colNumber)}>{r.seatCount}</td>
            <td className={cx(ak.right, ak.nowrap)}>{formatMoney(r.revenueAmount)}</td>
            <td className={cx(ak.right, ak.nowrap)}>{formatMoney(r.commissionAmount)}</td>
            <td className={cx(ak.right, ak.nowrap, ak.cellStrong, ak.textRed)}>{formatMoney(amountOwed(r))}</td>
          </tr>
        ))}
        {rows.length > 0 && (
          <tr>
            <td className={ak.cellStrong}>TỔNG</td>
            <td className={cx(ak.num, ak.colNumber)}>{rows.reduce((n, r) => n + r.tripCount, 0)}</td>
            <td className={cx(ak.num, ak.colNumber)}>{t.seatCount}</td>
            <td className={cx(ak.right, ak.nowrap, ak.cellStrong)}>{formatMoney(t.revenueAmount)}</td>
            <td className={cx(ak.right, ak.nowrap, ak.cellStrong)}>{formatMoney(t.commissionAmount)}</td>
            <td className={cx(ak.right, ak.nowrap, ak.cellStrong, ak.textRed)}>{formatMoney(t.revenueAmount - t.commissionAmount)}</td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

function TripTable({ rows, start }: { rows: AgentTripStat[]; start: number }) {
  return (
    <table className={ak.table}>
      <thead>
        <tr>
          <th className={ak.colStt}>STT</th>
          <th className={ak.colName}>Đại lý</th>
          <th className={ak.colCode}>Giờ</th>
          <th className={ak.colText}>Tuyến</th>
          <th className={ak.colDate}>Ngày</th>
          <th className={ak.colCode}>Biển số</th>
          <th className={ak.colNumber}>Số vé</th>
          <th className={ak.right}>Doanh thu</th>
          <th className={ak.right}>Hoa hồng</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={`${r.agentId}-${r.tripId}`}>
            <td className={ak.colStt}>{start + i + 1}</td>
            <td className={cx(ak.cellStrong, ak.colName)}>{r.agentName || '—'}</td>
            <td className={cx(ak.mono, ak.colCode)}>{r.departureTime || '—'}</td>
            <td className={ak.colText}>{r.routeName || '—'}</td>
            <td className={cx(ak.mono, ak.colDate)}>{formatDate(r.tripDate)}</td>
            <td className={cx(ak.mono, ak.colCode)}>{r.plate || '—'}</td>
            <td className={cx(ak.num, ak.colNumber)}>{r.seatCount}</td>
            <td className={cx(ak.right, ak.nowrap, ak.cellStrong, ak.textRed)}>{formatMoney(r.revenueAmount)}</td>
            <td className={cx(ak.right, ak.nowrap)}>{formatMoney(r.commissionAmount)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/* ---------------- Tab sống: Tổng hợp + Theo phơi ---------------- */

function LiveTabs({ tab }: { tab: 'summary' | 'detail' }) {
  const [f, setF] = useState<AgentFilters>(NO_FILTER);
  const agents = useQuery(agentQueries.agents());
  const q = useQuery(agentQueries.stats(f));
  const data = q.status === 'success' ? q.data : null;
  const rows = useMemo(() => data ?? [], [data]);
  const summary = useMemo(() => summarizeByAgent(rows), [rows]);
  const total = sumStats(rows);
  const paged = usePaged(rows, JSON.stringify(f));

  const agentOptions = [
    { value: '', label: 'Tất cả đại lý' },
    ...(agents.status === 'success' ? agents.data : []).map((a) => ({ value: String(a.id), label: a.isActive ? a.name : `${a.name} (đã ngừng)` })),
  ];
  const countLabel = q.status === 'success' ? (tab === 'summary' ? `${summary.length} đại lý` : `${rows.length} dòng`) : undefined;

  return (
    <>
      <Toolbar even>
        <FilterField label="Đại lý" size="select">
          <SearchSelect value={f.agentId} onChange={(v) => setF({ ...f, agentId: v })} options={agentOptions} />
        </FilterField>
        <FilterField label="Từ ngày (phơi chạy)" size="date">
          <DateInput value={f.from} max={f.to || undefined} onChange={(e) => setF({ ...f, from: e.target.value })} />
        </FilterField>
        <FilterField label="Đến ngày (phơi chạy)" size="date">
          <DateInput value={f.to} min={f.from || undefined} onChange={(e) => setF({ ...f, to: e.target.value })} />
        </FilterField>
        <ToolbarActions>
          <button type="button" className={ak.btn} onClick={() => setF(NO_FILTER)}>
            Đặt lại
          </button>
        </ToolbarActions>
      </Toolbar>

      <StatsGrid>
        <StatCard label="Số vé đã bán" value={q.status === 'success' ? total.seatCount : '—'} unit="vé" sub="Chỉ tính vé đã bán" />
        <StatCard label="Doanh thu" value={q.status === 'success' ? formatMoney(total.revenueAmount) : '—'} sub="Tổng giá vé đã bán" />
        <StatCard label="Hoa hồng" value={q.status === 'success' ? formatMoney(total.commissionAmount) : '—'} sub="Theo tỷ lệ chụp lúc đặt vé" />
        <StatCard
          label="Đại lý phải nộp"
          value={q.status === 'success' ? formatMoney(total.revenueAmount - total.commissionAmount) : '—'}
          sub="Doanh thu trừ hoa hồng"
          featured
        />
      </StatsGrid>

      <SectionBlock title={tab === 'summary' ? 'Tổng hợp theo đại lý' : 'Vé và doanh thu theo phơi'} count={countLabel}>
        {q.status !== 'success' || !rows.length ? (
          <table className={ak.table}>
            <tbody>
              <StateRows state={q} onRetry={q.reload} colSpan={6} count={rows.length} empty="Chưa có vé đã bán của đại lý trong khoảng này.">
                {null}
              </StateRows>
            </tbody>
          </table>
        ) : tab === 'summary' ? (
          <SummaryTable rows={summary} />
        ) : (
          <>
            <TripTable rows={paged.pageItems} start={paged.start} />
            <TableFooter page={paged.page} pageSize={paged.pageSize} total={paged.total} onPage={paged.setPage} onPageSize={paged.setPageSize} />
          </>
        )}
      </SectionBlock>
      <Note>Chỉ tính vé đã bán; vé giữ chỗ chưa vào số vé, doanh thu và hoa hồng. Ngày lọc là ngày phơi thực tế chạy.</Note>
    </>
  );
}

/* ---------------- Kỳ đã chốt ---------------- */

function PeriodViewModal({ period, onClose }: { period: AgentPeriod; onClose: () => void }) {
  const sum = useQuery(agentQueries.periodSummary(period.id));
  const trips = useQuery(agentQueries.periodTrips(period.id));
  const tripRows = trips.status === 'success' ? trips.data : [];
  return (
    <AdminModal title={`Bản chụp ${period.name} (${formatDate(period.dateFrom)} – ${formatDate(period.dateTo)})`} xwide onClose={onClose}>
      <SectionBlock title="Tổng hợp theo đại lý">
        {sum.status === 'success' && sum.data.length ? (
          <SummaryTable rows={sum.data} />
        ) : (
          <table className={ak.table}>
            <tbody>
              <StateRows state={sum} onRetry={sum.reload} colSpan={6} count={0} empty="Kỳ này không có vé đại lý.">
                {null}
              </StateRows>
            </tbody>
          </table>
        )}
      </SectionBlock>
      {tripRows.length > 0 && (
        <SectionBlock title="Vé và doanh thu theo phơi">
          <TripTable rows={tripRows} start={0} />
        </SectionBlock>
      )}
    </AdminModal>
  );
}

function ClosePeriodModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const action = useAction();
  const [form, setForm] = useState<PeriodInput>({ name: '', dateFrom: '', dateTo: '', note: '' });
  const [errors, setErrors] = useState<Errors<PeriodField>>({});
  const set = <K extends keyof PeriodInput>(k: K, v: PeriodInput[K]) => {
    setForm((x) => ({ ...x, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };
  const submit = async () => {
    const found = validatePeriod(form, todayVN());
    setErrors(found);
    if (Object.keys(found).length)
      return focusFirstError(found, [
        ['name', 'pdName'],
        ['dateFrom', 'pdFrom'],
        ['dateTo', 'pdTo'],
      ]);
    if (await action.run(() => agentApi.closePeriod(form))) {
      showToast('Đã chốt kỳ.');
      onSaved();
    }
  };
  return (
    <AdminModal
      title="Chốt kỳ thống kê"
      icon={EDIT_ICON}
      wide
      onClose={onClose}
      onSubmit={submit}
      submitLabel="Chốt kỳ"
      cancelLabel="Hủy bỏ"
      pending={action.pending}
      error={action.error}
    >
      <div className={ak.fld}>
        <label htmlFor="pdName">
          Tên kỳ <span className={ak.req}>*</span>
        </label>
        <input
          {...fieldA11y('pdName', errors.name)}
          value={form.name}
          onChange={(e) => set('name', e.target.value)}
          placeholder="VD: Tháng 10/2026"
          autoFocus
        />
        <FieldError id="pdName" error={errors.name} />
      </div>
      <div className={ak.fldRow}>
        <div className={ak.fld}>
          <label htmlFor="pdFrom">
            Từ ngày <span className={ak.req}>*</span>
          </label>
          <DateInput {...fieldA11y('pdFrom', errors.dateFrom)} value={form.dateFrom} onChange={(e) => set('dateFrom', e.target.value)} />
          <FieldError id="pdFrom" error={errors.dateFrom} />
        </div>
        <div className={ak.fld}>
          <label htmlFor="pdTo">
            Đến ngày <span className={ak.req}>*</span>
          </label>
          <DateInput {...fieldA11y('pdTo', errors.dateTo)} value={form.dateTo} onChange={(e) => set('dateTo', e.target.value)} />
          <FieldError id="pdTo" error={errors.dateTo} />
        </div>
      </div>
      <div className={ak.fld}>
        <label htmlFor="pdNote">Ghi chú</label>
        <input id="pdNote" value={form.note} onChange={(e) => set('note', e.target.value)} />
      </div>
      <div className={ak.fieldHint}>Chỉ chốt được kỳ đã qua và khi mọi phơi trong kỳ đã đóng băng. Sau khi chốt, số liệu được chụp lại để tạo công nợ.</div>
    </AdminModal>
  );
}

function PeriodsTab() {
  const session = useSession();
  const canClose = usePermission('close_agent_period');
  const root = !!session && isRootAdmin(session);
  const q = useQuery(agentQueries.periods());
  const rows = q.status === 'success' ? q.data : [];
  const [closing, setClosing] = useState(false);
  const [viewing, setViewing] = useState<AgentPeriod | null>(null);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const paged = usePaged(rows, '');

  const reopen = (p: AgentPeriod) =>
    setConfirm({
      title: 'Mở lại kỳ',
      message: `Mở lại kỳ "${p.name}"? Bản chụp bị xóa và các công nợ sinh từ kỳ này chuyển sang đã hủy. Chốt lại sau khi kiểm tra.`,
      confirmLabel: 'Mở lại kỳ',
      run: async () => {
        await agentApi.reopenPeriod(p.id);
        showToast('Đã mở lại kỳ.');
        q.reload();
      },
    });

  return (
    <>
      <Toolbar>
        <ToolbarActions>
          {canClose && (
            <button type="button" className={cx(ak.btn, ak.btnPrimary)} onClick={() => setClosing(true)}>
              + Chốt kỳ
            </button>
          )}
        </ToolbarActions>
      </Toolbar>
      <SectionBlock title="Các kỳ thống kê" count={q.status === 'success' ? `${rows.length} kỳ` : undefined}>
        <table className={ak.table}>
          <thead>
            <tr>
              <th className={ak.colStt}>STT</th>
              <th className={ak.colName}>Tên kỳ</th>
              <th className={ak.colDate}>Từ ngày</th>
              <th className={ak.colDate}>Đến ngày</th>
              <th className={ak.colStatus}>Trạng thái</th>
              <th className={ak.colDate}>Chốt lúc</th>
              <th className={ak.colName}>Người chốt</th>
              <th className={ak.rowActions}>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            <StateRows state={q} onRetry={q.reload} colSpan={8} count={rows.length} empty="Chưa có kỳ nào được chốt.">
              {paged.pageItems.map((p, i) => (
                <tr key={p.id}>
                  <td className={ak.colStt}>{paged.start + i + 1}</td>
                  <td className={cx(ak.cellStrong, ak.colName)}>{p.name}</td>
                  <td className={cx(ak.mono, ak.colDate)}>{formatDate(p.dateFrom)}</td>
                  <td className={cx(ak.mono, ak.colDate)}>{formatDate(p.dateTo)}</td>
                  <td className={ak.colStatus}>
                    <StatusBadge tone={p.status === 'closed' ? 'on' : 'off'}>{p.status === 'closed' ? 'Đã chốt' : 'Đang mở'}</StatusBadge>
                  </td>
                  <td className={cx(ak.mono, ak.colDate)}>{formatDateTime(p.closedAt)}</td>
                  <td className={ak.colName}>{p.closedByName || '—'}</td>
                  <td className={ak.rowActions}>
                    {p.status === 'closed' ? (
                      <RowMenu
                        items={[
                          { label: 'Xem bản chụp', onClick: () => setViewing(p) },
                          ...(root ? [{ label: 'Mở lại kỳ', danger: true, onClick: () => reopen(p) }] : []),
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
      <Note>Kỳ đã có tiền đại lý nộp thì không mở lại được; chốt nhầm thì admin gốc điều chỉnh công nợ.</Note>
      {confirm && <ConfirmModal request={confirm} onClose={() => setConfirm(null)} />}
      {viewing && <PeriodViewModal period={viewing} onClose={() => setViewing(null)} />}
      {closing && (
        <ClosePeriodModal
          onClose={() => setClosing(false)}
          onSaved={() => {
            setClosing(false);
            q.reload();
          }}
        />
      )}
    </>
  );
}

/**
 * Đại lý > Thống kê đại lý — số liệu sống theo ngày phơi chạy (chỉ vé đã bán) + các kỳ đã chốt (Plan/ERD_DaiLy A5, A6).
 * Bố cục như renderAgentStatsView() (admin-agents.js) của source cũ, thêm cột Hoa hồng, Đại lý phải nộp và tab Kỳ đã chốt.
 */
export function AgentStatsPage() {
  const [tab, setTab] = useState<Tab>('summary');
  return (
    <>
      <SubTabs tabs={TABS} value={tab} onChange={setTab} />
      {tab === 'periods' ? <PeriodsTab key="periods" /> : <LiveTabs key={tab} tab={tab} />}
    </>
  );
}
