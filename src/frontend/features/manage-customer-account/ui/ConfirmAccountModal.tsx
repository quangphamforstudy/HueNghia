import { customerApi } from '@/entities/customer';
import type { Customer } from '@/entities/customer';
import { useAction } from '@/shared/api';
import { AdminModal, showToast } from '@/shared/ui';

const KIND = {
  unlock: {
    title: 'Mở khóa tài khoản',
    submit: 'Mở khóa',
    done: 'Đã mở khóa tài khoản',
    body: 'Khách đăng nhập lại được ngay.',
    run: customerApi.unlockCustomerAccount,
  },
  forceReset: {
    title: 'Buộc đặt lại mật khẩu',
    submit: 'Buộc đặt lại',
    done: 'Đã thu hồi phiên và mật khẩu của',
    body: 'Mọi phiên đăng nhập bị thu hồi và mật khẩu hiện tại không dùng được nữa. Khách dùng "Quên mật khẩu" (mã xác thực gửi qua Zalo) để đặt mật khẩu mới.',
    run: customerApi.forceResetCustomerAccount,
  },
} as const;

/** Hộp xác nhận cho hai thao tác không cần nhập thêm: mở khóa, buộc đặt lại mật khẩu. */
export function ConfirmAccountModal({
  kind,
  customer,
  onClose,
  onDone,
}: {
  kind: keyof typeof KIND;
  customer: Customer;
  onClose: () => void;
  onDone: () => void;
}) {
  const action = useAction();
  const k = KIND[kind];
  const submit = async () => {
    if (await action.run(() => k.run(customer.id))) {
      showToast(`${k.done} ${customer.code}.`);
      onDone();
    }
  };
  return (
    <AdminModal
      title={`${k.title} — ${customer.code}`}
      onClose={onClose}
      onSubmit={submit}
      submitLabel={k.submit}
      pending={action.pending}
      error={action.error}
    >
      <p>
        Tài khoản của <b>{customer.fullName || customer.code}</b> ({customer.phone}). {k.body}
      </p>
    </AdminModal>
  );
}
