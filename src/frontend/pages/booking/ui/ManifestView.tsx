import { advanceShortfall, isDeltaEmpty, moneyShort, pendingDelta, pivotDenominations } from '@/entities/closing';
import type { Advance, DepartPreview, RoadsideGuest, ReopenEvent, Totals, TripManifest, TripPart, TripSummary } from '@/entities/closing';
import { formatDate, formatDateTime, formatMoney, useNow } from '@/shared/lib';
import { cx } from '@/shared/ui';
import s from './Lifecycle.module.css';

const signed = (n: number) => (n > 0 ? `+${formatMoney(n)}` : formatMoney(n));
const signedInt = (n: number) => (n > 0 ? `+${n}` : String(n));
const tone = (n: number) => (n < 0 ? s.neg : undefined);

/** "Thông tin chuyến": tuyến + biển số nổi bật, dưới là 2 cột — kíp xe | mốc thời gian (trip-meta-box của bản cũ). */
export function TripInfoBox({
  label,
  plate,
  driver,
  helper,
  date,
  time,
  metaLabel,
  metaValue,
}: {
  label: string;
  plate: string;
  driver: string;
  helper: string;
  date: string;
  time: string;
  metaLabel: string;
  metaValue: string;
}) {
  const item = (k: string, v: string) => (
    <div className={s.tripItem}>
      <span>{k}</span>
      <span>{v}</span>
    </div>
  );
  return (
    <div className={s.tripBox}>
      <div className={s.tripHead}>
        <span className={s.tripRoute}>{label}</span>
        <span className={s.tripPlate}>{plate || '—'}</span>
      </div>
      <div className={s.tripCols}>
        <div className={s.tripCol}>
          {item('Tài xế', driver || '—')}
          {item('Phụ xe', helper || '—')}
        </div>
        <div className={s.tripCol}>
          {item('Khởi hành', `${formatDate(date)} • ${time || '—'}`)}
          {item(metaLabel, metaValue)}
        </div>
      </div>
    </div>
  );
}

/** "Chi tiết mệnh giá": mỗi trạm 2 dòng (số vé / số tiền) × (RƯỚC, FREE, từng mệnh giá, ĐẠI LÝ, TỔNG). Đại lý tự thu nên KHÔNG cộng vào TỔNG (P3). */
export function DenominationGrid({ summary }: { summary: TripSummary }) {
  const grid = pivotDenominations(summary.denominations);
  if (!grid.rows.length) return <p className={s.empty}>Chưa có dữ liệu mệnh giá.</p>;
  const hasAgent = grid.rows.some((r) => r.agent.count > 0);
  return (
    <div className={s.scroll}>
      <table className={cx(s.tbl, s.grid)}>
        <thead>
          <tr>
            <th>Trạm</th>
            <th>Rước</th>
            <th>Free</th>
            {grid.prices.map((p) => (
              <th key={p}>{moneyShort(p)}</th>
            ))}
            {hasAgent && <th title="Vé đại lý — đại lý tự thu, không tính doanh thu phơi">Đại lý</th>}
            <th>Tổng</th>
          </tr>
        </thead>
        {grid.rows.map((r) => {
          const cells = [r.roadside, r.free, ...grid.prices.map((p) => r.byPrice[p]), ...(hasAgent ? [r.agent] : []), r.total];
          return (
            <tbody key={r.stationId}>
              <tr className={s.cnt}>
                <td className={s.st} rowSpan={2}>
                  {r.stationName}
                </td>
                {cells.map((c, i) => (
                  <td key={i} className={c && c.count ? undefined : s.zero}>
                    {c?.count ?? 0}
                  </td>
                ))}
              </tr>
              <tr className={s.amt}>
                {cells.map((c, i) => (
                  <td key={i} className={c && c.amount ? undefined : s.zero}>
                    {c && c.amount ? moneyShort(c.amount) : 0}
                  </td>
                ))}
              </tr>
            </tbody>
          );
        })}
      </table>
    </div>
  );
}

type Pair = [label: string, value: string, tone?: string];

