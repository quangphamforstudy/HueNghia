import { useState } from 'react';
import {
  canAssignRegion,
  CheckGroupPicker,
  needsReason,
  regionKeysOf,
  regionLabel,
  staffApi,
  stationLockReason,
  storedStationIds,
  toEmployeeInput,
  validateEmployee,
  visibleStationIds,
} from '@/entities/staff';
import type { Employee, EmployeeErrors, EmployeeField, EmployeeInput, EmployeeType, Station } from '@/entities/staff';
import { useAction, useStaleGuard } from '@/shared/api';
import { AdminModal, ak, FieldError, fieldA11y, focusFirstError, showToast, DateInput } from '@/shared/ui';

/** Thứ tự ô để đưa con trỏ tới lỗi đầu tiên: [trường, id ô nhập]. */
const EMPLOYEE_FIELD_ORDER: [EmployeeField, string][] = [
  ['fullName', 'emName'],
  ['employeeTypeId', 'emType'],
  ['email', 'emEmail'],
  ['license', 'emLicense'],
  ['licenseExpiry', 'emLicenseExp'],
  ['hiredDate', 'emHired'],
  ['statusCode', 'emStatus'],
  ['leftDate', 'emLeft'],
  ['reason', 'emReason'],
];

/**
 * Thêm / sửa hồ sơ nhân viên (bảng employees, ERD v3.2). Loại quyết định quyền và việc bắt buộc bằng lái; trạm / khu vực quyết định phạm vi xem.
 * `typeBlocked` (trần ủy quyền) và `scope` (phạm vi gán trạm / khu vực) do trang tính và truyền vào.
 */
