import { useState } from 'react';
import { fromBands, fromDayOf, hasBandErrors, MAX_DAY, parkingApi, parkingQueries, quote, toBands, validateBands } from '@/entities/parking';
import type { BandInput } from '@/entities/parking';
import { isApiError, useAction, useQuery } from '@/shared/api';
import { formatDateTime, formatMoney } from '@/shared/lib';
import { Alert, ak, cx, fieldA11y, FieldError, FilterField, Note, SectionBlock, showToast, StatCard, StatsGrid, ThousandField } from '@/shared/ui';
import styles from './ParkingPage.module.css';

const BLANK: BandInput = { throughDay: '', dailyRate: '', discount: '0' };

/**
 * Thiết lập giá: bảng các khoảng ngày nối nhau từ ngày 1, giá mỗi ngày áp cho toàn bộ số ngày gửi, mức giảm trừ một lần; kèm "Tính thử phí".
 * Chỉ người có manage_parking_rates mới sửa được; người khác chỉ xem.
 */
export function RatesPanel({ canEdit }: { canEdit: boolean }) {
  const res = useQuery(parkingQueries.rates());
  const save = useAction();
  const [draft, setDraft] = useState<BandInput[] | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const [days, setDays] = useState('1');

  if (res.status !== 'success') {
    return res.status === 'error' ? (
      <>
        <Alert>{res.message}</Alert>
        <button type="button" className={ak.btn} onClick={res.reload}>
          Thử lại
        </button>
      </>
    ) : (
      <p className={ak.hintInline}>Đang tải dữ liệu...</p>
    );
  }

  const saved = res.data.bands.length ? fromBands(res.data.bands) : [BLANK];
  const rows = draft ?? saved;
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(saved);
  const check = validateBands(rows);
  const invalid = hasBandErrors(check);
  const edit = (next: BandInput[]) => {
    setDraft(next);
    save.setError(null);
  };
  const patch = (i: number, p: Partial<BandInput>) => edit(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const reset = () => {
    setDraft(null);
    setShowErrors(false);
    save.setError(null);
  };
  const submit = async () => {
    setShowErrors(true);
    if (invalid) return;
    const saved = await save.run(async () => {
      try {
        await parkingApi.saveRates(toBands(rows), res.data.version);
      } catch (e) {
        // 409 STALE: người khác vừa sửa bảng giá → bỏ bản nháp, tải lại bản mới nhất (lỗi vẫn hiện để người dùng biết vì sao).
        if (isApiError(e) && e.status === 409 && e.code === 'STALE') {
          reset();
          res.reload();
        }
        throw e;
      }
    });
    if (saved) {
      showToast('Đã lưu bảng giá giữ xe.');
      reset();
      res.reload();
    }
  };

  const dayCount = Number(days);
  const preview = !invalid && /^\d+$/.test(days) && dayCount >= 1 ? quote(toBands(rows), dayCount) : null;
  const meta = res.data.updatedAt ? `Cập nhật ${formatDateTime(res.data.updatedAt)}${res.data.updatedByName ? ` · ${res.data.updatedByName}` : ''}` : 'Chưa thiết lập';

  return (
    <>
      <Note>Mỗi 24 giờ bắt đầu tính một ngày. Giá của khoảng áp dụng cho toàn bộ số ngày gửi; mức giảm chỉ trừ một lần vào tổng phí.</Note>

      <SectionBlock title="Bảng giá giữ xe" count={meta}>
        <table className={ak.table}>
          <thead>
            <tr>
              <th className={ak.colStt}>STT</th>
              <th>Từ ngày</th>
              <th>Đến ngày</th>
              <th>Giá mỗi ngày</th>
              <th>Giảm một lần</th>
              {canEdit && <th className={ak.rowActions}>Thao tác</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => {
              const err = showErrors ? check.rows[i] : {};
              return (
                <tr key={i}>
                  <td className={ak.colStt}>{i + 1}</td>
                  <td className={styles.dayCell}>{fromDayOf(rows, i) ?? '—'}</td>
                  <td className={styles.inputCell}>
                    <input
                      {...fieldA11y(`pkThrough${i}`, err.throughDay)}
                      className={styles.dayInput}
                      aria-label={`Khoảng ${i + 1}: đến ngày`}
                      inputMode="numeric"
                      maxLength={String(MAX_DAY).length}
                      value={row.throughDay}
                      disabled={!canEdit}
                      onChange={(e) => patch(i, { throughDay: e.target.value.replace(/\D/g, '') })}
                    />
                    <FieldError id={`pkThrough${i}`} error={err.throughDay} />
                  </td>
                  <td className={styles.inputCell}>
                    <ThousandField
                      {...fieldA11y(`pkRate${i}`, err.dailyRate)}
                      aria-label={`Khoảng ${i + 1}: giá mỗi ngày`}
                      value={row.dailyRate}
                      disabled={!canEdit}
                      onChange={(v) => patch(i, { dailyRate: v })}
                    />
                    <FieldError id={`pkRate${i}`} error={err.dailyRate} />
                  </td>
                  <td className={styles.inputCell}>
                    <ThousandField
                      {...fieldA11y(`pkDiscount${i}`, err.discount)}
                      aria-label={`Khoảng ${i + 1}: giảm một lần`}
                      value={row.discount}
                      disabled={!canEdit}
                      onChange={(v) => patch(i, { discount: v })}
                    />
                    <FieldError id={`pkDiscount${i}`} error={err.discount} />
                  </td>
                  {canEdit && (
                    <td className={cx(ak.rowActions, styles.removeCell)}>
                      <button type="button" className={cx(ak.btn, ak.btnSm, ak.btnDanger)} disabled={rows.length === 1} onClick={() => edit(rows.filter((_, j) => j !== i))}>
                        Xóa
                      </button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
        {showErrors && check.general && <p className={ak.fieldHint}>{check.general}</p>}
        {save.error && (
          <div className={styles.padded}>
            <Alert>{save.error}</Alert>
          </div>
        )}
        {canEdit && (
          <div className={styles.footer}>
            <button type="button" className={ak.btn} onClick={() => edit([...rows, { ...BLANK }])}>
              + Thêm khoảng ngày
            </button>
            <div className={styles.footerRight}>
              <button type="button" className={ak.btn} disabled={!dirty || save.pending} onClick={reset}>
                Hoàn tác
              </button>
              <button type="button" className={cx(ak.btn, ak.btnPrimary)} disabled={!dirty || save.pending} onClick={() => void submit()}>
                Lưu bảng giá
              </button>
            </div>
          </div>
        )}
      </SectionBlock>

      <SectionBlock title="Tính thử phí">
        <div className={styles.padded}>
          <div className={styles.previewBar}>
            <FilterField label="Số ngày gửi" size="auto">
              <input type="text" inputMode="numeric" value={days} maxLength={String(MAX_DAY).length} onChange={(e) => setDays(e.target.value.replace(/\D/g, ''))} />
            </FilterField>
          </div>
          <div style={{ height: 16 }} />
          {preview ? (
            <StatsGrid>
              <StatCard label="Giá mỗi ngày" value={formatMoney(preview.dailyRate)} />
              <StatCard label="Trước giảm" value={formatMoney(preview.subtotal)} />
              <StatCard label="Giảm giá" value={formatMoney(preview.discount)} />
              <StatCard label="Phí giữ xe" value={formatMoney(preview.total)} featured />
            </StatsGrid>
          ) : (
            <p className={ak.hintInline}>{invalid ? 'Hoàn thiện bảng giá để tính thử.' : 'Nhập số ngày nằm trong các khoảng giá.'}</p>
          )}
        </div>
      </SectionBlock>
    </>
  );
}
