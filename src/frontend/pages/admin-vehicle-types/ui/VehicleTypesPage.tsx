import { useMemo, useState } from 'react';
import {
  ActiveBadge,
  bookableSeatCount,
  DeletedBadge,
  layoutRequired,
  SCOPE_LABEL,
  transportApi,
  amenitiesToText,
  MAX_AMENITIES,
  MAX_AMENITY_LENGTH,
  parseAmenities,
  usableLayout,
  validateVehicleType,
  vehicleTypeDeleteBlock,
  YesNoBadge,
  transportQueries,
} from '@/entities/transport';
import type { Errors, SeatLayout, VehicleScope, VehicleType, VehicleTypeField, VehicleTypeInput } from '@/entities/transport';
import { allLoaded, dataOr, useAction, useQuery, settleBulk } from '@/shared/api';
import { matchTri, triOptions, usePaged, useSelection, BULK_CONCURRENCY } from '@/shared/lib';
import type { TriState } from '@/shared/lib';
import {
  AdminModal,
  ak,
  BulkBar,
  ConfirmModal,
  cx,
  EDIT_ICON,
  fieldA11y,
  FieldError,
  FilterField,
  focusFirstError,
  FormSection,
  guardedDeleteRequest,
  QueryNotice,
  RowMenu,
  runWithToast,
  SearchSelect,
  SectionBlock,
  showToast,
  StateRows,
  TableFooter,
  ToggleGrid,
  Toolbar,
  ToolbarActions,
  YesNoRadio,
} from '@/shared/ui';
import type { ConfirmRequest } from '@/shared/ui';

const SCOPE_OPTIONS = (Object.entries(SCOPE_LABEL) as [VehicleScope, string][]).map(([value, label]) => ({ value, label }));

