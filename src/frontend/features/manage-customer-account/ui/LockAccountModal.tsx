import { useState } from 'react';
import { customerApi, reasonError } from '@/entities/customer';
import type { Customer } from '@/entities/customer';
import { useAction } from '@/shared/api';
import { AdminModal, ak, FieldError, fieldA11y, showToast } from '@/shared/ui';

/** Khóa tài khoản đăng nhập của khách: bắt buộc lý do (hiện cho khách khi đăng nhập). Khách bị đăng xuất ngay; đơn đang chờ thanh toán giữ nguyên tới khi hết hạn. */
export function LockAccountModal({ customer, onClose, onDone }: { customer: Customer; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const action = useAction();
  const submit = async () => {
    const found = reasonError(reason);
    setError(found);
    if (found) return document.getElementById('lkcReason')?.focus();
    if (await action.run(() => customerApi.lockCustomerAccount(customer.id, reason))) {
      showToast(`Đã khóa tài khoản ${customer.code}.`);
      onDone();
    }
  };
  return (
    <AdminModal
      title={`Khóa tài khoản — ${customer.code}`}
      onClose={onClose}
      onSubmit={submit}
      submitLabel="Khóa"
      pending={action.pending}
      error={action.error}
    >
      <p>
        Khóa tài khoản của <b>{customer.fullName || customer.code}</b> ({customer.phone})?
      </p>
      <div className={ak.fld}>
        <label htmlFor="lkcReason">
          Lý do khóa <span className={ak.req}>*</span>
        </label>
        <input
          {...fieldA11y('lkcReason', error || undefined)}
          value={reason}
          maxLength={200}
          onChange={(e) => {
            setReason(e.target.value);
            setError('');
          }}
          placeholder="VD: Giữ ghế nhiều lần rồi bỏ"
          autoFocus
        />
        <FieldError id="lkcReason" error={error || undefined} />
        <div className={ak.fieldHint}>Khách bị đăng xuất ngay và không đăng nhập được cho tới khi mở khóa. Vé đã mua vẫn có hiệu lực.</div>
      </div>
    </AdminModal>
  );
}
