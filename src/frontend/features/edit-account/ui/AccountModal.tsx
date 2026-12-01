import { useState } from 'react';
import { accountApi, validateAccount } from '@/entities/account';
import type { Account, AccountErrors, AccountField } from '@/entities/account';
import type { Employee, EmployeeType } from '@/entities/staff';
import { dataOr, useAction } from '@/shared/api';
import type { QueryState } from '@/shared/api';
import { AdminModal, ak, FieldError, fieldA11y, focusFirstError, showToast } from '@/shared/ui';

/** Thứ tự ô để đưa con trỏ tới lỗi đầu tiên: [trường, id ô nhập]. */
const ACCOUNT_FIELD_ORDER: [AccountField, string][] = [
  ['employee', 'acEmployee'],
  ['username', 'acUser'],
  ['password', 'acPass'],
];

export function AccountModal({
  account,
  types,
  employeesQ,
  linkedEmployeeIds,
  canCreateFor,
  presetEmployeeId,
  onClose,
  onSaved,
}: {
  account: Account | null;
  types: EmployeeType[];
  /** ERD quy tắc p, l: nhân viên ở trạng thái không khoá đăng nhập; nhóm nhân sự chỉ admin gốc tạo tài khoản; không ai tự tạo cho mình. */
  canCreateFor: (e: Employee) => boolean;
  /** Hồ sơ nhân viên (tải lại khi mở modal Thêm) — tài khoản được tạo cho 1 nhân viên đã có. */
  employeesQ: QueryState<Employee[]>;
  /** employee_id của mọi tài khoản đã có — để không tạo tài khoản thứ hai cho cùng một nhân viên. */
  linkedEmployeeIds: Set<number>;
  /** Mở từ một dòng nhân viên (trang Quản lý nhân viên): khoá sẵn nhân viên đó, không cho chọn lại. */
  presetEmployeeId?: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const isEdit = !!account;
  const action = useAction();
  const employees = dataOr(employeesQ, []);
  // Chỉ nhân viên CHƯA có tài khoản; trạng thái (không khoá đăng nhập) và quyền tạo do trang xét qua canCreateFor.
  const candidates = employees.filter((e) => !linkedEmployeeIds.has(e.id) && canCreateFor(e));
  const [employeeId, setEmployeeId] = useState<number | ''>(presetEmployeeId ?? '');
  const [username, setUsername] = useState(account?.username ?? '');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<AccountErrors>({});
  /** Bọc setter: đổi giá trị ô nào thì xoá lỗi ô đó. */
  const edit =
    <T,>(field: AccountField, set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setErrors((e) => ({ ...e, [field]: undefined }));
    };
  // SĐT, email, loại lấy từ hồ sơ nhân viên — chỉ hiển thị, sửa ở trang Quản lý nhân viên.
  const employee = employees.find((e) => e.id === (account ? account.employeeId : employeeId));
  const typeName = employee ? (types.find((t) => t.id === employee.employeeTypeId)?.name ?? '') : '';

  const submit = async () => {
    const found = validateAccount({ isNew: !isEdit, employeeId, username, password });
    setErrors(found);
    if (Object.keys(found).length) return focusFirstError(found, ACCOUNT_FIELD_ORDER);
    const ok = await action.run(async () => {
      // Trạng thái tài khoản không sửa ở form: khóa/mở khóa qua menu Cập nhật.
      if (account) await accountApi.updateAccount(account.id, { username, password });
      else await accountApi.createAccount(employeeId as number, username, password);
    });
    if (ok) {
      showToast('Đã lưu thông tin tài khoản.');
      onSaved();
    }
  };

  return (
    <AdminModal
      title={isEdit ? 'Chỉnh sửa tài khoản' : 'Thêm tài khoản mới'}
      wide
      onClose={onClose}
      onSubmit={submit}
      submitLabel="Lưu tài khoản"
      pending={action.pending}
      error={action.error}
    >
      <div className={ak.fld}>
        <label htmlFor="acEmployee">Nhân viên {!isEdit && <span className={ak.req}>*</span>}</label>
        {isEdit || presetEmployeeId != null ? (
          <input
            id="acEmployee"
            value={employee ? `${employee.employeeCode} · ${employee.fullName}` : employeesQ.status === 'success' ? 'Chưa gắn nhân viên' : ''}
            disabled
            readOnly
          />
        ) : (
          <select
            {...fieldA11y('acEmployee', errors.employee)}
            value={employeeId}
            onChange={(e) => edit('employee', setEmployeeId)(e.target.value ? Number(e.target.value) : '')}
            autoFocus
          >
            <option value="">
              {employeesQ.status === 'loading'
                ? 'Đang tải danh sách nhân viên...'
                : employeesQ.status === 'error'
                  ? 'Không tải được danh sách nhân viên'
                  : candidates.length
                    ? '— Chọn nhân viên —'
                    : 'Chưa có nhân viên nào chưa có tài khoản — thêm ở Quản lý nhân viên trước'}
            </option>
            {candidates.map((e) => (
              <option key={e.id} value={e.id}>
                {e.employeeCode} · {e.fullName}
              </option>
            ))}
          </select>
        )}
        <FieldError id="acEmployee" error={errors.employee} />
      </div>
      <div className={ak.fldRow}>
        <div className={ak.fld}>
          <label htmlFor="acUser">
            Tên tài khoản (Username) <span className={ak.req}>*</span>
          </label>
          <input
            {...fieldA11y('acUser', errors.username)}
            value={username}
            onChange={(e) => edit('username', setUsername)(e.target.value)}
            placeholder="VD: tongdai02"
            autoFocus={presetEmployeeId != null}
            autoComplete="off"
          />
          <FieldError id="acUser" error={errors.username} />
          {isEdit && <div className={ak.fieldHint}>Đổi tên thì người dùng đăng nhập bằng tên mới.</div>}
        </div>
        <div className={ak.fld}>
          <label htmlFor="acPass">
            {isEdit ? 'Mật khẩu mới' : 'Mật khẩu tạm'} {!isEdit && <span className={ak.req}>*</span>}
          </label>
          <input
            {...fieldA11y('acPass', errors.password)}
            type="password"
            value={password}
            onChange={(e) => edit('password', setPassword)(e.target.value)}
            placeholder={isEdit ? 'Để trống nếu không đổi mật khẩu' : 'Người dùng phải đổi ở lần đăng nhập đầu'}
            autoComplete="new-password"
          />
          <FieldError id="acPass" error={errors.password} />
          {isEdit && <div className={ak.fieldHint}>Đặt mật khẩu mới thì người dùng phải đổi lại ở lần đăng nhập tới.</div>}
        </div>
      </div>
      <div className={ak.fldRow}>
        <div className={ak.fld}>
          <label htmlFor="acPhone">Số điện thoại</label>
          <input id="acPhone" value={employee?.phoneNumber ?? ''} placeholder="Theo hồ sơ nhân viên" disabled readOnly />
        </div>
        <div className={ak.fld}>
          <label htmlFor="acEmail">Email</label>
          <input id="acEmail" value={employee?.email ?? ''} placeholder="Theo hồ sơ nhân viên" disabled readOnly />
        </div>
      </div>
      <div className={ak.fld}>
        <label htmlFor="acType">Loại nhân viên</label>
        <input id="acType" value={typeName} placeholder="Theo hồ sơ nhân viên" disabled readOnly />
      </div>
      <div className={ak.fieldHint}>Số điện thoại, email và loại nhân viên (quyết định quyền) sửa ở trang Quản lý nhân viên.</div>
    </AdminModal>
  );
}
