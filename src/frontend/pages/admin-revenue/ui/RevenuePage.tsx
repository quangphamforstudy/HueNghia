import { useMemo, useState } from 'react';
import { accountingApi, EMPTY_OPTIONS, groupByDirection, realIncome, sumRevenue, accountingQueries } from '@/entities/accounting';
import type { ApproveResult, RevenueFilters, RevenueTrip } from '@/entities/accounting';
import { usePermission } from '@/entities/session';
import { dataOr, useAction, useQuery } from '@/shared/api';
import { formatDate, formatDateTime, formatMoney, usePaged, useSelection } from '@/shared/lib';
import {
  AdminModal,
  ak,
  BulkBar,
  cx,
  FilterField,
  Note,
  SearchSelect,
  SectionBlock,
  showToast,
  StatCard,
  StateRows,
  StatsGrid,
  SubTabs,
  TableFooter,
  Toolbar,
  ToolbarActions,
  DateInput,
} from '@/shared/ui';
import s from './RevenuePage.module.css';

type Tab = 'trip' | 'direction';
const TABS: ReadonlyArray<{ key: Tab; label: string }> = [
  { key: 'direction', label: 'Theo hướng' },
  { key: 'trip', label: 'Theo phơi' },
];
const NO_FILTER: RevenueFilters = { from: '', to: '', stationId: '', vehicleId: '' };
const money = (n: number) => <span className={ak.nowrap}>{formatMoney(n)}</span>;

/** Kết quả duyệt từng phơi (K3): phơi đã duyệt trước đó bị bỏ qua, báo lý do từng dòng. */
function ResultModal({ results, trips, onClose }: { results: ApproveResult[]; trips: RevenueTrip[]; onClose: () => void }) {
  const ok = results.filter((r) => r.ok).length;
  const code = (id: number) => trips.find((t) => t.tripId === id)?.tripCode ?? `#${id}`;
  return (
    <AdminModal title="Kết quả duyệt doanh thu" onClose={onClose}>
      <p className={ak.confirmText}>
        {ok} phơi đã duyệt, {results.length - ok} phơi bỏ qua.
      </p>
      {results
        .filter((r) => !r.ok)
        .map((r) => (
          <p key={r.id} className={ak.fieldHint}>
            {code(r.id)}: {r.message}
          </p>
        ))}
    </AdminModal>
  );
}

/**
 * Kế toán > Doanh thu (THU) — tiền vé của phơi ĐÃ ĐÓNG BĂNG, đọc từ trip_closing (Plan/ERD_KeToan K1–K3); không nhập tay phiếu thu.
 * Bố cục như renderAccountingThuView() (admin-accounting.js) của source cũ: tab Theo phơi / Theo hướng, tick phơi rồi Xác nhận duyệt.
 */
