import { Fragment, useState } from 'react';
import { EMPTY_OPTIONS, REPORT_PERIOD_LABEL, REPORT_PERIODS, accountingQueries } from '@/entities/accounting';
import type { ReportPeriod } from '@/entities/accounting';
import { dataOr, useQuery } from '@/shared/api';
import { formatDate, formatMoney } from '@/shared/lib';
import { ak, cx, FilterField, Note, SearchSelect, SectionBlock, StatCard, StatsGrid, Toolbar, ToolbarActions, DateInput } from '@/shared/ui';

const money = (n: number) => <span className={ak.nowrap}>{formatMoney(n)}</span>;
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });

/**
 * Kế toán > Báo cáo lãi / lỗ — THU − CHI theo kỳ, tính SỐNG từ phơi đã đóng băng, phiếu chi và tiền đại lý nộp (Plan/ERD_KeToan K13).
 * Số do backend tính; trang chỉ hiển thị. Lương không thuộc báo cáo này (K16); khấu hao hiện riêng, không trừ vào lãi / lỗ (O9).
 */
export function AccountingReportsPage() {
  const [period, setPeriod] = useState<ReportPeriod>('month');
  const [date, setDate] = useState(today());
  const [stationId, setStationId] = useState('');
  const optionsQ = useQuery(accountingQueries.options());
  const options = dataOr(optionsQ, EMPTY_OPTIONS);
  const q = useQuery(accountingQueries.profitLoss(period, date || today(), stationId));
  const r = q.status === 'success' ? q.data : null;
  const shown = (n: number | undefined) => (r && n != null ? formatMoney(n) : '—');

  // Gộp các dòng chi theo nhóm để bảng dễ đọc.
  const byGroup = new Map<string, Array<{ categoryName: string; amount: number }>>();
  r?.expenseLines.forEach((l) => byGroup.set(l.groupName || 'Khác', [...(byGroup.get(l.groupName || 'Khác') ?? []), l]));

  return (
    <>
      <Toolbar even>
        <FilterField label="Kỳ báo cáo" size="select">
          <SearchSelect value={period} onChange={setPeriod} options={REPORT_PERIODS.map((p) => ({ value: p, label: REPORT_PERIOD_LABEL[p] }))} />
        </FilterField>
        <FilterField label="Chọn ngày trong kỳ" size="date">
          <DateInput value={date} onChange={(e) => setDate(e.target.value)} />
        </FilterField>
        <FilterField label="Trạm xe" size="select">
          <SearchSelect
            value={stationId}
            onChange={setStationId}
            options={[{ value: '', label: 'Tất cả trạm xem được' }, ...options.stations.map((s) => ({ value: String(s.id), label: s.name }))]}
          />
        </FilterField>
        <ToolbarActions>
          <button type="button" className={ak.btn} onClick={() => (setPeriod('month'), setDate(today()), setStationId(''))}>
            Đặt lại
          </button>
        </ToolbarActions>
      </Toolbar>

      <StatsGrid>
        <StatCard label="Tổng thu" value={shown(r?.totalIncome)} sub="Thực thu vé + đại lý đã nộp" />
        <StatCard label="Tổng chi" value={shown(r?.totalExpense)} sub="Phiếu chi + chi từ tiền ứng" />
        <StatCard label="Khấu hao tháng" value={shown(r?.depreciationMonth)} sub="Hiển thị riêng, không trừ" />
        <StatCard
          label="Lãi / lỗ"
          value={shown(r?.profit)}
          sub={r ? `${formatDate(r.from)} – ${formatDate(r.to)}` : undefined}
          color={r && r.profit < 0 ? 'var(--red)' : undefined}
          featured
        />
      </StatsGrid>

      {r && (r.unfrozenCount > 0 || r.advanceMissingCount > 0) && (
        <Note>
          {[
            r.unfrozenCount > 0 && `Chưa tính ${r.unfrozenCount} phơi chưa đóng băng.`,
            r.advanceMissingCount > 0 && `${r.advanceMissingCount} phơi chưa nhận lại tiền ứng nên chưa tính vào chi.`,
          ]
            .filter(Boolean)
            .join(' ')}
        </Note>
      )}

      <SectionBlock title="Báo cáo thu chi" count={r ? `${formatDate(r.from)} – ${formatDate(r.to)}` : undefined}>
        <table className={ak.table}>
          <thead>
            <tr>
              <th className={ak.colText}>Khoản mục</th>
              <th className={ak.right}>Số tiền</th>
            </tr>
          </thead>
          <tbody>
            {!r ? (
              <tr>
                <td colSpan={2} className={ak.emptyState}>
                  {q.status === 'error' ? q.message : 'Đang tải dữ liệu...'}
                </td>
              </tr>
            ) : (
              <>
                <tr>
                  <td className={cx(ak.cellStrong, ak.colText)}>I. THU</td>
                  <td className={cx(ak.right, ak.cellStrong)}>{money(r.totalIncome)}</td>
                </tr>
                <tr>
                  <td className={ak.colText}>Thu vé phơi (tiền mặt + chuyển khoản)</td>
                  <td className={ak.right}>{money(r.ticketRevenue)}</td>
                </tr>
                <tr>
                  <td className={ak.colText}>Đại lý đã nộp</td>
                  <td className={ak.right}>{r.agentPaid == null ? <span className={ak.cellSub}>Chưa gồm tiền đại lý nộp</span> : money(r.agentPaid)}</td>
                </tr>
                <tr>
                  <td className={cx(ak.cellStrong, ak.colText)}>II. CHI</td>
                  <td className={cx(ak.right, ak.cellStrong)}>{money(r.totalExpense)}</td>
                </tr>
                {[...byGroup.entries()].map(([group, lines]) => (
                  <Fragment key={group}>
                    <tr>
                      <td className={cx(ak.colText, ak.cellStrong)} style={{ paddingLeft: 24 }}>
                        {group}
                      </td>
                      <td className={ak.right}>{money(lines.reduce((s, l) => s + l.amount, 0))}</td>
                    </tr>
                    {lines.map((l, i) => (
                      <tr key={`${group}-${i}`}>
                        <td className={ak.colText} style={{ paddingLeft: 44 }}>
                          {l.categoryName}
                        </td>
                        <td className={ak.right}>{money(l.amount)}</td>
                      </tr>
                    ))}
                  </Fragment>
                ))}
                <tr>
                  <td className={ak.colText} style={{ paddingLeft: 24 }}>
                    Chi từ tiền ứng (phần tài xế đã tiêu)
                  </td>
                  <td className={ak.right}>{money(r.advanceSpent)}</td>
                </tr>
                <tr>
                  <td className={cx(ak.cellStrong, ak.colText)}>III. LÃI / LỖ (I − II)</td>
                  <td className={cx(ak.right, ak.cellStrong, r.profit < 0 && ak.textRed)}>{money(r.profit)}</td>
                </tr>
              </>
            )}
          </tbody>
        </table>
      </SectionBlock>
      <Note>
        Số liệu tính đến thời điểm xem nên có thể tăng khi phơi đóng băng muộn. Báo cáo theo trạm có thể cộng dồn lớn hơn tổng chung vì phơi đi qua hai trạm
        hiện ở cả hai. Nhật ký nhiên liệu không cộng vào chi để khỏi cộng đôi với phiếu chi.
      </Note>
    </>
  );
}