/** Bảng 4 cột cố định (nhãn / giá trị × 2); hàng cuối "Tổng tiền" nổi bật. */
function PairTable({ pairs, total }: { pairs: Pair[]; total?: [string, string] }) {
  const rows: Array<[Pair, Pair | undefined]> = [];
  for (let i = 0; i < pairs.length; i += 2) rows.push([pairs[i], pairs[i + 1]]);
  return (
    <table className={cx(s.tbl, s.sum)}>
      <tbody>
        {rows.map(([a, b]) => (
          <tr key={a[0]}>
            <td className={s.lab}>{a[0]}</td>
            <td className={cx(s.val, a[2])}>{a[1]}</td>
            <td className={s.lab}>{b?.[0] ?? ''}</td>
            <td className={cx(s.val, b?.[2])}>{b?.[1] ?? ''}</td>
          </tr>
        ))}
        {total && (
          <tr className={s.grand}>
            <td className={s.lab} colSpan={3}>
              {total[0]}
            </td>
            <td className={s.val}>{total[1]}</td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

/** Tóm tắt dưới lưới: Số vé / Chưa thu / Khách rước đường / Đã thu / Vé trạm / Tiền mặt / Vé đại lý / Chuyển khoản + Tổng tiền (không gồm vé đại lý). */
export function SummaryTable({ totals }: { totals: Totals }) {
  return (
    <PairTable
      pairs={[
        ['Số vé', String(totals.ticketCount)],
        ['Chưa thu', formatMoney(totals.unpaidAmount), totals.unpaidAmount > 0 ? s.neg : undefined],
        ['Khách rước đường', String(totals.roadsidePassengerCount)],
        ['Đã thu', formatMoney(totals.paidAmount)],
        ['Vé trạm', String(totals.stationTicketCount)],
        ['Tiền mặt (ròng)', formatMoney(totals.cashAmount), tone(totals.cashAmount)],
        ['Vé đại lý', `${totals.agentTicketCount} • ${formatMoney(totals.agentAmount)}`],
        ['Chuyển khoản (ròng)', formatMoney(totals.transferAmount), tone(totals.transferAmount)],
      ]}
      total={['Tổng tiền', formatMoney(totals.totalAmount)]}
    />
  );
}

export function RoadsideTable({ guests }: { guests: readonly RoadsideGuest[] }) {
  if (!guests.length) return <p className={s.empty}>Chưa có khách rước đường.</p>;
  return (
    <div className={s.scroll}>
      <table className={s.tbl}>
        <thead>
          <tr>
            <th>STT</th>
            <th>Họ và tên</th>
            <th>SĐT</th>
            <th>Trạm đi</th>
            <th>Trạm đến</th>
            <th>Điểm rước</th>
            <th>Số ghế</th>
            <th>Thành tiền</th>
          </tr>
        </thead>
        <tbody>
          {guests.map((g, i) => (
            <tr key={i}>
              <td className={cx(s.c, s.num)}>{i + 1}</td>
              <td className={s.nw}>{g.customerName || '—'}</td>
              <td className={cx(s.num, s.nw)}>{g.phone || '—'}</td>
              <td>{g.firstStop || '—'}</td>
              <td>{g.lastStop || '—'}</td>
              <td>{g.pickupLocation || '—'}</td>
              <td className={cx(s.c, s.num, s.nw)}>{g.seatCodes.join(', ') || g.seatCount}</td>
              <td className={cx(s.r, s.num, s.nw)}>
                {formatMoney(g.amount)}
                {g.isAgentTicket && <span className={s.muted}> (đại lý)</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const partLabel = (p: TripPart) =>
  p.type === 'BASE' ? 'Phần gốc (lúc khởi hành)' : p.type === 'REOPEN' ? `Re-open #${p.reopenSeq}` : 'Điều chỉnh (dữ liệu cũ)';

/** Lịch sử thay đổi của phơi = các trip_part: phần gốc lúc Khởi hành + phần chênh mỗi lần Đóng Re-open (có thể âm). */
export function PartsTable({ parts, pending }: { parts: readonly TripPart[]; pending: Totals | null }) {
  const row = (key: string, label: React.ReactNode, at: React.ReactNode, by: string, t: Totals, base: boolean) => {
    const m = (n: number) => (base ? formatMoney(n) : signed(n));
    return (
      <tr key={key}>
        <td>{label}</td>
        <td className={cx(s.num, s.nw)}>{at}</td>
        <td className={s.nw}>{by}</td>
        <td className={cx(s.c, s.num, tone(t.ticketCount))}>{base ? t.ticketCount : signedInt(t.ticketCount)}</td>
        <td className={cx(s.r, s.num, s.nw, tone(t.totalAmount))}>{m(t.totalAmount)}</td>
        <td className={cx(s.r, s.num, s.nw, tone(t.paidAmount))}>{m(t.paidAmount)}</td>
        <td className={cx(s.r, s.num, s.nw, tone(t.cashAmount))}>{m(t.cashAmount)}</td>
        <td className={cx(s.r, s.num, s.nw, tone(t.transferAmount))}>{m(t.transferAmount)}</td>
      </tr>
    );
  };
  return (
    <div className={s.scroll}>
      <table className={s.tbl}>
        <thead>
          <tr>
            <th>Phần</th>
            <th>Thời gian</th>
            <th>Người chụp</th>
            <th>Vé</th>
            <th>Tổng tiền</th>
            <th>Đã thu</th>
            <th>Tiền mặt</th>
            <th>Chuyển khoản</th>
          </tr>
        </thead>
        <tbody>
          {parts.map((p) =>
            row(
              String(p.id),
              <>
                {partLabel(p)}
                {p.settledTicketCount > 0 && (
                  <span className={s.sub}>
                    Thu nốt {p.settledTicketCount} vé đặt trước • {formatMoney(p.settledAmount)}
                  </span>
                )}
              </>,
              formatDateTime(p.capturedAt),
              p.capturedByName || '—',
              p.totals,
              p.type === 'BASE',
            ),
          )}
          {pending &&
            row(
              'pending',
              <>
                Đang Re-open <span className={cx(s.chip, s.chipOpen)}>Chưa chụp</span>
              </>,
              <span className={s.muted}>tạm tính</span>,
              '—',
              pending,
              false,
            )}
        </tbody>
      </table>
    </div>
  );
}

export function ReopenTable({ reopens }: { reopens: readonly ReopenEvent[] }) {
  return (
    <div className={s.scroll}>
      <table className={s.tbl}>
        <thead>
          <tr>
            <th>Lần</th>
            <th>Mở lúc</th>
            <th>Người mở</th>
            <th>Lý do</th>
            <th>Đóng lúc</th>
            <th>Trạng thái</th>
          </tr>
        </thead>
        <tbody>
          {reopens.map((r) => (
            <tr key={r.id}>
              <td className={cx(s.c, s.num)}>#{r.seq}</td>
              <td className={cx(s.num, s.nw)}>{formatDateTime(r.openedAt)}</td>
              <td className={s.nw}>{r.openedByName || '—'}</td>
              <td>{r.reason}</td>
              <td className={cx(s.num, s.nw)}>{r.closedAt ? formatDateTime(r.closedAt) : '—'}</td>
              <td className={s.c}>
                <span className={cx(s.chip, r.status === 'OPEN' ? s.chipOpen : s.chipClosed)}>{r.status === 'OPEN' ? 'Đang mở' : 'Đã đóng'}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Tiền ứng cho tài xế: đã đưa, nhận lại, phần thiếu (= chi thực của phơi, công ty chịu). Chưa nhận lại thì nhắc theo dõi (ERD_KetPhoi O1). */
export function AdvanceBox({ advance }: { advance: Advance }) {
  if (advance.givenAmount <= 0 && !advance.returned) return <p className={s.empty}>Phơi này không ứng tiền cho tài xế.</p>;
  const r = advance.returned;
  const short = advanceShortfall(advance);
  if (!r) {
    return (
      <table className={cx(s.tbl, s.sum)}>
        <tbody>
          <tr>
            <td className={s.lab}>Đã đưa tài xế</td>
            <td className={s.val}>{formatMoney(advance.givenAmount)}</td>
            <td className={s.lab}>Nhận lại</td>
            <td className={cx(s.val, s.txt)}>
              <span className={cx(s.chip, s.chipPending)}>Chưa nhận lại tiền ứng</span>
            </td>
          </tr>
        </tbody>
      </table>
    );
  }
  return (
    <PairTable
      pairs={[
        ['Đã đưa tài xế', formatMoney(advance.givenAmount)],
        ['Tài xế giao lại', formatMoney(r.returnedAmount)],
        ['Thiếu (chi thực của phơi)', formatMoney(short), short > 0 ? s.neg : undefined],
        ['Lý do thiếu', r.shortfallReason || '—', s.txt],
        ['Người nhận lại', r.receivedByName || '—', s.txt],
        ['Lúc nhận', `${formatDateTime(r.receivedAt)}${r.revision > 1 ? ` (sửa ${r.revision - 1} lần)` : ''}`, s.txt],
      ]}
    />
  );
}

/** Xem trước phơi trong modal Khởi hành (số liệu sống, chưa có phơi). */
export function PreviewBody({ p }: { p: DepartPreview }) {
  const now = useNow(30_000);
  return (
    <div className={s.body}>
      <TripInfoBox
        label={p.tripLabel}
        plate={p.plate}
        driver={p.driverName}
        helper={p.helperName}
        date={p.departDate}
        time={p.departTime}
        metaLabel="Dự kiến tạo phơi lúc"
        metaValue={formatDateTime(now)}
      />
      <div className={s.section}>
        <h4 className={s.secTitle}>Chi tiết mệnh giá</h4>
        <DenominationGrid summary={p.summary} />
        <SummaryTable totals={p.summary.totals} />
      </div>
    </div>
  );
}

/** Nội dung modal "Xem phơi": trước Đóng băng = số tạm tính + phần chưa chụp; sau Đóng băng = tổng thực tế (trip_closing). */
export function ManifestBody({ m }: { m: TripManifest }) {
  const frozen = m.frozenAt != null;
  const delta = !frozen ? pendingDelta(m) : null;
  const showPending = delta && !isDeltaEmpty(delta) ? delta : null;
  return (
    <div className={s.body}>
      {frozen && (
        <div className={cx(s.banner, s.bannerFrozen)} role="status">
          Đã kết phơi lúc {formatDateTime(m.frozenAt)} bởi {m.frozenByName || '—'}
          {m.frozenNote ? ` — ${m.frozenNote}` : ''}
        </div>
      )}
      <TripInfoBox
        label={m.tripLabel}
        plate={m.plate}
        driver={m.driverName}
        helper={m.helperName}
        date={m.departDate}
        time={m.departTime}
        metaLabel="Tạo phơi lúc"
        metaValue={`${formatDateTime(m.departedAt)} • ${m.departedByName || '—'}`}
      />
      <div className={s.section}>
        <h4 className={s.secTitle}>
          Chi tiết mệnh giá
          {!frozen && <span className={cx(s.chip, s.chipOpen)}>Tạm tính</span>}
        </h4>
        <DenominationGrid summary={m.summary} />
        <SummaryTable totals={m.summary.totals} />
      </div>
      <div className={s.section}>
        <h4 className={s.secTitle}>Tiền ứng cho tài xế</h4>
        <AdvanceBox advance={m.advance} />
      </div>
      <div className={s.section}>
        <h4 className={s.secTitle}>Lịch sử thay đổi</h4>
        <PartsTable parts={m.parts} pending={showPending} />
      </div>
      {m.reopens.length > 0 && (
        <div className={s.section}>
          <h4 className={s.secTitle}>Lịch sử Re-open</h4>
          <ReopenTable reopens={m.reopens} />
        </div>
      )}
      {m.summary.roadside.length > 0 && (
        <div className={s.section}>
          <h4 className={s.secTitle}>Danh sách rước đường</h4>
          <RoadsideTable guests={m.summary.roadside} />
        </div>
      )}
    </div>
  );
}