export function RevenuePage() {
  const canApprove = usePermission('approve_revenue');
  const [tab, setTab] = useState<Tab>('direction');
  const [f, setF] = useState<RevenueFilters>(NO_FILTER);
  const q = useQuery(accountingQueries.revenue(f));
  const optionsQ = useQuery(accountingQueries.options());
  const options = dataOr(optionsQ, EMPTY_OPTIONS);
  const data = q.status === 'success' ? q.data : null;
  const trips = useMemo(() => data?.trips ?? [], [data]);
  const sel = useSelection<number>();
  const action = useAction();
  const [results, setResults] = useState<ApproveResult[] | null>(null);
  const directions = useMemo(() => groupByDirection(trips), [trips]);
  const total = sumRevenue(trips);
  const paged = usePaged(trips, JSON.stringify(f));
  const pending = trips.filter((t) => !t.approvedAt && sel.selected.has(t.tripId));
  const approvable = paged.pageItems.filter((t) => !t.approvedAt);
  const allChecked = approvable.length > 0 && approvable.every((t) => sel.selected.has(t.tripId));

  const approve = async () => {
    const ids = pending.map((t) => t.tripId);
    let res: ApproveResult[] = [];
    if (await action.run(async () => void (res = await accountingApi.approveRevenue(ids)))) {
      sel.clear();
      setResults(res);
      showToast(`Đã duyệt ${res.filter((r) => r.ok).length}/${res.length} phơi.`);
      q.reload();
    } else if (action.error) showToast(action.error, 'error');
  };

  const stationOptions = [{ value: '', label: 'Trạm — Tất cả' }, ...options.stations.map((s) => ({ value: String(s.id), label: s.name }))];
  const vehicleOptions = [{ value: '', label: 'Biển số — Tất cả' }, ...options.vehicles.map((v) => ({ value: String(v.id), label: v.plate }))];
  const shown = (v: number) => (q.status === 'success' ? formatMoney(v) : '—');

  return (
    <>
      <SubTabs tabs={TABS} value={tab} onChange={setTab} />
      <Toolbar even>
        <FilterField label="Trạm xe" size="select">
          <SearchSelect value={f.stationId} onChange={(v) => setF({ ...f, stationId: v })} options={stationOptions} />
        </FilterField>
        <FilterField label="Biển số xe" size="select">
          <SearchSelect value={f.vehicleId} onChange={(v) => setF({ ...f, vehicleId: v })} options={vehicleOptions} />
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
        <StatCard label="Tổng tiền vé" value={shown(total.totalAmount)} sub="Gồm vé giữ chỗ" />
        <StatCard label="Tiền mặt" value={shown(total.cashAmount)} sub="Thu ròng của phơi" />
        <StatCard label="Chuyển khoản" value={shown(total.transferAmount)} sub="Thu ròng của phơi" />
        <StatCard label="Chưa thu" value={shown(total.unpaidAmount)} sub="Vé giữ chỗ, chỉ hiển thị" featured />
      </StatsGrid>

      {data && data.unfrozen.length > 0 && (
        <Note>
          {data.unfrozen.length} phơi đã khởi hành nhưng chưa đóng băng, chưa tính vào số liệu:{' '}
          {data.unfrozen.map((t) => `${t.tripCode} (${formatDate(t.tripDate)})`).join(', ')}.
        </Note>
      )}

      {tab === 'trip' ? (
        <SectionBlock title="Doanh thu theo phơi đã đóng băng" count={q.status === 'success' ? `${trips.length} phơi` : undefined}>
          <table className={cx(ak.table, ak.fit, s.grid, s.tripGrid)}>
            <thead>
              <tr>
                <th className={ak.colStt}>STT</th>
                <th className={cx(ak.colCode, s.cTrip)}>Phơi</th>
                <th className={cx(ak.colText, s.cDir)}>Hướng đi</th>
                <th className={ak.colNumber}>Số vé</th>
                <th className={ak.right}>Tổng tiền</th>
                <th className={ak.right}>Tiền mặt</th>
                <th className={ak.right}>Chuyển khoản</th>
                <th className={ak.right}>Chưa thu</th>
                <th className={cx(ak.colStatus, s.cStatus)}>Đối soát</th>
                {canApprove && (
                  <th className={ak.colCheck}>
                    <input
                      type="checkbox"
                      aria-label="Chọn tất cả phơi chưa duyệt trong trang"
                      checked={allChecked}
                      disabled={!approvable.length}
                      onChange={(e) => (e.target.checked ? sel.addMany : sel.removeMany)(approvable.map((t) => t.tripId))}
                    />
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              <StateRows state={q} onRetry={q.reload} colSpan={canApprove ? 10 : 9} count={trips.length} empty="Chưa có phơi đã đóng băng trong khoảng này.">
                {paged.pageItems.map((t, i) => (
                  <tr key={t.tripId} className={sel.selected.has(t.tripId) ? ak.selectedRow : undefined}>
                    <td className={ak.colStt}>{paged.start + i + 1}</td>
                    <td className={cx(ak.mono, ak.colCode, s.cTrip)}>
                      <div className={ak.cellStrong}>{t.tripCode}</div>
                      <div className={ak.cellSub}>{formatDate(t.tripDate)}</div>
                      <div className={ak.cellSub}>{t.departureTime}</div>
                    </td>
                    <td className={cx(ak.colText, s.cDir)}>
                      <div>{t.directionName || '—'}</div>
                      {t.plate && <div className={cx(ak.cellSub, ak.mono)}>{t.plate}</div>}
                      {t.crew && <div className={ak.cellSub}>{t.crew}</div>}
                    </td>
                    <td className={cx(ak.num, ak.colNumber)}>{t.ticketCount}</td>
                    <td className={cx(ak.right, ak.cellStrong)}>{money(t.totalAmount)}</td>
                    <td className={ak.right}>{money(t.cashAmount)}</td>
                    <td className={ak.right}>{money(t.transferAmount)}</td>
                    <td className={cx(ak.right, t.unpaidAmount > 0 && ak.textRed)}>{money(t.unpaidAmount)}</td>
                    <td className={ak.colStatus}>
                      {t.approvedAt ? (
                        <span className={cx(ak.badge, ak.badgeOn)} title={`${t.approvedByName} · ${formatDateTime(t.approvedAt)}`}>
                          Đã duyệt
                        </span>
                      ) : (
                        <span className={cx(ak.badge, ak.badgeOff)}>Chưa duyệt</span>
                      )}
                    </td>
                    {canApprove && (
                      <td className={ak.colCheck}>
                        <input
                          type="checkbox"
                          aria-label={`Chọn ${t.tripCode}`}
                          disabled={!!t.approvedAt}
                          checked={sel.selected.has(t.tripId)}
                          onChange={(e) => sel.toggle(t.tripId, e.target.checked)}
                        />
                      </td>
                    )}
                  </tr>
                ))}
              </StateRows>
            </tbody>
          </table>
          <TableFooter page={paged.page} pageSize={paged.pageSize} total={paged.total} onPage={paged.setPage} onPageSize={paged.setPageSize} />
        </SectionBlock>
      ) : (
        <SectionBlock title="Doanh thu theo hướng đi" count={q.status === 'success' ? `${directions.length} hướng` : undefined}>
          <table className={cx(ak.table, ak.fit, s.grid)}>
            <thead>
              <tr>
                <th className={ak.colStt}>STT</th>
                <th className={ak.colName}>Hướng đi</th>
                <th className={ak.colNumber}>Số phơi</th>
                <th className={ak.colNumber}>Số vé</th>
                <th className={ak.right}>Tiền mặt</th>
                <th className={ak.right}>Chuyển khoản</th>
                <th className={ak.right}>Tổng tiền</th>
              </tr>
            </thead>
            <tbody>
              <StateRows state={q} onRetry={q.reload} colSpan={7} count={directions.length} empty="Chưa có phơi đã đóng băng trong khoảng này.">
                {directions.map((d, i) => (
                  <tr key={d.directionName}>
                    <td className={ak.colStt}>{i + 1}</td>
                    <td className={cx(ak.cellStrong, ak.colName)}>{d.directionName}</td>
                    <td className={cx(ak.num, ak.colNumber)}>{d.tripCount}</td>
                    <td className={cx(ak.num, ak.colNumber)}>{d.ticketCount}</td>
                    <td className={ak.right}>{money(d.cashAmount)}</td>
                    <td className={ak.right}>{money(d.transferAmount)}</td>
                    <td className={cx(ak.right, ak.cellStrong, ak.textRed)}>{money(d.totalAmount)}</td>
                  </tr>
                ))}
              </StateRows>
            </tbody>
          </table>
        </SectionBlock>
      )}
      <Note>
        Chỉ tính phơi đã đóng băng. Thực thu = tiền mặt + chuyển khoản
        {q.status === 'success' ? ` (${formatMoney(trips.reduce((s, t) => s + realIncome(t), 0))} trong khoảng đang xem)` : ''}. Vé đại lý không cộng vào đây.
      </Note>

      {canApprove && pending.length > 0 && (
        <BulkBar hint={`Đã chọn ${pending.length} phơi chưa duyệt`}>
          <button type="button" className={ak.btn} onClick={sel.clear}>
            Hủy
          </button>
          <button type="button" className={cx(ak.btn, ak.btnPrimary)} disabled={action.pending} onClick={approve}>
            Xác nhận đã đối soát
          </button>
        </BulkBar>
      )}
      {results && <ResultModal results={results} trips={trips} onClose={() => setResults(null)} />}
    </>
  );
}
