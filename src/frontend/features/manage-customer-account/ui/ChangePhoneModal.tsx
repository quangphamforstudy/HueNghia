import { useState } from 'react';
import { customerApi, reasonError } from '@/entities/customer';
import type { Customer } from '@/entities/customer';
import { useAction } from '@/shared/api';
import { isValidPhone, normalizePhone, PHONE_FORMAT_MESSAGE } from '@/shared/lib';
import { AdminModal, ak, FieldError, fieldA11y, showToast } from '@/shared/ui';

/** Đổi số điện thoại của khách (mất số, đổi số): cần lý do để ghi nhật ký. Mọi phiên đăng nhập bị thu hồi; vé cũ giữ nguyên, tin Zalo sau này gửi tới số mới. */
export function ChangePhoneModal({ customer, onClose, onDone }: { customer: Customer; onClose: () => void; onDone: () => void }) {
  const [phone, setPhone] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<{ phone?: string; reason?: string }>({});
  const action = useAction();
  const submit = async () => {
    const found: { phone?: string; reason?: string } = {};
    if (!phone.trim()) found.phone = 'Nhập số điện thoại mới.';
    else if (!isValidPhone(phone)) found.phone = PHONE_FORMAT_MESSAGE;
    else if (normalizePhone(phone) === customer.phone) found.phone = 'Trùng với số hiện tại.';
    const r = reasonError(reason);
    if (r) found.reason = r;
    setErrors(found);
    if (found.phone) return document.getElementById('cpPhone')?.focus();
    if (found.reason) return document.getElementById('cpReason')?.focus();
    if (await action.run(() => customerApi.changeCustomerPhone(customer.id, normalizePhone(phone), reason))) {
      showToast(`Đã đổi số điện thoại của ${customer.code}.`);
      onDone();
    }
  };
  return (
    <AdminModal
      title={`Đổi số điện thoại — ${customer.code}`}
      onClose={onClose}
      onSubmit={submit}
      submitLabel="Đổi số"
      pending={action.pending}
      error={action.error}
    >
      <p>
        {customer.fullName || customer.code} · số hiện tại <b>{customer.phone}</b>
      </p>
      <div className={ak.fld}>
        <label htmlFor="cpPhone">
          Số điện thoại mới (có Zalo) <span className={ak.req}>*</span>
        </label>
        <input
          {...fieldA11y('cpPhone', errors.phone)}
          type="tel"
          inputMode="tel"
          value={phone}
          maxLength={16}
          onChange={(e) => {
            setPhone(e.target.value);
            setErrors((x) => ({ ...x, phone: undefined }));
          }}
          placeholder="09xxxxxxxx"
          autoFocus
        />
        <FieldError id="cpPhone" error={errors.phone} />
      </div>
      <div className={ak.fld}>
        <label htmlFor="cpReason">
          Lý do <span className={ak.req}>*</span>
        </label>
        <input
          {...fieldA11y('cpReason', errors.reason)}
          value={reason}
          maxLength={200}
          onChange={(e) => {
            setReason(e.target.value);
            setErrors((x) => ({ ...x, reason: undefined }));
          }}
          placeholder="VD: Khách báo mất số, đã xác minh qua hotline"
        />
        <FieldError id="cpReason" error={errors.reason} />
        <div className={ak.fieldHint}>Khách bị đăng xuất khỏi mọi thiết bị. Vé đã mua giữ nguyên; tin Zalo về sau gửi tới số mới.</div>
      </div>
    </AdminModal>
  );
}
