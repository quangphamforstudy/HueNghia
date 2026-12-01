import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  advanceTotals,
  blankExpense,
  closingApi,
  collectExpenses,
  formatThousands,
  isAdvanceAdjustment,
  isShiftEmpty,
  parseThousands,
  shiftDiff,
  shiftPayable,
  validateShiftForm,
  closingQueries,
} from '@/entities/closing';
import { shiftCanClose, shiftVisible } from '@/entities/closing';
import type { ExpenseDraft, ShiftClosing, ShiftField, ShiftReport } from '@/entities/closing';
import { isRootAdmin, useSession } from '@/entities/session';
import { dataOr, describeError, useQuery } from '@/shared/api';
import { formatDateTime, formatMoney } from '@/shared/lib';
import { cx, DateInput, showToast } from '@/shared/ui';
import s from './ShiftPage.module.css';

const signed = (n: number) => (n > 0 ? `+${formatMoney(n)}` : formatMoney(n));
const neg = (n: number) => (n < 0 ? s.neg : undefined);

/** Ô nhập tiền theo NGHÌN: đuôi ".000đ" cố định, tự chèn dấu chấm khi gõ, cho nhập số ÂM (S8). */
function ThousandInput({ id, value, onChange, error, label }: { id: string; value: string; onChange: (v: string) => void; error?: string; label: string }) {
  return (
    <div>
      <div className={s.inWrap}>
        <input
          id={id}
          aria-label={label}
          aria-invalid={error ? true : undefined}
          className={cx(error && s.inErr)}
          inputMode="numeric"
          autoComplete="off"
          placeholder="0"
          value={value}
          onChange={(e) => onChange(formatThousands(e.target.value))}
        />
        <span className={s.suffix}>.000đ</span>
      </div>
      {error && <p className={s.fieldErr}>{error}</p>}
    </div>
  );
}

/** Thời điểm kết ca: ngày một dòng, giờ xuống dòng dưới nhỏ và xám (cùng kiểu cột thời gian ở trang Lịch sử); không có (bản ghi cũ) → "—". */
function Stamp({ at }: { at: number | null }) {
  if (at == null) return <span className={s.muted}>—</span>;
  const [date = '—', time = ''] = formatDateTime(at).split(' ');
  return (
    <>
      <div>{date}</div>
      <div className={s.muted}>{time}</div>
    </>
  );
}

