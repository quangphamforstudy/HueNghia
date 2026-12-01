import { useState } from 'react';
import { byOrder, networkApi, validateStation } from '@/entities/network';
import type { Errors, Region, Station, StationField, StationInput } from '@/entities/network';
import { useAction, useStaleGuard } from '@/shared/api';
import { formatDateTime } from '@/shared/lib';
import { AdminModal, ak, EDIT_ICON, FieldError, fieldA11y, focusFirstError, SearchSelect, showToast, YesNoRadio } from '@/shared/ui';

/** Thêm / sửa trạm xe (station). Mã trạm do backend tự sinh nên chỉ hiện khi sửa. */
export function StationModal({
  station,
  defaultRegionId,
  regions,
  onClose,
  onSaved,
}: {
  station: Station | null;
  defaultRegionId: number | null;
  regions: Region[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const action = useAction();
  // C1: gửi updated_at của trạm lúc mở form; người khác đã lưu sau đó → 409 STALE, đọc lại mốc mới và báo.
  const saveGuarded = useStaleGuard(station?.updatedAt, () => networkApi.getStation(station?.id ?? 0), 'Trạm xe');
  const [form, setForm] = useState<StationInput>(
    station
      ? {
          name: station.name,
          regionId: station.regionId,
          address: station.address,
          hotlineCargo: station.hotlineCargo,
          hotlineTicket: station.hotlineTicket,
          active: station.active,
        }
      : { name: '', regionId: defaultRegionId, address: '', hotlineCargo: '', hotlineTicket: '', active: true },
  );
  const [errors, setErrors] = useState<Errors<StationField>>({});
  const set = <K extends keyof StationInput>(key: K, value: StationInput[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  // Chỉ tỉnh đang bật; tỉnh hiện tại của trạm (nếu đã tắt) vẫn giữ trong danh sách.
  const regionOptions = [
    { value: '', label: '— Chọn tỉnh —' },
    ...[...regions]
      .sort(byOrder)
      .filter((r) => r.active || r.id === form.regionId)
      .map((r) => ({ value: String(r.id), label: r.name })),
  ];

  const submit = async () => {
    const found = validateStation(form);
    setErrors(found);
    if (Object.keys(found).length)
      return focusFirstError(found, [
        ['name', 'stName'],
        ['regionId', 'stRegion'],
      ]);
    if (await action.run(() => (station ? saveGuarded((exp) => networkApi.updateStation(station.id, form, exp)) : networkApi.createStation(form)))) {
      showToast(station ? 'Đã lưu trạm.' : 'Đã thêm trạm.');
      onSaved();
    }
  };

  return (
    <AdminModal
      title={station ? 'Sửa trạm' : 'Thêm trạm mới'}
      icon={EDIT_ICON}
      onClose={onClose}
      onSubmit={submit}
      submitLabel="Lưu"
      pending={action.pending}
      error={action.error}
    >
      <div className={ak.fld}>
        <label htmlFor="stName">
          Tên trạm <span className={ak.req}>*</span>
        </label>
        <input
          {...fieldA11y('stName', errors.name)}
          value={form.name}
          onChange={(e) => set('name', e.target.value)}
          placeholder="VD: 508 Kinh Dương Vương"
          autoFocus
        />
        <FieldError id="stName" error={errors.name} />
      </div>
      <div className={ak.fldRow}>
        {station && (
          <div className={ak.fld}>
            <label htmlFor="stCode">Mã trạm (tự sinh)</label>
            <input id="stCode" value={station.code} disabled />
          </div>
        )}
        <div className={ak.fld}>
          <label htmlFor="stRegion">
            Tỉnh <span className={ak.req}>*</span>
          </label>
          <SearchSelect
            id="stRegion"
            value={form.regionId == null ? '' : String(form.regionId)}
            onChange={(v) => set('regionId', v ? Number(v) : null)}
            options={regionOptions}
            invalid={!!errors.regionId}
            describedBy={errors.regionId ? 'stRegion-err' : undefined}
          />
          <FieldError id="stRegion" error={errors.regionId} />
        </div>
      </div>
      <div className={ak.fld}>
        <label htmlFor="stAddress">Địa chỉ</label>
        <input id="stAddress" value={form.address} onChange={(e) => set('address', e.target.value)} placeholder="Số nhà, đường, phường/xã..." />
      </div>
      <div className={ak.fldRow}>
        <div className={ak.fld}>
          <label htmlFor="stHotCargo">Hotline hàng</label>
          <input id="stHotCargo" value={form.hotlineCargo} onChange={(e) => set('hotlineCargo', e.target.value)} placeholder="SĐT nhận gửi hàng" />
        </div>
        <div className={ak.fld}>
          <label htmlFor="stHotTicket">Hotline vé</label>
          <input id="stHotTicket" value={form.hotlineTicket} onChange={(e) => set('hotlineTicket', e.target.value)} placeholder="SĐT đặt vé" />
        </div>
      </div>
      <YesNoRadio name="stActive" label="Kích hoạt" value={form.active} onChange={(v) => set('active', v)} />
      {station?.updatedAt && (
        <div className={ak.fieldHint}>
          Tạo: {formatDateTime(station.createdAt)} · {station.createdByName || '—'} — Sửa gần nhất: {formatDateTime(station.updatedAt)} ·{' '}
          {[station.updatedByCode, station.updatedByName].filter(Boolean).join(' ') || '—'}
        </div>
      )}
    </AdminModal>
  );
}
