import { useState } from 'react';
import { tripApi, validateTemplate } from '@/entities/trip';
import type { Errors, TemplateInput, TripPlanField, TripPlanInput, TripTemplate } from '@/entities/trip';
import { useAction } from '@/shared/api';
import { formatDateTime } from '@/shared/lib';
import { AdminModal, ak, cx, EDIT_ICON, focusFirstError, showToast } from '@/shared/ui';
import type { TripLookups } from './lookups';
import { PlanFields } from './PlanFields';

const toInput = (t: TripTemplate | null): TemplateInput =>
  t
    ? {
        directionId: t.directionId,
        routeId: t.routeId,
        fromStationId: t.fromStationId,
        toStationId: t.toStationId,
        departTime: t.departTime,
        vehicleTypeId: t.vehicleTypeId,
        name: t.name,
        note: t.note,
        durationMin: t.durationMin,
        pickupStationIds: [...t.pickupStationIds],
        isActive: t.isActive,
      }
    : {
        directionId: null,
        routeId: null,
        fromStationId: null,
        toStationId: null,
        departTime: '',
        vehicleTypeId: null,
        name: '',
        note: '',
        durationMin: null,
        pickupStationIds: [],
        isActive: true,
      };

const ORDER: [TripPlanField, string][] = [
  ['directionId', 'tpDirectionId'],
  ['routeId', 'tpRouteId'],
  ['fromStationId', 'tpFromStationId'],
  ['toStationId', 'tpToStationId'],
  ['departTime', 'tpDepartTime'],
  ['vehicleTypeId', 'tpVehicleTypeId'],
  ['durationMin', 'tpDurationMin'],
  ['name', 'tpName'],
];

/**
 * "Tạo phơi mẫu" / "Sửa phơi mẫu" (trip_templates) — cùng các trường lịch chạy với phơi xe, KHÔNG có ngày và xe / tài xế
 * (phơi sinh ra từ mẫu để trống, chỉ định sau). Xoá mẫu đã sinh phơi bị backend chặn (409) → tắt thay vì xoá.
 */
export function TemplateModal({
  template,
  lookups,
  canDelete,
  onDelete,
  onClose,
  onSaved,
}: {
  template: TripTemplate | null;
  lookups: TripLookups;
  canDelete: boolean;
  onDelete: (t: TripTemplate) => void;
  onClose: () => void;
  onSaved: () => void;
}) {
  const action = useAction();
  const [form, setForm] = useState<TemplateInput>(() => toInput(template));
  const [errors, setErrors] = useState<Errors<TripPlanField>>({});
  const patch = (p: Partial<TemplateInput>) => {
    setForm((f) => ({ ...f, ...p }));
    setErrors((e) => {
      const next = { ...e };
      (Object.keys(p) as TripPlanField[]).forEach((k) => delete next[k]);
      return next;
    });
  };

  const submit = async () => {
    const found = validateTemplate(form);
    setErrors(found);
    if (Object.keys(found).length) return focusFirstError(found, ORDER);
    if (await action.run(() => (template ? tripApi.updateTemplate(template.id, form) : tripApi.createTemplate(form)))) {
      showToast(template ? 'Đã lưu phơi mẫu.' : 'Đã thêm phơi mẫu.');
      onSaved();
    }
  };

  return (
    <AdminModal
      title={template ? 'Sửa phơi mẫu' : 'Tạo phơi mẫu'}
      icon={EDIT_ICON}
      wide
      onClose={onClose}
      onSubmit={submit}
      pending={action.pending}
      error={action.error}
      leftActions={
        template && canDelete ? (
          <button type="button" className={cx(ak.btn, ak.btnDanger)} disabled={action.pending} onClick={() => onDelete(template)}>
            Xoá phơi mẫu
          </button>
        ) : undefined
      }
    >
      <PlanFields
        idPrefix="tp"
        form={form}
        onChange={(p: Partial<TripPlanInput>) => patch(p)}
        errors={errors}
        lookups={lookups}
        // Sửa mẫu có sẵn: hướng mới phải chứa hướng cũ (như phơi xe, mẫu không có vé). Tạo mới: chọn hướng nào cũng được.
        origin={template ? { directionId: template.directionId, fromStationId: template.fromStationId, hasTickets: false } : undefined}
        readOnly={false}
      />
      <div className={ak.fld}>
        <label className={ak.checkLabel} htmlFor="tpActive">
          <input id="tpActive" type="checkbox" checked={form.isActive} onChange={(e) => patch({ isActive: e.target.checked })} /> Đang dùng (chọn được khi tạo
          phơi hàng loạt)
        </label>
      </div>
      {template?.createdAt && (
        <div className={ak.fieldHint}>
          {template.code} — Tạo: {formatDateTime(template.createdAt)} · {template.createdByName || '—'}
          {template.updatedAt && ` — Sửa gần nhất: ${formatDateTime(template.updatedAt)} · ${template.updatedByName || '—'}`}
        </div>
      )}
    </AdminModal>
  );
}
