import { useState } from 'react';
import type { CancelPlan, MoneyInput, PayMethod } from '@/entities/ticket';
import { parseMoney, PayMethodToggle } from '@/features/ticket-sale';
import { panelStyles as p, AdminModal, ThousandField } from '@/shared/ui';
import { describeError } from '@/shared/api';
import { formatMoney } from '@/shared/lib';

/**
 * Modal Hủy vé (openCancelModalForCodes + tsCancelPlan của bản cũ): lý do bắt buộc (BR-01) + ô "Số tiền hoàn" (mặc định toàn bộ số
 * có thể hoàn, sửa được, 0 được phép — C1) + phương thức; báo trước phần cọc chuyển sang vé còn lại trong nhóm (B9 mục 4).
 */
export function CancelModal({
  codes,
  plan,
  canRefund,
  warnings = [],
  onClose,
  onConfirm,
}: {
  codes: string[];
  plan: CancelPlan;
  canRefund: boolean;
  /** Cảnh báo báo tài xế trung chuyển (TC-16 a); bấm Xác nhận hủy tức là người thao tác đã nắm. */
  warnings?: string[];
  onClose: () => void;
  onConfirm: (reason: string, refund: MoneyInput | null) => Promise<void>;
}) {
  const [reason, setReason] = useState('');
  const [amount, setAmount] = useState(String(canRefund ? plan.refundMax : 0));
  const [method, setMethod] = useState<PayMethod>('Tiền mặt');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    if (!reason.trim()) return setError('Không thể xác nhận nếu chưa nhập lý do hủy.');
    const n = plan.refundMax > 0 && canRefund ? parseMoney(amount || '0') : 0;
    if (!Number.isInteger(n) || n < 0) return setError('Số tiền hoàn không hợp lệ.');
    if (n > plan.refundMax) return setError(`Số tiền hoàn tối đa ${formatMoney(plan.refundMax)}.`);
    setPending(true);
    setError(null);
    try {
      await onConfirm(reason, n > 0 ? { amount: n, method } : null);
    } catch (e) {
      setError(describeError(e));
      setPending(false);
    }
  };
  return (
    <AdminModal
      title={`Hủy vé — Ghế ${codes.join(', ')}`}
      onClose={onClose}
      onSubmit={() => void submit()}
      submitLabel="Xác nhận hủy"
      pending={pending}
      error={error}
    >
      <div className={p.summary}>
        {plan.tickets.map((t) => (
          <span key={t.ticket.id}>
            Vé <b>{t.ticket.ticketNo}</b> ({t.ticket.status === 'sold' ? 'đã bán' : 'đã đặt'}) — hủy {t.cancelSeats.join(', ')}
            {t.whole ? ' (hủy hẳn vé)' : `, còn ${t.remainSeats} ghế`} · đã thu {formatMoney(Math.max(0, t.ticket.paidAmount))}
          </span>
        ))}
        {plan.moves.map((m) => (
          <span key={`${m.fromTicketId}-${m.toTicketId}`}>
            Chuyển {formatMoney(m.amount)} cọc sang vé cùng nhóm <b>{m.toTicketNo}</b>.
          </span>
        ))}
      </div>
      {warnings.map((w) => (
        <div key={w} className={p.warn} role="alert">
          {w}
        </div>
      ))}
      <div className={p.modalField}>
        <label htmlFor="cancelReason">
          Lý do hủy <span className={p.req}>*</span>
        </label>
        <textarea id="cancelReason" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Nhập lý do hủy vé..." />
      </div>
      {plan.refundMax > 0 &&
        (canRefund ? (
          <>
            <div className={p.modalField}>
              <label htmlFor="refundAmount">Số tiền hoàn (tối đa {formatMoney(plan.refundMax)})</label>
              <ThousandField id="refundAmount" value={amount} onChange={setAmount} />
            </div>
            <div className={p.modalField}>
              <span className={p.fieldLabel}>Phương thức hoàn</span>
              <PayMethodToggle name="refundMethod" value={method} onChange={setMethod} />
            </div>
            <div className={p.warn}>Phần đã thu không hoàn được tính là phí giữ lại (B9).</div>
          </>
        ) : (
          <div className={p.warn}>Có {formatMoney(plan.refundMax)} đã thu — bạn không có quyền hoàn tiền; không hoàn thì tính là phí giữ lại.</div>
        ))}
    </AdminModal>
  );
}

/**
 * In lại vé ĐÃ BÁN: lý do bắt buộc. `onConfirm` mở cửa sổ in rồi ghi lý do — báo lỗi (ném) thì modal giữ nguyên để sửa / thử lại.
 * In ngay trong lần bấm (chưa qua await) để trình duyệt không chặn cửa sổ in.
 */
export function ReprintModal({
  codes,
  ticketNos,
  onClose,
  onConfirm,
}: {
  codes: string[];
  ticketNos: string[];
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void>;
}) {
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    if (!reason.trim()) return setError('Vui lòng nhập lý do in lại vé.');
    setPending(true);
    setError(null);
    try {
      await onConfirm(reason.trim());
    } catch (e) {
      setError(describeError(e));
      setPending(false);
    }
  };
  return (
    <AdminModal
      title={`In lại vé — Ghế ${codes.join(', ')}`}
      onClose={onClose}
      onSubmit={() => void submit()}
      submitLabel="In lại vé"
      pending={pending}
      error={error}
    >
      <div className={p.summary}>
        <span>
          Vé <b>{ticketNos.join(', ')}</b> đã bán — lần in lại này được ghi vào danh sách "In lại vé" của phơi.
        </span>
      </div>
      <div className={p.modalField}>
        <label htmlFor="reprintReason">
          Lý do in lại <span className={p.req}>*</span>
        </label>
        <textarea
          id="reprintReason"
          autoFocus
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Vd: khách làm mất vé, vé in bị lỗi, đổi thông tin…"
        />
      </div>
    </AdminModal>
  );
}

/** Xác nhận chuyển ghế — không cần nhập lý do (C7 sửa 28/10/2026). */
export function TransferModal({
  lines,
  warnings = [],
  onClose,
  onConfirm,
}: {
  lines: string[];
  warnings?: string[];
  onClose: () => void;
  onConfirm: () => Promise<void>;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setPending(true);
    setError(null);
    try {
      await onConfirm();
    } catch (e) {
      setError(describeError(e));
      setPending(false);
    }
  };
  return (
    <AdminModal title="Chuyển ghế" onClose={onClose} onSubmit={() => void submit()} submitLabel="Xác nhận chuyển" pending={pending} error={error}>
      <div className={p.summary}>
        {lines.map((l) => (
          <span key={l}>{l}</span>
        ))}
        <span>Vé chuyển được cấp mã mới — vé giấy khách đang cầm phải in lại.</span>
      </div>
      {warnings.map((w) => (
        <div key={w} className={p.warn} role="alert">
          {w}
        </div>
      ))}
    </AdminModal>
  );
}