export function EmployeeModal({
  employee,
  username,
  types,
  stations,
  typeBlocked,
  scope,
  onClose,
  onSaved,
}: {
  employee: Employee | null;
  /** Tên tài khoản của nhân viên (đọc từ danh sách tài khoản theo employee_id); '' = chưa có tài khoản; null = chưa tải được danh sách tài khoản. */
  username: string | null;
  types: EmployeeType[];
  stations: Station[];
  /** Trần ủy quyền: lý do không chọn được loại `t` (quyền mới thêm vượt phạm vi được phép cấp), null = chọn được. */
  typeBlocked: (t: EmployeeType) => string | null;
  /** ERD g: id trạm xem được của người thao tác — chỉ thêm được trạm / khu vực trong tập này; null = không giới hạn (admin gốc). */
  scope: ReadonlySet<number> | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const action = useAction();
  // C1: lưu kèm updated_at lúc mở form; người khác vừa sửa hồ sơ → báo, bấm Lưu lần nữa mới ghi đè.
  const saveGuarded = useStaleGuard(employee?.updatedAt, () => staffApi.getEmployee(employee?.id ?? 0), 'Nhân viên');
  // form.stationIds = các trạm đang TICK (trạm xem được: trạm lẻ + mọi trạm của khu vực đang gán) — chỉ để hiển thị, trạm mới của khu vực tự tick.
  // Khi lưu/so lý do thì rút về `stored`: trạm đã nằm trong khu vực đang gán không ghi thành dòng employee_stations (trừ trạm chính).
  const [form, setForm] = useState<EmployeeInput>(() => {
    const f = toEmployeeInput(employee);
    return { ...f, stationIds: visibleStationIds(f.stationIds, f.regionKeys, stations) };
  });
  const stored: EmployeeInput = { ...form, stationIds: storedStationIds(form.stationIds, form.primaryStationId, form.regionKeys, stations) };
  const [errors, setErrors] = useState<EmployeeErrors>({});
  const set = <K extends keyof EmployeeInput>(key: K, value: EmployeeInput[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    // Sửa ô nào thì xoá lỗi ô đó (ngày vào/nghỉ và trạng thái liên quan nhau).
    setErrors((e) => ({ ...e, [key]: undefined, ...(key === 'statusCode' || key === 'hiredDate' ? { leftDate: undefined } : {}) }));
  };

  const type = types.find((t) => t.id === form.employeeTypeId);
  // Loại ngừng dùng chỉ còn hiện nếu nhân viên đang thuộc loại đó.
  const typeChoices = types.filter((t) => t.isActive || t.id === employee?.employeeTypeId);
  const regions = regionKeysOf(stations);
  const original = { stationIds: employee?.stationIds ?? [], regionKeys: employee?.regionKeys ?? [] };
  const pickStations = (keys: string[]) => {
    const stationIds = keys.map(Number);
    // Khu vực được xem = khu vực có đủ mọi trạm đã tick (tick khu vực tự tick hết trạm, bỏ một trạm thì khu vực tự tắt).
    // Khu vực đang gán mà chưa có trạm active nào thì không nằm trong danh sách tick → giữ nguyên.
    // Khu vực MỚI có trạm ngoài phạm vi của người thao tác thì không gán (các trạm đã tick lưu thành trạm gán lẻ).
    const full = regions.filter(
      (r) => stations.every((s) => s.region !== r || stationIds.includes(s.id)) && canAssignRegion(r, scope, original.regionKeys, stations),
    );
    setForm((f) => ({
      ...f,
      stationIds,
      regionKeys: [...f.regionKeys.filter((k) => !regions.includes(k)), ...full],
      primaryStationId: stationIds.length ? (stationIds.includes(f.primaryStationId ?? -1) ? f.primaryStationId : stationIds[0]) : null,
    }));
    setErrors((e) => ({ ...e, reason: undefined }));
  };

  const submit = async () => {
    const requiresLicense = !!type?.requiresLicense;
    const found = validateEmployee(stored, { original: employee, requiresLicense });
    const blocked = type && typeBlocked(type);
    if (blocked) found.employeeTypeId = `Không chọn được loại này: ${blocked}.`;
    setErrors(found);
    if (Object.keys(found).length) return focusFirstError(found, EMPLOYEE_FIELD_ORDER);
    // Loại không yêu cầu bằng lái thì không lưu hạng/hạn (ô đã ẩn).
    const input = requiresLicense ? stored : { ...stored, license: '', licenseExpiry: '' };
    const ok = await action.run(() => (employee ? saveGuarded((exp) => staffApi.updateEmployee(employee.id, input, exp)) : staffApi.createEmployee(input)));
    if (ok) {
      showToast('Đã lưu nhân viên.');
      onSaved();
    }
  };

  return (
    <AdminModal
      title={employee ? 'Sửa thông tin nhân viên' : 'Thêm nhân viên mới'}
      wide
      onClose={onClose}
      onSubmit={submit}
      submitLabel="Lưu thông tin"
      pending={action.pending}
      error={action.error}
    >
      <h4 className={ak.formSection}>Thông tin cơ bản</h4>
      <div className={ak.fldRow}>
        <div className={ak.fld}>
          <label htmlFor="emName">
            Họ tên nhân viên <span className={ak.req}>*</span>
          </label>
          <input
            {...fieldA11y('emName', errors.fullName)}
            value={form.fullName}
            onChange={(e) => set('fullName', e.target.value)}
            placeholder="VD: Nguyễn Văn A"
            autoFocus
          />
          <FieldError id="emName" error={errors.fullName} />
        </div>
        <div className={ak.fld}>
          <label htmlFor="emCode">Mã nhân viên</label>
          <input
            id="emCode"
            value={employee?.employeeCode ?? ''}
            placeholder="Hệ thống cấp khi lưu"
            readOnly
            disabled
            title="Mã do hệ thống cấp, không đổi khi đổi loại"
          />
        </div>
      </div>
      <div className={ak.fldRow}>
        <div className={ak.fld}>
          <label htmlFor="emType">
            Loại nhân viên <span className={ak.req}>*</span>
          </label>
          <select
            {...fieldA11y('emType', errors.employeeTypeId)}
            value={form.employeeTypeId ?? ''}
            onChange={(e) => set('employeeTypeId', e.target.value ? Number(e.target.value) : null)}
          >
            <option value="">— Chọn loại —</option>
            {typeChoices.map((t) => {
              const blocked = typeBlocked(t);
              return (
                <option key={t.id} value={t.id} disabled={!!blocked}>
                  {t.name}
                  {blocked ? ` — ${blocked}` : ''}
                </option>
              );
            })}
          </select>
          <FieldError id="emType" error={errors.employeeTypeId} />
          {type && (
            <div className={ak.fieldHint}>
              {type.permissions.length ? `${type.permissions.length} quyền` : 'Chưa gán quyền (loại 0 quyền)'}
              {type.requiresLicense && ' · Bắt buộc bằng lái'}
            </div>
          )}
        </div>
        <div className={ak.fld}>
          <label htmlFor="emPhone">Số điện thoại</label>
          <input id="emPhone" value={form.phoneNumber} onChange={(e) => set('phoneNumber', e.target.value)} placeholder="VD: 0912345678" inputMode="tel" />
        </div>
      </div>
      <div className={ak.fldRow}>
        <div className={ak.fld}>
          <label htmlFor="emEmail">Email</label>
          <input {...fieldA11y('emEmail', errors.email)} type="email" value={form.email} onChange={(e) => set('email', e.target.value)} />
          <FieldError id="emEmail" error={errors.email} />
        </div>
        <div className={ak.fld}>
          <label htmlFor="emHired">Ngày vào làm</label>
          <DateInput {...fieldA11y('emHired', errors.hiredDate)} value={form.hiredDate} onChange={(e) => set('hiredDate', e.target.value)} />
          <FieldError id="emHired" error={errors.hiredDate} />
        </div>
      </div>
      <div className={ak.fld}>
        <label htmlFor="emAddress">Địa chỉ</label>
        <input id="emAddress" value={form.address} onChange={(e) => set('address', e.target.value)} />
      </div>

      {type?.requiresLicense && (
        <>
          <h4 className={ak.formSection}>Bằng lái xe</h4>
          <div className={ak.fldRow}>
            <div className={ak.fld}>
              <label htmlFor="emLicense">
                Hạng bằng lái <span className={ak.req}>*</span>
              </label>
              <input
                {...fieldA11y('emLicense', errors.license)}
                value={form.license}
                onChange={(e) => set('license', e.target.value)}
                placeholder="VD: E, FC"
              />
              <FieldError id="emLicense" error={errors.license} />
            </div>
            <div className={ak.fld}>
              <label htmlFor="emLicenseExp">
                Hạn bằng lái <span className={ak.req}>*</span>
              </label>
              <DateInput
                {...fieldA11y('emLicenseExp', errors.licenseExpiry)}
                value={form.licenseExpiry}
                onChange={(e) => set('licenseExpiry', e.target.value)}
              />
              <FieldError id="emLicenseExp" error={errors.licenseExpiry} />
            </div>
          </div>
        </>
      )}

      <h4 className={ak.formSection}>Trạm và phạm vi xem dữ liệu</h4>
      <CheckGroupPicker
        title="Khu vực và trạm làm việc"
        hint={scope ? 'Chỉ thêm được trạm và khu vực nằm trong phạm vi xem của bạn.' : undefined}
        groups={regions.map((r) => {
          const items = stations.filter((s) => s.region === r);
          return {
            key: r,
            label: `${regionLabel(stations, r)} (${items.length} trạm)`,
            items: items.map((s) => {
              const locked = stationLockReason(s.id, scope, original, stations);
              return { key: String(s.id), label: s.name, disabled: !!locked, title: locked ?? undefined };
            }),
          };
        })}
        value={form.stationIds.map(String)}
        onChange={pickStations}
      >
        {!regions.length && <div className={ak.hintInline}>Chưa có trạm nào.</div>}
      </CheckGroupPicker>
      {username && !form.stationIds.length && (
        <div className={ak.note} role="status">
          Nhân viên đã có tài khoản nhưng chưa có trạm xem được: vẫn đăng nhập được nhưng không thấy dữ liệu trạm nào.
        </div>
      )}
      <div className={ak.fld}>
        <label htmlFor="emPrimary">Trạm chính</label>
        <select
          id="emPrimary"
          value={form.primaryStationId ?? ''}
          disabled={!form.stationIds.length}
          onChange={(e) => set('primaryStationId', e.target.value ? Number(e.target.value) : null)}
        >
          {form.primaryStationId == null && <option value="">{form.stationIds.length ? '— Chưa chọn trạm chính —' : '— Chưa chọn trạm —'}</option>}
          {stations
            .filter((s) => form.stationIds.includes(s.id))
            .map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
        </select>
      </div>

      <h4 className={ak.formSection}>Lý do và ghi chú</h4>
      <div className={ak.fldRow}>
        <div className={ak.fld}>
          <label htmlFor="emReason">Lý do {needsReason(stored, employee) && <span className={ak.req}>*</span>}</label>
          <input
            {...fieldA11y('emReason', errors.reason)}
            value={form.reason}
            onChange={(e) => set('reason', e.target.value)}
            placeholder="Bắt buộc khi đổi loại, trạm hoặc khu vực"
          />
          <FieldError id="emReason" error={errors.reason} />
        </div>
        <div className={ak.fld}>
          <label htmlFor="emNote">Ghi chú</label>
          <input id="emNote" value={form.note} onChange={(e) => set('note', e.target.value)} />
        </div>
      </div>

      {employee && (
        <div className={ak.fld}>
          <label>Tài khoản đăng nhập</label>
          <div className={ak.fieldHint}>
            {username === null ? 'Chưa tải được danh sách tài khoản.' : username ? `@${username}` : 'Chưa có tài khoản (tạo ở màn Tài khoản).'}
          </div>
        </div>
      )}
    </AdminModal>
  );
}
