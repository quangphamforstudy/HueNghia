import { useMemo, useState } from 'react';
import { SCOPE_LABEL, transportApi, typeSeatCount, usableLayout, validateVehicle, transportQueries } from '@/entities/transport';
import type { Errors, SeatLayout, Vehicle, VehicleField, VehicleInput, VehicleStaff, VehicleType } from '@/entities/transport';
import { allLoaded, dataOr, useAction, useQuery, settleBulk } from '@/shared/api';
import { usePaged, useSelection } from '@/shared/lib';
import {
  AdminModal,
  ak,
  BulkBar,
  bulkDeleteRequest,
  ConfirmModal,
  cx,
  fieldA11y,
  FieldError,
  FilterField,
  focusFirstError,
  QueryNotice,
  RowMenu,
  runWithToast,
  SearchSelect,
  SectionBlock,
  showToast,
  StateRows,
  TableFooter,
  Toolbar,
  ToolbarActions,
} from '@/shared/ui';
import type { ConfirmRequest } from '@/shared/ui';

type StatusFilter = '' | 'active' | 'inactive';

const toInput = (v: Vehicle | null): VehicleInput =>
  v ? { ...v } : { plate: '', vehicleTypeId: null, isActive: true, note: '', defaultDriverId: null, defaultHelperId: null };

/** Nhãn + ô tích đứng đáy hàng (như style inline của form xe cũ). */
const checkField = (id: string, label: string, checked: boolean, onChange: (v: boolean) => void) => (
  <div className={ak.fld} style={{ justifyContent: 'flex-end' }}>
    <label className={ak.checkLabel} htmlFor={id} style={{ height: 38 }}>
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /> {label}
    </label>
  </div>
);

