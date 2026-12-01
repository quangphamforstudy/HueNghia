import { useState } from 'react';
import { byOrder, networkApi, validateStopStation } from '@/entities/network';
import type { Errors, Region, Station, StopStation, StopStationField, StopStationInput } from '@/entities/network';
import { useAction, useStaleGuard } from '@/shared/api';
import { formatDateTime } from '@/shared/lib';
import { AdminModal, ak, EDIT_ICON, FieldError, fieldA11y, focusFirstError, SearchSelect, showToast, YesNoRadio } from '@/shared/ui';

/** Thêm / sửa điểm dừng (stop_station) của một trạm. Mã điểm dừng (D001...) backend tự sinh. */
export function StopStationModal({
  stop,
  stations,
  regions,
  onClose,
  onSaved,
}: {
  stop: StopStation | null;
  stations: Station[];
  regions: Region[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const action = useAction();
  // C1: chống ghi đè khi hai người cùng sửa điểm dừng (409 STALE).
  const saveGuarded = useStaleGuard(stop?.updatedAt, () => networkApi.getStopStation(stop?.id ?? 0), 'Điểm dừng');
  const [form, setForm] = useState<StopStationInput>(
    stop
      ? { stationId: stop.stationId, name: stop.name, address: stop.address, hotline: stop.hotline, active: stop.active }
      : { stationId: null, name: '', address: '', hotline: '', active: true },
  );
  const [errors, setErrors] = useState<Errors<StopStationField>>({});
  const set = <K extends keyof StopStationInput>(key: K, value: StopStationInput[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  // Chỉ trạm đang bật; trạm hiện tại của điểm dừng (nếu đã tắt) vẫn giữ. Nhãn kèm tên tỉnh để phân biệt trạm trùng tên.
  const regionName = (id: number) => regions.find((r) => r.id === id)?.name ?? '';
  const stationOptions = [
    { value: '', label: '— Chọn trạm xe —' },
    ...stations
      .filter((s) => s.active || s.id === form.stationId)
      .sort(byOrder)
      .map((s) => ({ value: String(s.id), label: `${s.name} · ${regionName(s.regionId)}` })),
  ];

  const submit = async () => {
    const found = validateStopStation(form);
    setErrors(found);
    if (Object.keys(found).length)
      return focusFirstError(found, [
        ['stationId', 'spStation'],
        ['name', 'spName'],
      ]);
    if (await action.run(() => (stop ? saveGuarded((exp) => networkApi.updateStopStation(stop.id, form, exp)) : networkApi.createStopStation(form)))) {
      showToast(stop ? 'Đã lưu điểm dừng.' : 'Đã thêm điểm dừng.');
      onSaved();
    }
  };

  return (
    <AdminModal
      title={stop ? 'Sửa điểm dừng' : 'Thêm điểm dừng'}
      icon={EDIT_ICON}
      onClose={onClose}
      onSubmit={submit}
      submitLabel="Lưu"
      pending={action.pending}
      error={action.error}
    >
      <div className={ak.fldRow}>
        <div className={ak.fld}>
          <label htmlFor="spStation">
            Trạm xe <span className={ak.req}>*</span>
          </label>
          <SearchSelect
            id="spStation"
            value={form.stationId == null ? '' : String(form.stationId)}
            onChange={(v) => set('stationId', v ? Number(v) : null)}
            options={stationOptions}
            invalid={!!errors.stationId}
            describedBy={errors.stationId ? 'spStation-err' : undefined}
          />
          <FieldError id="spStation" error={errors.stationId} />
        </div>
        <div className={ak.fld}>
          <label htmlFor="spName">
            Tên điểm dừng <span className={ak.req}>*</span>
          </label>
          <input
            {...fieldA11y('spName', errors.name)}
            value={form.name}
            onChange={(e) => set('name', e.target.value)}
            placeholder="Nhập tên điểm dừng"
            autoFocus
          />
          <FieldError id="spName" error={errors.name} />
        </div>
      </div>
      {stop && (
        <div className={ak.fld}>
          <label htmlFor="spCode">Mã điểm dừng (tự sinh)</label>
          <input id="spCode" value={stop.code} disabled />
        </div>
      )}
      <div className={ak.fld}>
        <label htmlFor="spAddress">Địa chỉ</label>
        <input id="spAddress" value={form.address} onChange={(e) => set('address', e.target.value)} placeholder="Số nhà, đường, xã/phường..." />
      </div>
      <div className={ak.fld}>
        <label htmlFor="spHotline">Hotline</label>
        <input id="spHotline" value={form.hotline} onChange={(e) => set('hotline', e.target.value)} placeholder="SĐT liên hệ" />
      </div>
      <YesNoRadio name="spActive" label="Kích hoạt" value={form.active} onChange={(v) => set('active', v)} />
      {stop?.updatedAt && (
        <div className={ak.fieldHint}>
          Tạo: {formatDateTime(stop.createdAt)} · {stop.createdByName || '—'} — Sửa gần nhất: {formatDateTime(stop.updatedAt)} ·{' '}
          {[stop.updatedByCode, stop.updatedByName].filter(Boolean).join(' ') || '—'}
        </div>
      )}
    </AdminModal>
  );
}