function VehicleTypeModal({
  type,
  layouts,
  usedBy,
  onClose,
  onSaved,
}: {
  type: VehicleType | null;
  layouts: SeatLayout[];
  usedBy: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const action = useAction();
  const [form, setForm] = useState<VehicleTypeInput>(
    type
      ? {
          name: type.name,
          description: type.description,
          scope: type.scope,
          isPassenger: type.isPassenger,
          isCargo: type.isCargo,
          seatCount: type.seatCount,
          defaultLayoutId: usableLayout(type.defaultLayoutId, layouts)?.id ?? null,
          amenities: type.amenities,
          isActive: type.isActive,
        }
      : { name: '', description: '', scope: 'line', isPassenger: true, isCargo: true, seatCount: 0, defaultLayoutId: null, amenities: [], isActive: true },
  );
  // Ô nhập "mỗi dòng một tiện nghi": giữ nguyên chữ đang gõ (kể cả dòng trống), chỉ tách thành danh sách khi lưu.
  const [amenityText, setAmenityText] = useState(() => amenitiesToText(type?.amenities ?? []));
  const [deleted, setDeleted] = useState(type?.deletedAt != null);
  const [errors, setErrors] = useState<Errors<VehicleTypeField>>({});
  const set = <K extends keyof VehicleTypeInput>(key: K, value: VehicleTypeInput[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined, ...(key === 'isPassenger' || key === 'isCargo' ? { kind: undefined } : {}) }));
  };

  const layout = usableLayout(form.defaultLayoutId, layouts);
  // Xe tuyến chở khách: bắt buộc chọn sơ đồ, số chỗ luôn tính từ sơ đồ. Xe trung chuyển: sơ đồ tùy chọn, không chọn thì nhập số chỗ tay.
  const needLayout = layoutRequired(form);
  const pickLayout = (v: string) => {
    const l = layouts.find((x) => x.id === Number(v));
    setForm((f) => ({ ...f, defaultLayoutId: l?.id ?? null }));
    setErrors((e) => ({ ...e, defaultLayoutId: undefined }));
  };

  const save = async (input: VehicleTypeInput) => {
    if (!type) return transportApi.createVehicleType(input);
    // Radio "Đã xóa" ở form sửa: Có → xoá mềm; Không (khi đang xoá) → khôi phục. Gửi CÙNG yêu cầu với các trường khác
    // (một giao dịch ở backend) — lỗi thì không có gì đổi, tránh trạng thái "đã sửa nhưng chưa xóa".
    const wasDeleted = type.deletedAt !== null;
    await transportApi.updateVehicleType(type.id, input, deleted === wasDeleted ? undefined : deleted);
  };

  const submit = async () => {
    const input = { ...form, amenities: parseAmenities(amenityText) };
    const found = validateVehicleType(input);
    setErrors(found);
    if (Object.keys(found).length)
      return focusFirstError(found, [
        ['name', 'vcName'],
        ['defaultLayoutId', 'vcLayout'],
        ['seatCount', 'vcSeats'],
        ['amenities', 'vcAmenities'],
      ]);
    if (await action.run(() => save(input))) {
      showToast('Đã lưu loại xe.');
      onSaved();
    }
  };

  return (
    <AdminModal
      title={type ? 'Cập nhật loại xe' : 'Tạo mới loại xe'}
      icon={EDIT_ICON}
      wide
      onClose={onClose}
      onSubmit={submit}
      submitLabel={type ? 'Lưu thay đổi' : 'Tạo loại xe'}
      cancelLabel="Hủy bỏ"
      pending={action.pending}
      error={action.error}
    >
      <FormSection>Thông tin cơ bản</FormSection>
      <div className={ak.fld}>
        <label htmlFor="vcName">
          Tên loại xe <span className={ak.req}>*</span>
        </label>
        <input
          {...fieldA11y('vcName', errors.name)}
          value={form.name}
          onChange={(e) => set('name', e.target.value)}
          placeholder="VD: Loại Xe Limousine 11 Chỗ"
          autoFocus
        />
        <FieldError id="vcName" error={errors.name} />
      </div>
      <div className={ak.fld}>
        <label htmlFor="vcDesc">Mô tả</label>
        <textarea
          id="vcDesc"
          rows={4}
          value={form.description}
          onChange={(e) => set('description', e.target.value)}
          placeholder="Nhập nội dung mô tả loại xe..."
        />
      </div>
      <div className={ak.fld}>
        <label htmlFor="vcAmenities">Tiện nghi (hiện trên trang đặt vé của khách)</label>
        <textarea
          {...fieldA11y('vcAmenities', errors.amenities)}
          rows={4}
          value={amenityText}
          onChange={(e) => {
            setAmenityText(e.target.value);
            if (errors.amenities) setErrors((x) => ({ ...x, amenities: undefined }));
          }}
          placeholder="Mỗi dòng một tiện nghi: Wifi, Sạc USB, Nước uống..."
        />
        <p className={ak.fieldHint}>
          Tối đa {MAX_AMENITIES} tiện nghi, mỗi mục tối đa {MAX_AMENITY_LENGTH} ký tự. Để trống thì trang khách ẩn dòng tiện nghi.
        </p>
        <FieldError id="vcAmenities" error={errors.amenities} />
      </div>
      <div className={ak.fldRow}>
        <div className={ak.fld}>
          <label htmlFor="vcScope">Nhóm xe</label>
          <SearchSelect id="vcScope" value={form.scope} onChange={(v) => set('scope', v)} options={SCOPE_OPTIONS} />
        </div>
        <div className={ak.fld}>
          <label htmlFor="vcSeats">Số chỗ khách{layout ? ' · tự tính theo sơ đồ' : ''}</label>
          <input
            {...fieldA11y('vcSeats', errors.seatCount)}
            type="number"
            min={1}
            value={form.isPassenger ? (layout ? bookableSeatCount(layout) : needLayout ? 0 : form.seatCount) : 0}
            disabled={!form.isPassenger || needLayout || !!layout}
            onChange={(e) => set('seatCount', Number(e.target.value))}
          />
          <FieldError id="vcSeats" error={errors.seatCount} />
        </div>
      </div>
      {form.isPassenger && (
        <div className={ak.fld}>
          <label htmlFor="vcLayout">Sơ đồ ghế mặc định {needLayout && <span className={ak.req}>*</span>}</label>
          <SearchSelect
            id="vcLayout"
            value={form.defaultLayoutId == null ? '' : String(form.defaultLayoutId)}
            onChange={pickLayout}
            invalid={!!errors.defaultLayoutId}
            describedBy={errors.defaultLayoutId ? 'vcLayout-err' : undefined}
            options={[
              { value: '', label: needLayout ? '— Chọn sơ đồ ghế —' : '— Không dùng sơ đồ (nhập số chỗ tay) —' },
              ...layouts
                .filter((l) => (l.isActive && l.deletedAt === null) || l.id === form.defaultLayoutId)
                .map((l) => ({ value: String(l.id), label: `${l.name} (${bookableSeatCount(l)} chỗ)` })),
            ]}
          />
          <FieldError id="vcLayout" error={errors.defaultLayoutId} />
          {usedBy > 0 && <div className={ak.fieldHint}>Đang có {usedBy} xe dùng loại này — đổi sơ đồ sẽ đổi số ghế của các xe này.</div>}
        </div>
      )}

      <FormSection spaced>Phân loại &amp; trạng thái</FormSection>
      <ToggleGrid columns={type ? 2 : 3}>
        <YesNoRadio name="vcPassenger" label="Chở khách" value={form.isPassenger} onChange={(v) => set('isPassenger', v)} />
        <YesNoRadio name="vcCargo" label="Chở hàng" value={form.isCargo} onChange={(v) => set('isCargo', v)} />
        <YesNoRadio name="vcActive" label="Kích hoạt" value={form.isActive} onChange={(v) => set('isActive', v)} />
        {type && <YesNoRadio name="vcDeleted" label="Đã xóa" value={deleted} onChange={setDeleted} />}
      </ToggleGrid>
      <FieldError id="vcKind" error={errors.kind} />
    </AdminModal>
  );
}

