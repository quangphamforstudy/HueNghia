import { useState } from 'react';
import { PAY_METHODS } from '@/entities/ticket';
import type { MoneyInput, PayMethod } from '@/entities/ticket';
import { describeError } from '@/shared/api';
import { formatMoney } from '@/shared/lib';
import { AdminModal, cx, ThousandField, panelStyles as p } from '@/shared/ui';
import { BANK, CASH } from '@/shared/ui/icons';
import f from './Panel.module.css';

/** Thẻ chọn Tiền mặt / Chuyển khoản (.pay-method-toggle của bản cũ). */
export function PayMethodToggle({ name, value, onChange }: { name: string; value: PayMethod; onChange: (m: PayMethod) => void }) {
  return (
    <div className={f.payToggle} role="radiogroup">
      {PAY_METHODS.map((m) => (
        <label key={m} className={cx(f.payOpt, value === m && f.payOn)}>
          <input type="radio" name={name} value={m} checked={value === m} onChange={() => onChange(m)} />
          {m === 'Tiền mặt' ? CASH : BANK}
          <span>{m}</span>
        </label>
      ))}
    </div>
  );
}

/** Chuỗi số tiền gõ tay → số nguyên (bỏ dấu chấm / khoảng trắng); rỗng → NaN. */
export const parseMoney = (v: string) => (v.trim() === '' ? NaN : Number(v.replace(/[.\s,đ]/g, '')));

/** Modal Đặt cọc: số tiền (≤ tiền vé) + phương thức. */
export function DepositModal({
  initial,
  max,
  onClose,
  onConfirm,
}: {
  initial: MoneyInput | null;
  max: number;
  onClose: () => void;
  onConfirm: (m: MoneyInput) => void;
}) {
  const [amount, setAmount] = useState(initial ? String(initial.amount) : '');
  const [method, setMethod] = useState<PayMethod>(initial?.method ?? 'Tiền mặt');
  const [error, setError] = useState<string | null>(null);
  const submit = () => {
    const n = parseMoney(amount);
    if (!Number.isInteger(n) || n <= 0) return setError('Nhập số tiền cọc lớn hơn 0.');
    if (n > max) return setError(`Tiền cọc không được vượt tiền vé (${formatMoney(max)}).`);
    onConfirm({ amount: n, method });
  };
  return (
    <AdminModal title="Đặt cọc" onClose={onClose} onSubmit={submit} submitLabel="Xác nhận" error={error}>
      <div className={p.modalField}>
        <label htmlFor="depAmount">
          Số tiền cọc <span className={p.req}>*</span>
        </label>
        <ThousandField id="depAmount" autoFocus value={amount} onChange={setAmount} placeholder="VD: 100" />
      </div>
      <div className={p.modalField}>
        <span className={p.fieldLabel}>Phương thức</span>
        <PayMethodToggle name="depMethod" value={method} onChange={setMethod} />
      </div>
    </AdminModal>
  );
}

/** Modal Xác nhận thanh toán khi Bán vé — bắt buộc chọn phương thức cho khoản thu còn lại (B4). */
export function SellPaymentModal({
  title = 'Xác nhận thanh toán',
  lines,
  due,
  onClose,
  onConfirm,
}: {
  title?: string;
  lines: string[];
  due: number;
  onClose: () => void;
  onConfirm: (m: PayMethod) => Promise<void>;
}) {
  const [method, setMethod] = useState<PayMethod>('Tiền mặt');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setPending(true);
    setError(null);
    try {
      await onConfirm(method);
    } catch (e) {
      setError(describeError(e));
      setPending(false);
    }
  };
  return (
    <AdminModal title={title} onClose={onClose} onSubmit={() => void submit()} submitLabel="Xác nhận & In vé" pending={pending} error={error}>
      <div className={p.summary}>
        {lines.map((l) => (
          <span key={l}>{l}</span>
        ))}
        <span>
          Cần thu: <b>{formatMoney(due)}</b>
        </span>
      </div>
      <div className={p.modalField}>
        <span className={p.fieldLabel}>
          Phương thức thanh toán <span className={p.req}>*</span>
        </span>
        <PayMethodToggle name="sellMethod" value={method} onChange={setMethod} />
      </div>
    </AdminModal>
  );
}
