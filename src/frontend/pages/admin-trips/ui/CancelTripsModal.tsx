import { useState } from 'react';
import { tripApi, tripQueries } from '@/entities/trip';
import type { Trip } from '@/entities/trip';
import { describeError, settleBulk, useAction, useQuery, UserFacingError } from '@/shared/api';
import { summarizeBulk } from '@/shared/lib';
import { AdminModal, ak, cx, FieldError, SearchSelect, showToast } from '@/shared/ui';

/**
 * Hủy 1 / nhiều phơi — như adminOpenCancelReasonModal() của source cũ, theo ERD: chọn lý do (cancel_reasons, applies_to = trip,
 * bắt buộc) + ghi chú thêm (cancel_note). Một request cancel-many (A3, backend hủy lần lượt); phơi bị từ chối (còn vé, đã khởi hành) được báo
 * lý do, không chặn cả lô.
 */
export function CancelTripsModal({ trips, onClose, onDone }: { trips: Trip[]; onClose: () => void; onDone: () => void }) {
  const reasonsQ = useQuery(tripQueries.cancelReasons());
  const reasons = reasonsQ.status === 'success' ? reasonsQ.data.filter((r) => r.isActive).sort((a, b) => a.sortOrder - b.sortOrder) : [];
  const action = useAction();
  const [reasonId, setReasonId] = useState('');
  const [note, setNote] = useState('');
  const [reasonError, setReasonError] = useState<string>();
  // Lô đã chạy (dù lỗi một phần) thì chỉ còn nút Đóng — chạy lại sẽ gửi lại phơi đã hủy.
  const [finished, setFinished] = useState(false);

  const submit = async () => {
    if (!reasonId) return setReasonError('Vui lòng chọn lý do hủy.');
    const ok = await action.run(async () => {
      const results = await settleBulk(
        trips,
        (t) => t.id,
        (c) =>
          tripApi.cancelTrips(
            c.map((t) => t.id),
            Number(reasonId),
            note,
          ),
      );
      const r = summarizeBulk(results, (t) => t.name, describeError);
      if (r.ok) showToast(trips.length === 1 ? 'Đã hủy phơi.' : `Đã hủy ${r.ok} phơi.`);
      onDone();
      if (r.failed.length) {
        if (r.ok) setFinished(true);
        throw new UserFacingError(`Không hủy được: ${r.failed.join('; ')}.`);
      }
    });
    if (ok) onClose();
  };

  return (
    <AdminModal
      title={trips.length === 1 ? `Hủy phơi "${trips[0].name}"` : `Hủy ${trips.length} phơi đã chọn`}
      onClose={onClose}
      onSubmit={finished ? undefined : submit}
      submitLabel="Xác nhận hủy"
      cancelLabel={finished ? 'Đóng' : undefined}
      pending={action.pending}
      error={action.error ?? (reasonsQ.status === 'error' ? `Không tải được lý do hủy: ${reasonsQ.message}` : null)}
    >
      {!finished && (
        <>
          {trips.length > 1 && <p className={ak.fieldHint}>{trips.map((t) => t.name).join(', ')}</p>}
          <div className={ak.fld}>
            <label htmlFor="cxReason">
              Lý do hủy <span className={ak.req}>*</span>
            </label>
            <SearchSelect
              id="cxReason"
              value={reasonId}
              onChange={(v) => {
                setReasonId(v);
                setReasonError(undefined);
              }}
              options={[
                { value: '', label: reasonsQ.status === 'loading' ? 'Đang tải...' : '— Chọn lý do —' },
                ...reasons.map((r) => ({ value: String(r.id), label: r.label })),
              ]}
              invalid={!!reasonError}
              describedBy={reasonError ? 'cxReason-err' : undefined}
            />
            <FieldError id="cxReason" error={reasonError} />
          </div>
          <div className={ak.fld}>
            <label htmlFor="cxNote">Ghi chú thêm</label>
            <textarea id="cxNote" rows={3} value={note} placeholder="Chi tiết lý do hủy phơi xe..." onChange={(e) => setNote(e.target.value)} />
          </div>
          <p className={cx(ak.fieldHint)}>Chỉ hủy được phơi chưa khởi hành và không còn vé — còn khách thì chuyển sang phơi khác trước.</p>
        </>
      )}
    </AdminModal>
  );
}
