import { useState } from 'react';
import { staffApi, STATUS_LEFT, STATUS_WORKING, toEmployeeInput, validateEmployee } from '@/entities/staff';
import type { Employee, EmployeeErrors, EmployeeInput, EmploymentStatus } from '@/entities/staff';
import { latestById, useAction, UserFacingError } from '@/shared/api';
import { toLocalDateStr } from '@/shared/lib';
import { AdminModal, ak, FieldError, fieldA11y, focusFirstError, showToast, DateInput } from '@/shared/ui';

/** Đổi trạng thái làm việc của nhân viên (kèm ngày nghỉ, lý do) — chỉ đổi đúng các trường này trên bản ghi mới nhất (R2). */
export function StatusModal({
  employee,
  statuses,
  onClose,
  onSaved,
}: {
  employee: Employee;
  statuses: EmploymentStatus[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const action = useAction();
  const [form, setForm] = useState<EmployeeInput>(() => toEmployeeInput(employee));
  const [errors, setErrors] = useState<EmployeeErrors>({});
  const set = <K extends keyof EmployeeInput>(key: K, value: EmployeeInput[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors({});
  };
  const pickStatus = (code: string) =>
    setForm((f) => ({ ...f, statusCode: code, leftDate: code === STATUS_LEFT ? f.leftDate || toLocalDateStr(Date.now()) : '' }));

  const submit = async () => {
    // Chỉ đổi trạng thái: các trường khác giữ nguyên nên chỉ trạng thái, ngày nghỉ và lý do có thể báo lỗi.
    const found = validateEmployee(form, { original: employee, requiresLicense: false });
    const own = { statusCode: found.statusCode, leftDate: found.leftDate, reason: found.reason };
    setErrors(own);
    if (Object.values(own).some(Boolean))
      return focusFirstError(own, [
        ['statusCode', 'stStatus'],
        ['leftDate', 'stLeft'],
        ['reason', 'stReason'],
      ]);
    // R2: đọc lại hồ sơ mới nhất rồi chỉ đổi trạng thái / ngày nghỉ / lý do — không gửi lại hồ sơ cũ trong danh sách (ghi đè SĐT, trạm... người khác vừa sửa).
    const ok = await action.run(async () => {
      const fresh = await latestById(() => staffApi.getEmployee(employee.id), 'Nhân viên');
      if (fresh.statusCode !== employee.statusCode) throw new UserFacingError('Trạng thái vừa được người khác thay đổi. Đóng và mở lại để xem bản mới nhất.');
      await staffApi.updateEmployee(
        employee.id,
        { ...toEmployeeInput(fresh), statusCode: form.statusCode, leftDate: form.leftDate, reason: form.reason },
        fresh.updatedAt,
      );
    });
    if (ok) {
      showToast('Đã cập nhật trạng thái.');
      onSaved();
    }
  };

  return (
    <AdminModal
      title={`Cập nhật trạng thái · ${employee.fullName}`}
      onClose={onClose}
      onSubmit={submit}
      submitLabel="Lưu trạng thái"
      pending={action.pending}
      error={action.error}
    >
      <div className={ak.fldRow}>
        <div className={ak.fld}>
          <label htmlFor="stStatus">
            Trạng thái <span className={ak.req}>*</span>
          </label>
          <select {...fieldA11y('stStatus', errors.statusCode)} value={form.statusCode} onChange={(e) => pickStatus(e.target.value)}>
            {statuses.map((s) => (
              <option key={s.code} value={s.code}>
                {s.name}
              </option>
            ))}
          </select>
          <FieldError id="stStatus" error={errors.statusCode} />
          {statuses.find((s) => s.code === form.statusCode)?.locksAccount && (
            <div className={ak.fieldHint}>Ở trạng thái này nhân viên không đăng nhập được.</div>
          )}
        </div>
        <div className={ak.fld}>
          <label htmlFor="stLeft">Ngày nghỉ việc</label>
          <DateInput
            {...fieldA11y('stLeft', errors.leftDate)}
            value={form.leftDate}
            min={form.hiredDate || undefined}
            disabled={form.statusCode !== STATUS_LEFT}
            onChange={(e) => set('leftDate', e.target.value)}
          />
          <FieldError id="stLeft" error={errors.leftDate} />
        </div>
      </div>
      <div className={ak.fld}>
        <label htmlFor="stReason">
          Lý do {form.statusCode !== employee.statusCode && form.statusCode !== STATUS_WORKING && <span className={ak.req}>*</span>}
        </label>
        <input
          {...fieldA11y('stReason', errors.reason)}
          value={form.reason}
          onChange={(e) => set('reason', e.target.value)}
          placeholder="Bắt buộc khi chuyển sang trạng thái khác Đang làm việc"
        />
        <FieldError id="stReason" error={errors.reason} />
      </div>
    </AdminModal>
  );
}
