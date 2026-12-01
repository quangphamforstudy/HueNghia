import { useState } from 'react';
import { accountApi } from '@/entities/account';
import type { Account } from '@/entities/account';
import { describeError, settleBulk, useAction } from '@/shared/api';
import { AdminModal, ak, FieldError, fieldA11y, showToast } from '@/shared/ui';

/**
 * Khóa hoặc mở khóa một hay nhiều tài khoản. Khóa bắt buộc lý do (ERD: users.lock_reason); mở khóa chỉ hỏi xác nhận. Một request status-many
 * (A3); tài khoản lỗi được bỏ qua và báo lại cuối cùng, không dừng cả loạt.
 */
export function LockModal({ accounts, lock, onClose, onDone }: { accounts: Account[]; lock: boolean; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const action = useAction();
  const verb = lock ? 'Khóa' : 'Mở khóa';
  // R6: lô có tài khoản không xử lý được → giữ modal, liệt kê từng tài khoản kèm lý do (toast tự tắt không đủ để đọc).
  const [result, setResult] = useState<{ done: number; failed: string[] } | null>(null);
  const submit = async () => {
    // Chỉ khóa mới cần lý do (users.lock_reason NOT NULL khi khóa); mở khóa chỉ cần xác nhận.
    if (lock && !reason.trim()) {
      setError('Nhập lý do khóa.');
      return document.getElementById('lkReason')?.focus();
    }
    const failed: string[] = [];
    const ok = await action.run(async () => {
      // Danh sách lỗi giữ đúng thứ tự đã chọn.
      const results = await settleBulk(
        accounts,
        (a) => a.id,
        (c) =>
          accountApi.setAccountsActive(
            c.map((a) => a.id),
            !lock,
            lock ? reason : '',
          ),
      );
      for (const r of results) if (r.error) failed.push(`${r.item.username}: ${describeError(r.error)}`);
    });
    if (!ok) return;
    const done = accounts.length - failed.length;
    if (done) showToast(`Đã ${verb.toLowerCase()} ${done}/${accounts.length} tài khoản.`);
    if (!failed.length) return onDone();
    setResult({ done, failed });
  };
  if (result) {
    return (
      <AdminModal title={`${verb} tài khoản — kết quả`} onClose={result.done ? onDone : onClose}>
        <p>
          Đã {verb.toLowerCase()} {result.done}/{accounts.length} tài khoản. Không {verb.toLowerCase()} được {result.failed.length} tài khoản:
        </p>
        <ul className={ak.resultList}>
          {result.failed.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      </AdminModal>
    );
  }
  return (
    <AdminModal
      title={accounts.length === 1 ? `${verb} tài khoản — ${accounts[0].username}` : `${verb} ${accounts.length} tài khoản đã chọn`}
      onClose={onClose}
      onSubmit={submit}
      submitLabel={verb}
      pending={action.pending}
      error={action.error}
    >
      {lock ? (
        <div className={ak.fld}>
          <label htmlFor="lkReason">
            Lý do khóa <span className={ak.req}>*</span>
          </label>
          <input
            {...fieldA11y('lkReason', error || undefined)}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              setError('');
            }}
            placeholder="VD: Nghi lộ mật khẩu"
            autoFocus
          />
          <FieldError id="lkReason" error={error || undefined} />
          <div className={ak.fieldHint}>Người dùng bị đăng xuất ngay và không đăng nhập được cho tới khi mở khóa.</div>
        </div>
      ) : (
        <p>Mở khóa {accounts.length === 1 ? <b>{accounts[0].username}</b> : `${accounts.length} tài khoản đã chọn`}? Người dùng đăng nhập lại được ngay.</p>
      )}
    </AdminModal>
  );
}
