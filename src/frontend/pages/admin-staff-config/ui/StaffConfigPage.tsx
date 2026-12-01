import { useMemo, useState } from 'react';
import { hasPermission, isRootAdmin, useSession } from '@/entities/session';
import { employeeTypeApi, exceedsCeiling, PermissionPicker, protectedKeysOf, usePermissionCatalog, validateEmployeeType, staffQueries } from '@/entities/staff';
import type { EmployeeType, EmployeeTypeErrors, EmployeeTypeField, EmployeeTypeInput, PermissionCatalog } from '@/entities/staff';
import { grantCeiling } from '@/features/hr-delegation';
import type { GrantCeiling } from '@/features/hr-delegation';
import { allLoaded, describeError, latestById, useAction, useQuery, useStaleGuard } from '@/shared/api';
import { usePaged } from '@/shared/lib';
import type { QueryState } from '@/shared/api';
import {
  AdminModal,
  ak,
  cx,
  fieldA11y,
  FieldError,
  FilterField,
  focusFirstError,
  Note,
  QueryNotice,
  RowMenu,
  SectionBlock,
  showToast,
  StateRows,
  StatusBadge,
  TableFooter,
  Toolbar,
  ToolbarActions,
} from '@/shared/ui';

type PermStatus = '' | 'assigned' | 'unassigned';
type UseStatus = '' | 'active' | 'inactive';

const FIELD_ORDER: [EmployeeTypeField, string][] = [['name', 'etName']];

/**
 * Form loại nhân viên (employee_types). Admin gốc ghi mọi loại; HR (manage_hr) ghi loại THƯỜNG trong trần ủy quyền; còn lại chỉ xem (`readOnly`).
 * Mã do hệ thống sinh từ tên lúc tạo, không nhập, không sửa (T6). Quyền để trống = loại 0 quyền, hợp lệ.
 */