function HistoryTable({ rows, filtered }: { rows: readonly ShiftClosing[]; filtered: boolean }) {
  if (!rows.length) return <p className={s.empty}>{filtered ? 'Không có lần kết ca nào trong khoảng ngày đã chọn.' : 'Chưa có lần kết ca nào.'}</p>;
  return (
    <div className={s.scroll}>
      <table className={cx(s.tbl, s.hist)}>
        {/* 12 cột chia theo % (table-layout: fixed) để bảng vừa khung, không cần thanh trượt ngang; tổng = 100. */}
        <colgroup>
          {[4, 9, 9, 9, 6, 9, 9, 8, 11, 9, 9, 8].map((w, i) => (
            <col key={i} style={{ width: `${w}%` }} />
          ))}
        </colgroup>
        <thead>
          <tr>
            <th>STT</th>
            <th>Vào lúc</th>
            <th>Ra lúc</th>
            <th>Trạm</th>
            <th>Vé bán / đặt</th>
            <th>Tiền mặt</th>
            <th>Chuyển khoản</th>
            <th>Chi</th>
            <th>Ứng (đưa / nhận)</th>
            <th>Phải nộp</th>
            <th>Thực tế</th>
            <th>Chênh lệch</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.id} title={r.note || undefined}>
              <td className={cx(s.c, s.num)}>{i + 1}</td>
              <td className={cx(s.c, s.num)}>
                <Stamp at={r.periodFrom} />
              </td>
              <td className={cx(s.c, s.num)}>
                <Stamp at={r.closedAt} />
                {r.closedOnBehalfByName && (
                  <div className={s.muted}>
                    {r.userName}, kết thay bởi {r.closedOnBehalfByName}
                  </div>
                )}
                {r.isLegacy && <div className={s.muted}>bản ghi cũ</div>}
              </td>
              <td className={s.c}>{r.stationName || '—'}</td>
              <td className={cx(s.c, s.num)}>
                {r.soldTicketCount} / {r.bookedTicketCount}
              </td>
              <td className={cx(s.r, s.num, neg(r.cashAmount))}>{formatMoney(r.cashAmount)}</td>
              <td className={cx(s.r, s.num, neg(r.transferAmount))}>{formatMoney(r.transferAmount)}</td>
              <td className={cx(s.r, s.num)}>{formatMoney(r.expenseAmount)}</td>
              <td className={cx(s.r, s.num)}>
                {formatMoney(r.advanceGivenAmount)} / {formatMoney(r.advanceReturnedAmount)}
              </td>
              <td className={cx(s.r, s.num, neg(r.payableAmount))}>{formatMoney(r.payableAmount)}</td>
              <td className={cx(s.r, s.num)}>{formatMoney(r.actualCash + r.actualTransfer)}</td>
              <td className={cx(s.r, s.num, r.diffAmount !== 0 && s.neg)}>{r.diffAmount === 0 ? 'Khớp' : signed(r.diffAmount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Form + báo cáo của một nhân viên. key theo userId để đổi người là form về trống. */
function ShiftForm({ report, onBehalf, onDone }: { report: ShiftReport; onBehalf: boolean; onDone: () => void }) {
  const [cash, setCash] = useState('');
  const [transfer, setTransfer] = useState('');
  const [expenses, setExpenses] = useState<ExpenseDraft[]>([blankExpense()]);
  const [note, setNote] = useState('');
  const [ack, setAck] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<ShiftField, string>>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const picked = collectExpenses(expenses);
  const expenseTotal = picked.items.reduce((a, e) => a + e.amount, 0);
  const adv = advanceTotals(report.advances);
  const payable = shiftPayable(report, expenseTotal);
  const actualCash = parseThousands(cash);
  const actualTransfer = parseThousands(transfer);
  const entered = actualCash != null && actualTransfer != null;
  const actualTotal = (actualCash ?? 0) + (actualTransfer ?? 0);
  const diff = shiftDiff(actualCash ?? 0, actualTransfer ?? 0, payable);

  const setExpense = (i: number, patch: Partial<ExpenseDraft>) => setExpenses((list) => list.map((e, j) => (j === i ? { ...e, ...patch } : e)));

  const submit = async () => {
    const errs = validateShiftForm({ actualCash: cash, actualTransfer: transfer, ack, note, onBehalf, staffChosen: true });
    setErrors(errs);
    setSubmitError(null);
    if (Object.keys(errs).length) return;
    if (picked.error) return setSubmitError(picked.error);
    if (isShiftEmpty(report, picked.items.length)) return setSubmitError('Không có dòng nào để kết ca (chưa có tiền, vé, tiền ứng hay khoản chi).');
    setPending(true);
    try {
      const rec = await closingApi.confirmShift({
        actualCash: actualCash as number,
        actualTransfer: actualTransfer as number,
        expenses: picked.items,
        note,
        onBehalfOfUserId: onBehalf ? report.userId : null,
      });
      showToast(`Đã kết ca: phải nộp ${formatMoney(rec.payableAmount)}` + (rec.diffAmount !== 0 ? ` (chênh lệch ${signed(rec.diffAmount)})` : ' — khớp'));
      onDone();
    } catch (e) {
      setSubmitError(describeError(e));
      setPending(false);
    }
  };

  const vis = shiftVisible(report);
  const canClose = shiftCanClose(report);
  const stationCash = report.stations.reduce((a, x) => a + x.cashAmount, 0);
  const stationTransfer = report.stations.reduce((a, x) => a + x.transferAmount, 0);

  return (
    <>
      <div className={s.stats}>
        {vis.sold && (
          <div className={s.stat}>
            <span>Vé đã bán</span>
            <b>{report.soldTicketCount}</b>
          </div>
        )}
        {vis.booked && (
          <div className={s.stat}>
            <span>Vé đã đặt</span>
            <b>{report.bookedTicketCount}</b>
          </div>
        )}
        {vis.money && (
          <>
            <div className={s.stat}>
              <span>Tiền mặt</span>
              <b className={neg(report.cashAmount)}>{formatMoney(report.cashAmount)}</b>
            </div>
            <div className={s.stat}>
              <span>Chuyển khoản</span>
              <b className={neg(report.transferAmount)}>{formatMoney(report.transferAmount)}</b>
            </div>
          </>
        )}
        {vis.sold && (
          <div className={cx(s.stat, s.statSoft)} title="Chỉ để xem — không vào đối soát">
            <span>Cọc đã nộp</span>
            <b>{formatMoney(report.depositPrepaidAmount)}</b>
            <small>Chỉ hiển thị</small>
          </div>
        )}
      </div>

      {!canClose && <div className={s.banner}>Bạn không có khóa Bán / Đặt vé hay Khởi hành xe và không còn dòng chưa kết — không có ca để kết.</div>}

      {vis.money && (
        <section className={s.card}>
          <h2 className={s.cardTitle}>Thu theo trạm</h2>
          {report.stations.length === 0 ? (
            <p className={s.empty}>Chưa có dòng tiền nào cần đối soát trong kỳ này.</p>
          ) : (
            <div className={s.scroll}>
              <table className={s.tbl}>
                <thead>
                  <tr>
                    <th>Trạm</th>
                    <th>Vé bán</th>
                    <th>Tiền mặt</th>
                    <th>Chuyển khoản</th>
                    <th>Cộng</th>
                  </tr>
                </thead>
                <tbody>
                  {report.stations.map((r) => (
                    <tr key={r.stationId}>
                      <td>{r.stationName}</td>
                      <td className={cx(s.c, s.num)}>{r.soldTicketCount}</td>
                      <td className={cx(s.r, s.num, neg(r.cashAmount))}>{formatMoney(r.cashAmount)}</td>
                      <td className={cx(s.r, s.num, neg(r.transferAmount))}>{formatMoney(r.transferAmount)}</td>
                      <td className={cx(s.r, s.num, neg(r.cashAmount + r.transferAmount))}>{formatMoney(r.cashAmount + r.transferAmount)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td>Tổng</td>
                    <td className={cx(s.c, s.num)}>{report.stations.reduce((a, x) => a + x.soldTicketCount, 0)}</td>
                    <td className={cx(s.r, s.num, neg(stationCash))}>{formatMoney(stationCash)}</td>
                    <td className={cx(s.r, s.num, neg(stationTransfer))}>{formatMoney(stationTransfer)}</td>
                    <td className={cx(s.r, s.num, neg(stationCash + stationTransfer))}>{formatMoney(stationCash + stationTransfer)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </section>
      )}

      {vis.advance && (
        <section className={s.card}>
          <h2 className={s.cardTitle}>Tiền ứng cho tài xế</h2>
          {report.advances.length === 0 ? (
            <p className={s.empty}>Không có khoản ứng nào chưa đối soát.</p>
          ) : (
            <div className={s.scroll}>
              <table className={s.tbl}>
                <thead>
                  <tr>
                    <th>Phơi</th>
                    <th>Khoản</th>
                    <th>Số tiền</th>
                  </tr>
                </thead>
                <tbody>
                  {report.advances.map((a) => {
                    // Ảnh hưởng lên số phải nộp: đã đưa trừ, nhận lại cộng; dòng chênh có thể ÂM nên dấu đảo theo amount.
                    const effect = a.kind === 'given' ? -a.amount : a.amount;
                    const adj = isAdvanceAdjustment(a);
                    return (
                      <tr key={`${a.tripId}-${a.kind}-${a.revision}`}>
                        <td>{a.tripLabel || `Phơi #${a.tripId}`}</td>
                        <td>
                          {a.kind === 'given' ? 'Đã đưa tài xế (trừ)' : 'Nhận lại từ tài xế (cộng)'}
                          {adj && <div className={s.muted}>Chênh do sửa — bản {a.revision}</div>}
                        </td>
                        <td className={cx(s.r, s.num, effect < 0 && s.neg)}>
                          {effect > 0 ? `+${formatMoney(effect)}` : effect < 0 ? `−${formatMoney(-effect)}` : formatMoney(0)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <section className={s.card}>
        <h2 className={s.cardTitle}>Chi trong ca</h2>
        <div className={s.scroll}>
          <table className={s.tbl}>
            <thead>
              <tr>
                <th>Lý do chi</th>
                <th style={{ width: 200 }}>Số tiền chi</th>
                <th>Người duyệt</th>
                <th style={{ width: 40 }} />
              </tr>
            </thead>
            <tbody>
              {expenses.map((e, i) => (
                <tr key={i}>
                  <td>
                    <input
                      className={s.in}
                      aria-label={`Lý do chi ${i + 1}`}
                      value={e.reason}
                      placeholder="Lý do chi"
                      onChange={(ev) => setExpense(i, { reason: ev.target.value })}
                    />
                  </td>
                  <td>
                    <div className={s.inWrap} style={{ width: '100%' }}>
                      <input
                        aria-label={`Số tiền chi ${i + 1}`}
                        inputMode="numeric"
                        placeholder="0"
                        value={e.amount}
                        onChange={(ev) => setExpense(i, { amount: formatThousands(ev.target.value, false) })}
                      />
                      <span className={s.suffix}>.000đ</span>
                    </div>
                  </td>
                  <td>
                    <input
                      className={s.in}
                      aria-label={`Người duyệt ${i + 1}`}
                      value={e.approver}
                      placeholder="Người duyệt"
                      onChange={(ev) => setExpense(i, { approver: ev.target.value })}
                    />
                  </td>
                  <td className={s.c}>
                    <button
                      type="button"
                      className={s.rm}
                      title="Xóa dòng"
                      aria-label={`Xóa dòng chi ${i + 1}`}
                      onClick={() => setExpenses((l) => (l.length > 1 ? l.filter((_, j) => j !== i) : [blankExpense()]))}
                    >
                      ✕
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button type="button" className={s.addBtn} onClick={() => setExpenses((l) => [...l, blankExpense()])}>
          + Thêm dòng chi
        </button>
      </section>

      <section className={s.card}>
        <h2 className={s.cardTitle}>Đối soát</h2>
        <div className={s.rec}>
          <div className={cx(s.recRow, s.recSub)}>
            <span>Tiền mặt + Chuyển khoản</span>
            <span className={cx(s.recVal, neg(report.cashAmount + report.transferAmount))}>{formatMoney(report.cashAmount + report.transferAmount)}</span>
          </div>
          <div className={cx(s.recRow, s.recSub)}>
            <span>− Chi</span>
            <span className={s.recVal}>{formatMoney(expenseTotal)}</span>
          </div>
          {vis.advance && (
            <>
              <div className={cx(s.recRow, s.recSub)}>
                <span>− Tiền ứng đã đưa tài xế</span>
                <span className={s.recVal}>{formatMoney(adv.given)}</span>
              </div>
              <div className={cx(s.recRow, s.recSub)}>
                <span>+ Tiền ứng nhận lại</span>
                <span className={s.recVal}>{formatMoney(adv.returned)}</span>
              </div>
            </>
          )}
          <div className={cx(s.recRow, s.recStrong)}>
            <span>Số phải nộp theo hệ thống</span>
            <span className={cx(s.recVal, neg(payable))}>{formatMoney(payable)}</span>
          </div>
          <div className={s.recRow}>
            <label htmlFor="shiftActualCash">
              Tiền mặt kiểm đếm thực tế <span className={s.req}>*</span>
            </label>
            <ThousandInput id="shiftActualCash" label="Tiền mặt thực tế (nghìn đồng)" value={cash} onChange={setCash} error={errors.actualCash} />
          </div>
          <div className={s.recRow}>
            <label htmlFor="shiftActualTransfer">
              Chuyển khoản xác nhận thực tế <span className={s.req}>*</span>
            </label>
            <ThousandInput
              id="shiftActualTransfer"
              label="Chuyển khoản thực tế (nghìn đồng)"
              value={transfer}
              onChange={setTransfer}
              error={errors.actualTransfer}
            />
          </div>
          <div className={cx(s.recRow, s.recStrong)}>
            <span>Tổng thực tế</span>
            <span className={cx(s.recVal, neg(actualTotal))}>{formatMoney(actualTotal)}</span>
          </div>
        </div>
        <div className={cx(s.diff, !entered ? s.diffIdle : diff === 0 ? s.diffOk : s.diffWarn)} role="status">
          {!entered ? 'Nhập tiền thực tế để đối soát' : diff === 0 ? 'KHỚP — không có chênh lệch' : `CHÊNH LỆCH: ${signed(diff)}`}
        </div>
        <div className={s.note}>
          <label htmlFor="shiftNote">Ghi chú {onBehalf && <span className={s.req}>*</span>}</label>
          <textarea id="shiftNote" value={note} onChange={(e) => setNote(e.target.value)} placeholder={onBehalf ? 'Lý do kết thay' : 'Ghi chú'} />
          {errors.note && (
            <p className={s.fieldErr} style={{ textAlign: 'left' }}>
              {errors.note}
            </p>
          )}
        </div>
        <label className={s.check}>
          <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
          Tôi đã kiểm tra và xác nhận số liệu đối soát ở trên là chính xác
        </label>
        {errors.ack && (
          <p className={s.fieldErr} style={{ textAlign: 'left' }}>
            {errors.ack}
          </p>
        )}
        <div className={s.actions}>
          {submitError && (
            <span className={s.submitErr} role="alert">
              {submitError}
            </span>
          )}
          <button type="button" className={s.primary} disabled={pending || !canClose} aria-busy={pending || undefined} onClick={() => void submit()}>
            {pending ? 'Đang kết ca…' : 'Xác nhận kết ca'}
          </button>
        </div>
      </section>
    </>
  );
}

/**
 * Kết ca (ERD_KetCa, giai đoạn 3) — tổng kết của MỘT nhân viên từ lần kết ca trước, không gắn phơi nào (khác Kết phơi = đóng băng một phơi).
 * Báo cáo tính sống ở backend (tiền theo người thu, số vé đếm đúng một lần, tiền ứng của người có assign_depart_reopen); nhân viên chỉ nhập
 * tiền thực tế, các khoản chi và ghi chú rồi xác nhận. Admin gốc được chọn nhân viên đã khóa / nghỉ việc còn mục chưa kết để kết thay (S13).
 * Route /dat-ve/ket-ca, mở từ menu tài khoản của thanh trên (widgets/booking-layout).
 */
export function ShiftPage() {
  const session = useSession();
  const isRoot = !!session && isRootAdmin(session);
  // ?behalf=<user_id> (từ chuông ở header) mở sẵn ca của nhân viên cần kết thay — chỉ admin gốc.
  const [params] = useSearchParams();
  const [behalfId, setBehalfId] = useState<string | null>(() => (isRoot ? params.get('behalf') || null : null));
  // Đang ở trang Kết ca mà bấm chuông cũng đổi ?behalf= → đồng bộ lại (state khởi tạo chỉ chạy một lần). Làm ngay lúc render khi
  // tham số đổi so với lần trước (không cần effect + một lượt vẽ thêm).
  const behalfParam = params.get('behalf');
  const syncKey = `${isRoot}|${behalfParam ?? ''}`;
  const [prevSyncKey, setPrevSyncKey] = useState(syncKey);
  if (syncKey !== prevSyncKey) {
    setPrevSyncKey(syncKey);
    if (isRoot) setBehalfId(behalfParam || null);
  }
  const reportQ = useQuery(closingQueries.shiftReport(behalfId));
  // Lọc Lịch sử kết ca theo ngày (giờ VN, gồm hai đầu). Khoảng ngược (từ > đến) thì chưa lọc, chỉ báo lỗi dưới ô ngày.
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const rangeBad = from !== '' && to !== '' && from > to;
  const filtered = !rangeBad && (from !== '' || to !== '');
  const historyQ = useQuery(closingQueries.shiftHistory(rangeBad ? { from: '', to: '' } : { from, to }));
  const pendingQ = useQuery(closingQueries.pendingStaff(isRoot));
  const pending = dataOr(pendingQ, []);
  const history = dataOr(historyQ, []);
  // Sau khi kết ca xong: tải lại báo cáo (về rỗng), lịch sử, danh sách chờ; form mới nhờ đổi key.
  const [round, setRound] = useState(0);
  const done = () => {
    setRound((n) => n + 1);
    reportQ.reload();
    historyQ.reload();
    pendingQ.reload();
  };

  return (
    <div className={s.page}>
      <div className={s.wrap}>
        <div className={s.head}>
          <div>
            <h1>Kết ca</h1>
            <p>
              {reportQ.status === 'success' && reportQ.data.periodFrom != null ? `Từ ${formatDateTime(reportQ.data.periodFrom)} đến nay` : 'Từ đầu đến nay'}
            </p>
          </div>
          {reportQ.status === 'success' && (
            <div className={s.who}>
              <b>{reportQ.data.userName}</b>
              <span>Trạm: {reportQ.data.stationName || '—'}</span>
            </div>
          )}
        </div>

        {isRoot && pending.length > 0 && (
          <section className={s.card}>
            <h2 className={s.cardTitle}>Kết ca thay</h2>
            <div className={s.behalf}>
              <label htmlFor="behalfSel">Nhân viên:</label>
              <select id="behalfSel" value={behalfId ?? ''} onChange={(e) => setBehalfId(e.target.value || null)}>
                <option value="">— Ca của chính tôi —</option>
                {pending.map((p) => (
                  <option key={p.userId} value={p.userId}>
                    {p.name} ({p.code}) — {p.reason === 'locked' ? 'tài khoản bị khóa' : 'đã nghỉ việc'}
                  </option>
                ))}
              </select>
            </div>
            {behalfId && <div className={s.banner}>Đang kết ca thay cho nhân viên khác — bắt buộc ghi chú.</div>}
          </section>
        )}

        {reportQ.status === 'loading' && <div className={s.loading}>Đang tính báo cáo kết ca…</div>}
        {reportQ.status === 'error' && <div className={s.error}>{reportQ.message}</div>}
        {reportQ.status === 'success' && <ShiftForm key={`${reportQ.data.userId}-${round}`} report={reportQ.data} onBehalf={behalfId != null} onDone={done} />}

        <section className={s.card}>
          <h2 className={s.cardTitle}>
            Lịch sử kết ca của bạn
            {historyQ.status === 'success' && <small>{filtered ? `${history.length} lần trong khoảng đã chọn (tối đa 500)` : `${history.length} lần gần nhất (tối đa 50)`}</small>}
          </h2>
          <div className={s.histFilter}>
            <div className={s.histField}>
              <label htmlFor="shiftFrom">Từ ngày</label>
              <DateInput id="shiftFrom" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} title="Để trống = không giới hạn" />
            </div>
            <div className={s.histField}>
              <label htmlFor="shiftTo">Đến ngày</label>
              <DateInput id="shiftTo" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} title="Để trống = không giới hạn" />
            </div>
            <button
              type="button"
              className={s.histClear}
              disabled={!from && !to}
              onClick={() => {
                setFrom('');
                setTo('');
              }}
            >
              Bỏ lọc
            </button>
          </div>
          {rangeBad && <p className={s.histErr} role="alert">Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.</p>}
          {historyQ.status === 'loading' ? (
            <p className={s.empty}>Đang tải…</p>
          ) : historyQ.status === 'error' ? (
            <p className={s.empty}>{historyQ.message}</p>
          ) : (
            <HistoryTable rows={history} filtered={filtered} />
          )}
        </section>
      </div>
    </div>
  );
}