function VehicleModal({
  vehicle,
  types,
  layouts,
  staff,
  employeesError,
  onClose,
  onSaved,
}: {
  vehicle: Vehicle | null;
  types: VehicleType[];
  layouts: SeatLayout[];
  staff: VehicleStaff[];
  /** Thông báo khi không tải được danh sách nhân viên (không chặn lưu xe, chỉ không chọn được tài xế/phụ xe). */
  employeesError: string | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const action = useAction();
  const [form, setForm] = useState<VehicleInput>(() => toInput(vehicle));
  const [errors, setErrors] = useState<Errors<VehicleField>>({});
  const set = <K extends keyof VehicleInput>(key: K, value: VehicleInput[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  // Nhóm (tuyến / trung chuyển) chỉ nằm ở loại xe — xe không có nhóm riêng. Chọn được: loại đang bật, chưa xoá (+ loại hiện tại của xe).
  const typeOptions = types.filter((t) => (t.isActive && t.deletedAt === null) || t.id === form.vehicleTypeId);
  const curType = types.find((t) => t.id === form.vehicleTypeId);
  // Xe KHÔNG lưu số ghế: luôn lấy từ loại xe (theo sơ đồ mặc định, không có sơ đồ thì theo số chỗ của loại xe).
  const seats = typeSeatCount(curType, layouts);
  const layout = usableLayout(curType?.defaultLayoutId, layouts);

  const changeType = (v: string) => {
    const t = types.find((x) => x.id === Number(v));
    setForm((f) => ({
      ...f,
      vehicleTypeId: t?.id ?? null,
      // Xe tuyến không có tài xế / phụ xe mặc định (chọn theo từng phơi); xe trung chuyển chỉ có tài xế mặc định, không có phụ xe.
      defaultDriverId: t && t.scope === 'line' ? null : f.defaultDriverId,
      defaultHelperId: null,
    }));
    setErrors((e) => ({ ...e, vehicleTypeId: undefined }));
  };
  // Tài xế mặc định (chỉ xe trung chuyển) = nhân viên loại tài xế — lấy từ DB theo employees.kind. Người đang gán vẫn hiện dù đã nghỉ.
  const staffOptions = (kind: 'driver', current: number | null) => [
    { value: '', label: '— Chưa gán —' },
    ...staff
      .filter((e) => e.kind === kind && (e.isActive || e.id === current))
      .map((e) => ({ value: String(e.id), label: `${e.employeeCode} · ${e.fullName}` })),
  ];

  const submit = async () => {
    const found = validateVehicle(form);
    setErrors(found);
    if (Object.keys(found).length)
      return focusFirstError(found, [
        ['plate', 'vmPlate'],
        ['vehicleTypeId', 'vmType'],
      ]);
    if (await action.run(() => (vehicle ? transportApi.updateVehicle(vehicle.id, form) : transportApi.createVehicle(form)))) {
      showToast('Đã lưu xe.');
      onSaved();
    }
  };

  return (
    <AdminModal
      title={vehicle ? 'Sửa thông tin xe' : 'Thêm xe mới'}
      wide
      onClose={onClose}
      onSubmit={submit}
      submitLabel="Lưu thông tin"
      pending={action.pending}
      error={action.error}
    >
      <div className={ak.fldRow}>
        <div className={ak.fld}>
          <label htmlFor="vmPlate">
            Biển số xe <span className={ak.req}>*</span>
          </label>
          <input
            {...fieldA11y('vmPlate', errors.plate)}
            value={form.plate}
            onChange={(e) => set('plate', e.target.value)}
            placeholder="VD: 51B-123.45"
            autoFocus
          />
          <FieldError id="vmPlate" error={errors.plate} />
        </div>
        <div className={ak.fld}>
          <label htmlFor="vmType">
            Loại xe <span className={ak.req}>*</span>
          </label>
          <SearchSelect
            id="vmType"
            value={form.vehicleTypeId == null ? '' : String(form.vehicleTypeId)}
            onChange={changeType}
            invalid={!!errors.vehicleTypeId}
            describedBy={errors.vehicleTypeId ? 'vmType-err' : undefined}
            options={[
              { value: '', label: '-- Chọn loại xe --' },
              ...typeOptions.map((t) => ({ value: String(t.id), label: `${t.name} — ${SCOPE_LABEL[t.scope]} (${typeSeatCount(t, layouts)} ghế)` })),
            ]}
          />
          <FieldError id="vmType" error={errors.vehicleTypeId} />
        </div>
      </div>
      <div className={ak.fldRow}>
        <div className={ak.fld}>
          <label htmlFor="vmSeats">Số ghế{curType ? ` · theo ${layout ? 'sơ đồ' : 'loại xe'}` : ''}</label>
          <input id="vmSeats" type="number" value={seats} disabled readOnly />
        </div>
        {checkField('vmActive', 'Sẵn sàng hoạt động', form.isActive, (v) => set('isActive', v))}
      </div>
      {curType?.scope === 'shuttle' && (
        <div className={ak.fld}>
          <label htmlFor="vmDriver">Tài xế mặc định</label>
          <SearchSelect
            id="vmDriver"
            value={form.defaultDriverId == null ? '' : String(form.defaultDriverId)}
            onChange={(v) => set('defaultDriverId', v ? Number(v) : null)}
            options={staffOptions('driver', form.defaultDriverId)}
          />
          {employeesError && <div className={ak.fieldHint}>Không tải được danh sách nhân viên: {employeesError}</div>}
        </div>
      )}
      <div className={ak.fld}>
        <label htmlFor="vmNote">Ghi chú</label>
        <input id="vmNote" value={form.note} onChange={(e) => set('note', e.target.value)} placeholder="Ghi chú phương tiện..." />
      </div>
    </AdminModal>
  );
}

/**
 * Thiết lập vận tải > Quản lý xe — danh sách phương tiện (bảng vehicles). Xoá thật: backend chặn khi xe
 * còn được dùng và trả lý do. Bố cục như renderVehiclesView() (admin-vehicles.js) của source cũ.
 */
export function VehiclesPage() {
  const vehicles = useQuery(transportQueries.vehicles());
  const typesQ = useQuery(transportQueries.vehicleTypes());
  const layoutsQ = useQuery(transportQueries.seatLayouts());
  const staffQ = useQuery(transportQueries.vehicleStaff());
  const all = dataOr(vehicles, []);
  const types = dataOr(typesQ, []);
  const layouts = dataOr(layoutsQ, []);
  const staff = dataOr(staffQ, []);
  const [search, setSearch] = useState('');
  const [scope, setScope] = useState('');
  const [status, setStatus] = useState<StatusFilter>('');
  const sel = useSelection<number>();
  const [editing, setEditing] = useState<Vehicle | null | undefined>(undefined);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);

  // Loại xe và sơ đồ ghế quyết định số ghế hiển thị và lọc loại xe trong modal → chưa tải xong thì không mở modal với dữ liệu rỗng giả.
  const related = [
    { label: 'danh sách loại xe', state: typesQ, reload: typesQ.reload },
    { label: 'danh sách sơ đồ ghế', state: layoutsQ, reload: layoutsQ.reload },
  ];
  const ready = allLoaded(typesQ, layoutsQ);
  const openEditor = (v: Vehicle | null) =>
    ready ? setEditing(v) : showToast('Chưa tải xong loại xe và sơ đồ ghế — vui lòng đợi hoặc bấm Thử lại.', 'warning');

  const typeOf = (v: Vehicle) => types.find((t) => t.id === v.vehicleTypeId);

  const filtered = useMemo(() => {
    const kw = search.trim().toLowerCase();
    return all.filter((v) => {
      const t = types.find((x) => x.id === v.vehicleTypeId);
      if (kw && !`${v.plate} ${t?.name ?? ''} ${v.note}`.toLowerCase().includes(kw)) return false;
      if (scope && t?.scope !== scope) return false;
      if (status === 'active' && !v.isActive) return false;
      if (status === 'inactive' && v.isActive) return false;
      return true;
    });
  }, [all, types, search, scope, status]);
  // Phân trang phía frontend (đổi bộ lọc → về trang 1; tải lại → giữ trang).
  const paged = usePaged(filtered, JSON.stringify([search, scope, status]));

  const picked = filtered.filter((v) => sel.selected.has(v.id));
  // Ô đầu bảng chọn / bỏ các dòng của TRANG này; đã chọn ở trang khác vẫn giữ.
  const allChecked = paged.pageItems.length > 0 && paged.pageItems.every((v) => sel.selected.has(v.id));

  // Xe đã có chuyến/phơi bị backend từ chối (409) — bỏ qua và báo lý do, không chặn cả lô; gợi ý Tắt thay vì xóa.
  const toggleActive = async (v: Vehicle) => {
    if (await runWithToast(() => transportApi.setVehicleActive(v.id, !v.isActive), 'Đã cập nhật trạng thái.')) vehicles.reload();
  };
  const remove = (list: Vehicle[]) =>
    setConfirm(
      bulkDeleteRequest({
        title: 'Xoá xe',
        noun: 'xe',
        // Các mục độc lập (không có thứ tự ▲▼, không đụng tới tiền) → xoá song song.
        items: list,
        name: (v) => v.plate,
        removeMany: (vs) =>
          settleBulk(
            vs,
            (v) => v.id,
            (c) => transportApi.deleteVehicles(c.map((v) => v.id)),
          ), // A3: một request cho cả lô
        onDone: () => {
          sel.clear();
          vehicles.reload();
        },
        singleMessage: list.length === 1 ? `Xoá xe ${list[0].plate}?` : undefined,
        failureHint: 'Có thể bấm "Tắt" để ngừng hoạt động xe thay vì xóa.',
      }),
    );

  return (
    <>
      <Toolbar>
        <FilterField label="Tìm kiếm xe" size="search">
          <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Biển số, loại xe..." />
        </FilterField>
        <FilterField label="Nhóm xe" size="select">
          <SearchSelect
            value={scope}
            onChange={setScope}
            options={[
              { value: '', label: 'Tất cả nhóm' },
              { value: 'line', label: 'Xe tuyến' },
              { value: 'shuttle', label: 'Xe trung chuyển' },
            ]}
          />
        </FilterField>
        <FilterField label="Trạng thái" size="select">
          <SearchSelect
            value={status}
            onChange={setStatus}
            options={[
              { value: '', label: 'Tất cả trạng thái' },
              { value: 'active', label: 'Đang hoạt động' },
              { value: 'inactive', label: 'Tạm ngưng' },
            ]}
          />
        </FilterField>
        <ToolbarActions>
          <button type="button" className={cx(ak.btn, ak.btnPrimary)} onClick={() => openEditor(null)}>
            Thêm xe mới
          </button>
        </ToolbarActions>
      </Toolbar>

      <QueryNotice queries={related} />

      <SectionBlock title="Danh sách phương tiện bãi xe" count={vehicles.status === 'success' ? `Hiển thị ${filtered.length} / ${all.length} xe` : undefined}>
        <table className={ak.table}>
          <thead>
            <tr>
              <th className={ak.colStt}>STT</th>
              <th className={ak.colCode}>Biển số</th>
              <th className={ak.colName}>Loại xe</th>
              <th className={ak.colNumber}>Số ghế</th>
              <th className={ak.center}>Nhóm phơi</th>
              <th className={ak.colStatus}>Trạng thái</th>
              <th className={ak.colText}>Ghi chú</th>
              <th className={ak.rowActions}>Thao tác</th>
              <th className={ak.colCheck}>
                <input
                  type="checkbox"
                  aria-label="Chọn tất cả trong trang"
                  checked={allChecked}
                  disabled={!paged.pageItems.length}
                  onChange={(e) => (e.target.checked ? sel.addMany : sel.removeMany)(paged.pageItems.map((v) => v.id))}
                />
              </th>
            </tr>
          </thead>
          <tbody>
            <StateRows state={vehicles} onRetry={vehicles.reload} colSpan={9} count={filtered.length} empty="Không tìm thấy xe phù hợp.">
              {paged.pageItems.map((v, i) => {
                const t = typeOf(v);
                const checked = sel.selected.has(v.id);
                return (
                  <tr key={v.id} className={checked ? ak.selectedRow : undefined}>
                    <td className={ak.colStt}>{paged.start + i + 1}</td>
                    <td className={ak.colCode}>
                      <span className={ak.plate}>{v.plate}</span>
                    </td>
                    <td className={cx(ak.cellTitle, ak.colName)}>{t?.name ?? '—'}</td>
                    <td className={cx(ak.cellTitle, ak.colNumber)}>{typeSeatCount(t, layouts) || '—'}</td>
                    <td className={ak.center}>
                      {t && <span className={cx(ak.badge, t.scope === 'line' ? ak.badgeRed : ak.badgeBlue)}>{SCOPE_LABEL[t.scope]}</span>}
                    </td>
                    <td className={ak.colStatus}>
                      <span className={cx(ak.badge, v.isActive ? ak.badgeOn : ak.badgeOff)}>{v.isActive ? 'Bật' : 'Tắt'}</span>
                    </td>
                    <td className={ak.colText} style={{ color: 'var(--text-sub)' }}>
                      {v.note || '—'}
                    </td>
                    <td className={ak.rowActions}>
                      <RowMenu
                        items={[
                          { label: 'Sửa', onClick: () => openEditor(v) },
                          { label: v.isActive ? 'Tắt' : 'Bật', onClick: () => toggleActive(v) },
                          { label: 'Xoá', danger: true, onClick: () => remove([v]) },
                        ]}
                      />
                    </td>
                    <td className={ak.colCheck}>
                      <input type="checkbox" aria-label={`Chọn xe ${v.plate}`} checked={checked} onChange={(e) => sel.toggle(v.id, e.target.checked)} />
                    </td>
                  </tr>
                );
              })}
            </StateRows>
          </tbody>
        </table>
        <TableFooter page={paged.page} pageSize={paged.pageSize} total={paged.total} onPage={paged.setPage} onPageSize={paged.setPageSize} />
      </SectionBlock>

      {picked.length > 0 && (
        <BulkBar hint={`Đã chọn ${picked.length} xe`}>
          <button type="button" className={ak.btn} onClick={sel.clear}>
            Hủy
          </button>
          <button type="button" className={cx(ak.btn, ak.btnDanger)} onClick={() => remove(picked)}>
            Xoá các xe đã chọn
          </button>
        </BulkBar>
      )}

      {confirm && <ConfirmModal request={confirm} onClose={() => setConfirm(null)} />}
      {editing !== undefined && (
        <VehicleModal
          vehicle={editing}
          types={types}
          layouts={layouts}
          staff={staff}
          employeesError={staffQ.status === 'error' ? staffQ.message : null}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            vehicles.reload();
          }}
        />
      )}
    </>
  );
}