/**
 * Thiết lập vận tải > Loại xe — danh mục loại phương tiện (bảng vehicle_types, xoá mềm).
 * Bố cục như renderVehicleCategoriesView() (admin-vehicle-categories.js) của source cũ.
 */
export function VehicleTypesPage() {
  const types = useQuery(transportQueries.vehicleTypes());
  const layoutsQ = useQuery(transportQueries.seatLayouts());
  const vehiclesQ = useQuery(transportQueries.vehicles());
  const layouts = dataOr(layoutsQ, []);
  const vehicles = dataOr(vehiclesQ, []);
  // Sơ đồ ghế (chọn trong modal) và danh sách xe (cảnh báo đang dùng) là điều kiện của mọi thao tác ghi → chưa tải xong thì chặn, không chạy với dữ liệu rỗng giả.
  const related = [
    { label: 'danh sách sơ đồ ghế', state: layoutsQ, reload: layoutsQ.reload },
    { label: 'danh sách xe', state: vehiclesQ, reload: vehiclesQ.reload },
  ];
  const ready = allLoaded(layoutsQ, vehiclesQ);
  const NOT_READY = 'Chưa tải xong sơ đồ ghế và danh sách xe — vui lòng đợi hoặc bấm Thử lại.';
  const usedBy = (id: number) => vehicles.filter((v) => v.vehicleTypeId === id).length;
  const all = dataOr(types, []);
  const [search, setSearch] = useState('');
  const [passenger, setPassenger] = useState<TriState>('');
  const [cargo, setCargo] = useState<TriState>('');
  const [active, setActive] = useState<TriState>('');
  const [deleted, setDeleted] = useState<TriState>('');
  const sel = useSelection<number>();
  const [editing, setEditing] = useState<VehicleType | null | undefined>(undefined);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const openEditor = (t: VehicleType | null) => (ready ? setEditing(t) : showToast(NOT_READY, 'warning'));

  const filtered = useMemo(() => {
    const kw = search.trim().toLowerCase();
    return all.filter((t) => {
      if (kw && !`${t.name} ${t.description}`.toLowerCase().includes(kw)) return false;
      if (!matchTri(passenger, t.isPassenger)) return false;
      if (!matchTri(cargo, t.isCargo)) return false;
      if (!matchTri(active, t.isActive)) return false;
      if (!matchTri(deleted, t.deletedAt !== null)) return false;
      return true;
    });
  }, [all, search, passenger, cargo, active, deleted]);
  // Phân trang phía frontend (đổi bộ lọc → về trang 1; tải lại → giữ trang).
  const paged = usePaged(filtered, JSON.stringify([search, passenger, cargo, active, deleted]));

  const picked = filtered.filter((t) => sel.selected.has(t.id));
  // Ô đầu bảng chọn / bỏ các dòng của TRANG này; đã chọn ở trang khác vẫn giữ.
  const allChecked = paged.pageItems.length > 0 && paged.pageItems.every((t) => sel.selected.has(t.id));

  // Chặn cứng: loại xe còn xe thuộc về thì không xóa được, chỉ Tắt (xem model/usage.ts).
  const remove = (list: VehicleType[]) => {
    if (!ready) return showToast(NOT_READY, 'warning');
    const live = list.filter((t) => t.deletedAt === null);
    if (!live.length) return showToast('Các loại xe đã chọn đều đã xóa.', 'warning');
    setConfirm(
      guardedDeleteRequest({
        title: 'Xoá loại xe',
        noun: 'loại xe',
        // Các mục độc lập (không có thứ tự ▲▼, không đụng tới tiền) → xoá song song.
        concurrency: BULK_CONCURRENCY,
        items: live,
        name: (t) => t.name,
        block: (t) => vehicleTypeDeleteBlock(t, vehicles),
        removeMany: (ts) =>
          settleBulk(
            ts,
            (t) => t.id,
            (c) => transportApi.deleteVehicleTypes(c.map((t) => t.id)),
          ), // A3: một request cho cả lô
        disable: { isActive: (t) => t.isActive, run: (t) => transportApi.setVehicleTypeActive(t.id, false) },
        onDone: () => {
          sel.clear();
          types.reload();
        },
      }),
    );
  };

  const toggleActive = async (t: VehicleType) => {
    if (!ready) return showToast(NOT_READY, 'warning');
    const n = usedBy(t.id);
    if (t.isActive && n > 0) {
      return setConfirm({
        title: 'Tắt loại xe',
        message: `Loại xe "${t.name}" đang có ${n} xe dùng. Tắt loại xe thì không chọn được cho xe mới, các xe hiện có vẫn giữ nguyên. Tiếp tục tắt?`,
        confirmLabel: 'Tắt',
        run: async () => {
          await transportApi.setVehicleTypeActive(t.id, false);
          showToast('Đã cập nhật trạng thái kích hoạt.');
          types.reload();
        },
      });
    }
    if (await runWithToast(() => transportApi.setVehicleTypeActive(t.id, !t.isActive), 'Đã cập nhật trạng thái kích hoạt.')) types.reload();
  };
  const restore = async (t: VehicleType) => {
    if (await runWithToast(() => transportApi.restoreVehicleType(t.id), `Đã khôi phục loại xe "${t.name}".`)) types.reload();
  };

  return (
    <>
      <Toolbar>
        <FilterField label="Tìm kiếm loại xe" size="searchSm">
          <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tên loại xe, nội dung..." />
        </FilterField>
        <FilterField label="Phân loại" size="grow">
          <SearchSelect value={passenger} onChange={setPassenger} options={triOptions('Chở khách — Tất cả', 'Có chở khách', 'Không chở khách')} />
        </FilterField>
        <FilterField label={' '} size="grow">
          <SearchSelect value={cargo} onChange={setCargo} options={triOptions('Chở hàng — Tất cả', 'Có chở hàng', 'Không chở hàng')} />
        </FilterField>
        <FilterField label="Trạng thái" size="grow">
          <SearchSelect value={active} onChange={setActive} options={triOptions('Kích hoạt — Tất cả', 'Được kích hoạt', 'Chưa kích hoạt')} />
        </FilterField>
        <FilterField label={' '} size="grow">
          <SearchSelect value={deleted} onChange={setDeleted} options={triOptions('Đã xóa — Tất cả', 'Đã xóa', 'Chưa xóa', { falseFirst: true })} />
        </FilterField>
        <ToolbarActions>
          <button type="button" className={cx(ak.btn, ak.btnPrimary)} onClick={() => openEditor(null)}>
            + Tạo Mới
          </button>
        </ToolbarActions>
      </Toolbar>

      <QueryNotice queries={related} />

      <SectionBlock>
        <table className={ak.table}>
          <thead>
            <tr>
              <th className={ak.colStt} style={{ width: 60 }}>
                STT
              </th>
              <th className={ak.colName}>Tên loại xe</th>
              <th className={ak.colStatus} style={{ width: 110 }}>
                Chở khách
              </th>
              <th className={ak.colStatus} style={{ width: 110 }}>
                Chở hàng
              </th>
              <th className={ak.colStatus} style={{ width: 130 }}>
                Kích hoạt
              </th>
              <th className={ak.colStatus} style={{ width: 110 }}>
                Đã xóa
              </th>
              <th className={ak.rowActions} style={{ width: 120 }}>
                Thao tác
              </th>
              <th className={ak.colCheck}>
                <input
                  type="checkbox"
                  aria-label="Chọn tất cả trong trang"
                  checked={allChecked}
                  disabled={!paged.pageItems.length}
                  onChange={(e) => (e.target.checked ? sel.addMany : sel.removeMany)(paged.pageItems.map((t) => t.id))}
                />
              </th>
            </tr>
          </thead>
          <tbody>
            <StateRows state={types} onRetry={types.reload} colSpan={8} count={filtered.length} empty="Không tìm thấy loại xe nào.">
              {paged.pageItems.map((t, i) => {
                const isDeleted = t.deletedAt !== null;
                const checked = sel.selected.has(t.id);
                return (
                  <tr key={t.id} className={checked ? ak.selectedRow : undefined}>
                    <td className={ak.colStt} style={{ fontWeight: 700, color: 'var(--text-sub)' }}>
                      {paged.start + i + 1}
                    </td>
                    <td>
                      <div style={{ fontWeight: 700, color: 'var(--black)', fontSize: 14 }}>{t.name}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-sub)', lineHeight: 1.3, marginTop: 2 }}>{t.description || 'Chưa có mô tả'}</div>
                      {t.deletedAt === null && layoutRequired(t) && !usableLayout(t.defaultLayoutId, layouts) && (
                        <div style={{ fontSize: 12, color: 'var(--red)', fontWeight: 700, marginTop: 2 }}>Chưa có sơ đồ ghế — mở Sửa để chọn sơ đồ</div>
                      )}
                    </td>
                    <td className={ak.colStatus}>
                      <YesNoBadge value={t.isPassenger} />
                    </td>
                    <td className={ak.colStatus}>
                      <YesNoBadge value={t.isCargo} />
                    </td>
                    <td className={ak.colStatus}>
                      <ActiveBadge active={t.isActive} />
                    </td>
                    <td className={ak.colStatus}>
                      <DeletedBadge deleted={isDeleted} />
                    </td>
                    <td className={ak.rowActions}>
                      <RowMenu
                        items={[
                          { label: 'Sửa', onClick: () => openEditor(t) },
                          { label: t.isActive ? 'Tắt' : 'Bật', onClick: () => toggleActive(t) },
                          isDeleted ? { label: 'Khôi phục', onClick: () => restore(t) } : { label: 'Xoá', danger: true, onClick: () => remove([t]) },
                        ]}
                      />
                    </td>
                    <td className={ak.colCheck}>
                      <input type="checkbox" aria-label={`Chọn ${t.name}`} checked={checked} onChange={(e) => sel.toggle(t.id, e.target.checked)} />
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
        <BulkBar hint={`Đã chọn ${picked.length} loại xe`}>
          <button type="button" className={ak.btn} onClick={sel.clear}>
            Hủy
          </button>
          <button type="button" className={cx(ak.btn, ak.btnDanger)} onClick={() => remove(picked)}>
            Xoá các loại xe đã chọn
          </button>
        </BulkBar>
      )}

      {confirm && <ConfirmModal request={confirm} onClose={() => setConfirm(null)} />}
      {editing !== undefined && (
        <VehicleTypeModal
          type={editing}
          layouts={layouts}
          usedBy={editing ? usedBy(editing.id) : 0}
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