function TypeModal({
  type,
  catalog,
  readOnly,
  ceiling,
  onClose,
  onSaved,
}: {
  type: EmployeeType | null;
  catalog: QueryState<PermissionCatalog>;
  readOnly: boolean;
  /** `all` = admin gốc (thấy ô "Loại nhân sự"); `limited` = HR: chỉ THÊM được quyền trong trần, không thấy ô "Loại nhân sự". */
  ceiling: GrantCeiling;
  onClose: () => void;
  onSaved: () => void;
}) {
  const canManageHr = ceiling.kind === 'all';
  const original = type?.permissions ?? [];
  // Quyền ngoài trần mà loại chưa có → khoá; quyền loại đã có từ trước vẫn bỏ tick / tick lại được (chỉ phần THÊM mới bị xét).
  const lockedPerm = (key: string) =>
    ceiling.kind === 'limited' && !ceiling.keys.has(key) && !original.includes(key) ? { reason: 'Ngoài phạm vi quyền bạn được phép cấp' } : null;
  const action = useAction();
  // C1: lưu kèm updated_at lúc mở form; người khác vừa sửa loại → báo, bấm Lưu lần nữa mới ghi đè.
  const saveGuarded = useStaleGuard(type?.updatedAt, () => employeeTypeApi.getEmployeeType(type?.id ?? 0), 'Loại nhân viên');
  const [form, setForm] = useState<EmployeeTypeInput>(() => ({
    name: type?.name ?? '',
    requiresLicense: type?.requiresLicense ?? false,
    isActive: type?.isActive ?? true,
    note: type?.note ?? '',
    permissions: type?.permissions ?? [],
    grantablePermissions: type?.grantablePermissions ?? [],
  }));
  const catalogData = catalog.status === 'success' ? catalog.data : null;
  const protectedKeys = useMemo(() => protectedKeysOf(catalogData ?? { groups: [] }), [catalogData]);
  // Ô tick "Loại nhân sự" chỉ là giao diện: lúc mở form suy từ việc loại có quyền protects_holder; không có cột riêng trong DB.
  const [isHr, setIsHr] = useState(() => (type?.permissions ?? []).some((k) => protectedKeys.has(k)));
  const [hrError, setHrError] = useState('');
  const [errors, setErrors] = useState<EmployeeTypeErrors>({});
  const toggleHr = (on: boolean) => {
    if (!on && type && type.employeeCount > 0 && isHr && !window.confirm(`Loại này có ${type.employeeCount} nhân viên sẽ mất bảo vệ nhóm nhân sự. Tiếp tục?`))
      return;
    setIsHr(on);
    setHrError('');
    // Bỏ tick: gỡ quyền protects_holder và danh sách quyền được phép cấp.
    if (!on) setForm((f) => ({ ...f, permissions: f.permissions.filter((k) => !protectedKeys.has(k)), grantablePermissions: [] }));
  };
  const set = <K extends keyof EmployeeTypeInput>(key: K, value: EmployeeTypeInput[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };
  const submit = async () => {
    const found = validateEmployeeType(form);
    setErrors(found);
    if (Object.keys(found).length) return focusFirstError(found, FIELD_ORDER);
    if (isHr && !form.permissions.some((k) => protectedKeys.has(k)))
      return setHrError('Loại nhân sự phải có ít nhất một quyền Quản lý nhân sự hoặc Quản lý tài khoản. Chọn quyền hoặc bỏ tick.');
    if (ceiling.kind === 'limited' && exceedsCeiling(original, form.permissions, ceiling.keys).length)
      return setHrError('Có quyền ngoài phạm vi bạn được phép cấp. Bỏ tick các quyền đó.');
    // Đổi requires_license của loại đang có nhân viên: báo số nhân viên bị ảnh hưởng, xác nhận, áp ngay.
    if (
      type &&
      type.employeeCount > 0 &&
      type.requiresLicense !== form.requiresLicense &&
      !window.confirm(`Loại này có ${type.employeeCount} nhân viên; thay đổi có hiệu lực ngay cho tất cả. Tiếp tục?`)
    )
      return;
    const ok = await action.run(() =>
      type ? saveGuarded((exp) => employeeTypeApi.updateEmployeeType(type.id, form, exp)) : employeeTypeApi.createEmployeeType(form),
    );
    if (ok) {
      showToast(type ? 'Đã lưu loại nhân viên.' : 'Đã thêm loại nhân viên.');
      onSaved();
    }
  };

  return (
    <AdminModal
      title={readOnly ? `Loại nhân viên — ${type?.name ?? ''}` : type ? 'Sửa loại nhân viên' : 'Thêm loại nhân viên'}
      wide
      onClose={onClose}
      onSubmit={readOnly ? undefined : submit}
      pending={action.pending}
      error={action.error}
    >
      <fieldset disabled={readOnly} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        <div className={ak.fld}>
          <label htmlFor="etName">
            Tên loại nhân viên <span className={ak.req}>*</span>
          </label>
          <input
            {...fieldA11y('etName', errors.name)}
            value={form.name}
            onChange={(e) => set('name', e.target.value)}
            placeholder="VD: Nhân viên tổng đài"
            autoFocus={!readOnly}
          />
          <FieldError id="etName" error={errors.name} />
          <div className={ak.fieldHint}>{type ? `Mã hệ thống: ${type.code} (không đổi khi đổi tên)` : 'Mã do hệ thống tự sinh từ tên khi lưu.'}</div>
        </div>
        <div className={ak.fld}>
          <label className={ak.checkLabel}>
            <input type="checkbox" checked={form.requiresLicense} onChange={(e) => set('requiresLicense', e.target.checked)} />
            Bắt buộc hạng và hạn bằng lái
          </label>
        </div>
        <div className={ak.fld}>
          <label htmlFor="etNote">Ghi chú</label>
          <input id="etNote" value={form.note} onChange={(e) => set('note', e.target.value)} />
        </div>
        {!!type && type.employeeCount > 0 && !readOnly && (
          <Note>Sửa quyền của loại có hiệu lực ngay cho {type.employeeCount} nhân viên đang thuộc loại này.</Note>
        )}
        {/* Ô "Loại nhân sự" chỉ admin gốc thấy (ERD): HR không tạo được người nhân sự khác. Chế độ xem vẫn hiện để biết loại thuộc nhóm nào. */}
        {(canManageHr || readOnly) && (
          <div className={ak.fld}>
            <label className={ak.checkLabel}>
              <input type="checkbox" checked={isHr} onChange={(e) => toggleHr(e.target.checked)} />
              Loại nhân sự (nhóm được bảo vệ)
            </label>
          </div>
        )}
        {hrError && <div className={ak.textRed}>{hrError}</div>}
        <PermissionPicker
          title="Phân quyền theo chức năng"
          hint={
            ceiling.kind === 'limited' && !readOnly
              ? 'Chỉ thêm được quyền trong phạm vi bạn được phép cấp (ô bị khoá là ngoài phạm vi). Bỏ bớt quyền thì luôn được.'
              : undefined
          }
          catalog={catalog}
          value={form.permissions}
          onChange={readOnly ? undefined : (p) => set('permissions', p)}
          hide={(p) => p.protectsHolder && !isHr}
          locked={readOnly ? undefined : (p) => lockedPerm(p.key)}
        />
        {isHr && (
          <PermissionPicker
            title="Quyền được phép cấp cho người khác"
            catalog={catalog}
            value={form.grantablePermissions}
            onChange={readOnly ? undefined : (p) => set('grantablePermissions', p)}
            hide={(p) => p.protectsHolder}
          />
        )}
      </fieldset>
    </AdminModal>
  );
}

/**
 * Nhân sự > Cấu hình nhân sự — tab Loại nhân viên (bảng employee_types, ERD v3.2): cờ requires_license và quyền của loại (có thể 0 quyền).
 * Loại nhóm HR (có quyền protects_holder) hiện kèm chip "Nhóm HR"; tạo và sửa bằng ô tick "Loại nhân sự" trong form — chỉ admin gốc.
 * HR (manage_hr) thêm, sửa, ngừng dùng LOẠI THƯỜNG trong trần ủy quyền; loại nhóm HR thì HR chỉ xem (ERD quy tắc n). Không xóa: ngừng dùng bằng is_active.
 * Trang chỉ có khung này, không chia tab (trạng thái làm việc, tham số đăng nhập chưa có giao diện).
 */
export function StaffConfigPage() {
  const session = useSession();
  const root = !!session && isRootAdmin(session);
  const isHrUser = hasPermission(session, 'manage_hr');
  const types = useQuery(staffQueries.employeeTypes());
  // Trần ủy quyền lấy thẳng từ phiên (C2: grantable_permissions), không cần tải danh sách nhân viên.
  const ceiling = grantCeiling(session);
  const catalog = usePermissionCatalog();
  const [search, setSearch] = useState('');
  const [permStatus, setPermStatus] = useState<PermStatus>('');
  const [useStatus, setUseStatus] = useState<UseStatus>('');
  const [editing, setEditing] = useState<EmployeeType | null | undefined>(undefined);

  const catalogData = catalog.status === 'success' ? catalog.data : null;
  const protectedKeys = useMemo(() => protectedKeysOf(catalogData ?? { groups: [] }), [catalogData]);
  const isHrType = (t: EmployeeType) => t.permissions.some((k) => protectedKeys.has(k));
  // Admin gốc sửa mọi loại; HR chỉ loại thường (loại nhóm HR: chỉ xem).
  const canEditType = (t: EmployeeType) => root || (isHrUser && !isHrType(t));
  const canCreate = root || isHrUser;
  // HR cần trần ủy quyền và danh mục quyền (để nhận loại nhóm HR) trước khi mở form ghi; truy vấn lỗi thì tải lại khi bấm.
  const openEditor = (t: EmployeeType | null) => {
    if (root || allLoaded(catalog)) return setEditing(t);
    showToast('Chưa tải xong dữ liệu phân quyền — vui lòng đợi hoặc bấm Thử lại.', 'warning');
  };
  // Danh sách loại có StateRows riêng; báo lỗi các truy vấn phụ kèm nút Thử lại.
  const related = [{ label: 'danh mục quyền', state: catalog, reload: catalog.reload }];

  // Ngừng dùng = không cho chọn cho nhân viên mới, vẫn giữ lịch sử (thay nút Xóa).
  // R2: đọc lại loại mới nhất rồi chỉ đổi is_active — không gửi lại tên/quyền cũ trong danh sách.
  const toggleActive = async (t: EmployeeType) => {
    try {
      const fresh = await latestById(() => employeeTypeApi.getEmployeeType(t.id), 'Loại nhân viên');
      if (fresh.isActive !== t.isActive) {
        showToast('Loại nhân viên vừa được người khác đổi trạng thái — đã tải lại danh sách.', 'warning');
        return types.reload();
      }
      await employeeTypeApi.updateEmployeeType(t.id, { ...fresh, isActive: !fresh.isActive }, fresh.updatedAt);
      showToast(t.isActive ? 'Đã ngừng dùng loại nhân viên.' : 'Đã cho dùng lại loại nhân viên.');
      types.reload();
    } catch (e) {
      showToast(describeError(e), 'error');
    }
  };

  const typeList = types.status === 'success' ? types.data : null;
  const filtered = useMemo(() => {
    const kw = search.trim().toLowerCase();
    return (typeList ?? []).filter((t) => {
      if (permStatus === 'unassigned' && t.permissions.length) return false;
      if (permStatus === 'assigned' && !t.permissions.length) return false;
      if (useStatus === 'active' && !t.isActive) return false;
      if (useStatus === 'inactive' && t.isActive) return false;
      return !kw || `${t.name} ${t.code}`.toLowerCase().includes(kw);
    });
  }, [typeList, search, permStatus, useStatus]);
  // Phân trang phía frontend (đổi bộ lọc → về trang 1; tải lại → giữ trang).
  const paged = usePaged(filtered, JSON.stringify([search, permStatus, useStatus]));

  return (
    <>
      {!root && isHrUser && <Note>Bạn thêm, sửa được loại nhân viên thường với các quyền trong phạm vi được phép cấp. Loại nhóm nhân sự chỉ xem.</Note>}
      {!root && !isHrUser && <Note>Bạn đang ở chế độ chỉ xem.</Note>}
      <Toolbar>
        <FilterField label="Tìm kiếm" size="search">
          <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tên hoặc mã loại nhân viên..." />
        </FilterField>
        <FilterField label="Trạng thái phân quyền" size="select">
          <select value={permStatus} onChange={(e) => setPermStatus(e.target.value as PermStatus)}>
            <option value="">Tất cả trạng thái</option>
            <option value="unassigned">Chưa gán quyền</option>
            <option value="assigned">Đã gán quyền</option>
          </select>
        </FilterField>
        <FilterField label="Trạng thái sử dụng" size="select">
          <select value={useStatus} onChange={(e) => setUseStatus(e.target.value as UseStatus)}>
            <option value="">Tất cả</option>
            <option value="active">Đang dùng</option>
            <option value="inactive">Ngừng dùng</option>
          </select>
        </FilterField>
        <ToolbarActions>
          <button
            type="button"
            className={ak.btn}
            onClick={() => {
              setSearch('');
              setPermStatus('');
              setUseStatus('');
            }}
          >
            Đặt lại
          </button>
          {canCreate && (
            <button type="button" className={cx(ak.btn, ak.btnPrimary)} onClick={() => openEditor(null)}>
              Thêm loại nhân viên
            </button>
          )}
        </ToolbarActions>
      </Toolbar>
      <QueryNotice queries={related} />

      <SectionBlock title="Loại nhân viên & cụm phân quyền" count={types.status === 'success' ? `${filtered.length} loại nhân viên` : undefined}>
        <table className={ak.table}>
          <thead>
            <tr>
              <th className={ak.colStt}>STT</th>
              <th className={ak.colName}>Tên loại nhân viên</th>
              <th className={ak.colCode}>Mã</th>
              <th className={ak.center}>Bằng lái</th>
              <th className={ak.colNumber}>Số nhân viên</th>
              <th className={ak.center}>Cụm phân quyền</th>
              <th className={ak.colStatus}>Trạng thái</th>
              <th className={ak.rowActions}>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            <StateRows state={types} onRetry={types.reload} colSpan={10} count={filtered.length} empty="Chưa có loại nhân viên nào phù hợp.">
              {paged.pageItems.map((t, i) => (
                <tr key={t.id}>
                  <td className={ak.num}>{paged.start + i + 1}</td>
                  <td className={ak.colName}>
                    <b>{t.name}</b>
                    {isHrType(t) && (
                      <>
                        {' '}
                        <StatusBadge tone="on">Nhóm HR</StatusBadge>
                      </>
                    )}
                    {t.note && <div className={ak.cellSub}>{t.note}</div>}
                  </td>
                  <td className={cx(ak.mono, ak.colCode)}>{t.code}</td>
                  <td className={ak.center}>{t.requiresLicense ? 'Bắt buộc' : '—'}</td>
                  <td className={ak.colNumber}>{t.employeeCount}</td>
                  <td className={ak.center}>
                    {t.permissions.length ? `${t.permissions.length} quyền đã gán` : <span className={ak.hintInline}>Chưa gán quyền</span>}
                  </td>
                  <td className={ak.colStatus}>
                    <StatusBadge tone={t.isActive ? 'on' : 'off'}>{t.isActive ? 'Đang dùng' : 'Ngừng dùng'}</StatusBadge>
                  </td>
                  <td className={ak.rowActions}>
                    <RowMenu
                      items={[
                        { label: canEditType(t) ? 'Sửa' : 'Xem', onClick: () => openEditor(t) },
                        ...(canEditType(t) ? [{ label: t.isActive ? 'Ngừng dùng' : 'Dùng lại', danger: t.isActive, onClick: () => void toggleActive(t) }] : []),
                      ]}
                    />
                  </td>
                </tr>
              ))}
            </StateRows>
          </tbody>
        </table>
        <TableFooter page={paged.page} pageSize={paged.pageSize} total={paged.total} onPage={paged.setPage} onPageSize={paged.setPageSize} />
      </SectionBlock>

      {editing !== undefined && (
        <TypeModal
          type={editing}
          catalog={catalog}
          readOnly={editing !== null && !canEditType(editing)}
          ceiling={ceiling}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            types.reload();
          }}
        />
      )}
    </>
  );
}
