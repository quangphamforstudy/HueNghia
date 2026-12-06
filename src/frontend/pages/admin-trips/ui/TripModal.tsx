import { useState } from 'react';
import { canCancelTrip, canChangeCrew, canEditTrip, TRIP_DISPLAY_LABEL, tripApi, tripDisplayKey, tripHasTickets, validateTrip } from '@/entities/trip';
import type { Errors, Trip, TripField, TripInput, TripPlanInput } from '@/entities/trip';
import { useAction } from '@/shared/api';
import { formatDateTime, toLocalDateStr, useNow } from '@/shared/lib';
import { AdminModal, ak, cx, EDIT_ICON, FieldError, fieldA11y, focusFirstError, FormSection, SearchSelect, showToast, DateInput } from '@/shared/ui';
import { staffName } from './lookups';
import type { TripLookups } from './lookups';
import { PlanFields } from './PlanFields';
import tripStyles from './TripsPage.module.css';

const toInput = (t: Trip | null): TripInput =>
  t
    ? {
        directionId: t.directionId,
        routeId: t.routeId,
        fromStationId: t.fromStationId,
        toStationId: t.toStationId,
        departDate: t.departDate,
        departTime: t.departTime,
        vehicleTypeId: t.vehicleTypeId,
        name: t.name,
        note: t.note,
        durationMin: t.durationMin,
        pickupStationIds: [...t.pickupStationIds],
        vehicleId: t.vehicleId,
        driverId: t.driverId,
        helperId: t.helperId,
      }
    : {
        directionId: null,
        routeId: null,
        fromStationId: null,
        toStationId: null,
        departDate: toLocalDateStr(Date.now()),
        departTime: '',
        vehicleTypeId: null,
        name: '',
        note: '',
        durationMin: null,
        pickupStationIds: [],
        vehicleId: null,
        driverId: null,
        helperId: null,
      };

const ORDER: [TripField, string][] = [
  ['directionId', 'trDirectionId'],
  ['routeId', 'trRouteId'],
  ['fromStationId', 'trFromStationId'],
  ['toStationId', 'trToStationId'],
  ['departDate', 'trDepartDate'],
  ['departTime', 'trDepartTime'],
  ['vehicleTypeId', 'trVehicleTypeId'],
  ['durationMin', 'trDurationMin'],
  ['name', 'trName'],
];

/**
 * "Tạo phơi xe mới" / "Chỉnh sửa phơi xe" — như adminOpenTripModal() của source cũ, thêm Tài xế / Phụ xe theo ERD (trips.driver_id, helper_id).
 * - Chưa khởi hành (open): sửa đủ, đổi hướng được sang hướng chứa hướng cũ (SG-AG → BD-SG-AG). Đang Re-open: chỉ đổi xe / tài xế / phụ xe. Đã khởi hành / đã hủy: chỉ xem.
 * - Không có quyền sửa (edit_trip) thì mở ở chế độ xem. Giá vé chỉ hiển thị, luôn tra từ Quản lý giá (ERD không lưu giá trên phơi).
 */
export function TripModal({
  trip,
  lookups,
  canEdit,
  canCancel,
  onCancel,
  onClose,
  onSaved,
}: {
  trip: Trip | null;
  lookups: TripLookups;
  /** Có quyền tạo (phơi mới) / sửa (phơi cũ). */
  canEdit: boolean;
  /** Có quyền hủy phơi (delete_trip). */
  canCancel: boolean;
  onCancel: (t: Trip) => void;
  onClose: () => void;
  onSaved: () => void;
}) {
  const action = useAction();
  const [form, setForm] = useState<TripInput>(() => toInput(trip));
  const [errors, setErrors] = useState<Errors<TripField>>({});
  const patch = (p: Partial<TripInput>) => {
    setForm((f) => ({ ...f, ...p }));
    setErrors((e) => {
      const next = { ...e };
      (Object.keys(p) as TripField[]).forEach((k) => delete next[k]);
      return next;
    });
  };

  const fullEdit = canEdit && (!trip || canEditTrip(trip));
  const crewEdit = canEdit && (!trip || canChangeCrew(trip));
  const crewOnly = crewEdit && !fullEdit;

  // Xe tuyến cùng loại xe của phơi (biển số chọn từ danh sách, không gõ tay); xe đã gán mà nay tắt / khác loại vẫn hiện.
  const vehicles = lookups.vehicles.filter((v) => (v.isActive && v.vehicleTypeId === form.vehicleTypeId) || v.id === form.vehicleId);
  const people = (kind: 'driver' | 'helper', keep: number | null) =>
    lookups.staff.filter((s) => s.kind === kind && (s.isActive || s.id === keep)).map((s) => ({ value: String(s.id), label: staffName(lookups, s.id) }));
  // Chọn xe → điền tài xế / phụ xe mặc định của xe nếu ô đang trống.
  const pickVehicle = (v: string) => {
    const veh = lookups.vehicles.find((x) => x.id === Number(v));
    patch({ vehicleId: veh?.id ?? null, driverId: form.driverId ?? veh?.defaultDriverId ?? null, helperId: form.helperId ?? veh?.defaultHelperId ?? null });
  };
  // Đổi loại xe → xe đã chọn không còn đúng loại thì bỏ.
  const onPlan = (p: Partial<TripPlanInput>) => {
    const next = { ...form, ...p };
    const veh = lookups.vehicles.find((x) => x.id === next.vehicleId);
    patch(veh && veh.vehicleTypeId !== next.vehicleTypeId ? { ...p, vehicleId: null } : p);
  };

  const submit = async () => {
    if (crewOnly && trip) {
      if (await action.run(() => tripApi.changeCrew(trip.id, form))) {
        showToast('Đã đổi xe / tài xế.');
        onSaved();
      }
      return;
    }
    const found = validateTrip(form);
    setErrors(found);
    if (Object.keys(found).length) return focusFirstError(found, ORDER);
    if (await action.run(() => (trip ? tripApi.updateTrip(trip.id, form) : tripApi.createTrip(form)))) {
      showToast(trip ? 'Đã lưu phơi xe.' : 'Đã tạo phơi xe.');
      onSaved();
    }
  };

  const now = useNow();
  const status = trip ? TRIP_DISPLAY_LABEL[tripDisplayKey(trip, now)] : '';
  const title = !trip ? 'Tạo phơi xe mới' : fullEdit || crewOnly ? 'Chỉnh sửa phơi xe' : 'Xem phơi xe';
  const hint = !trip
    ? null
    : crewOnly
      ? 'Phơi đang Re-open: chỉ đổi được xe, tài xế, phụ xe.'
      : !canEditTrip(trip)
        ? `Phơi ${status.toLowerCase()} — chỉ xem.`
        : !canEdit
          ? 'Bạn không có quyền sửa phơi — chỉ xem.'
          : null;

  return (
    <AdminModal
      title={title}
      icon={EDIT_ICON}
      wide
      onClose={onClose}
      onSubmit={fullEdit || crewEdit ? submit : undefined}
      submitLabel="Lưu"
      pending={action.pending}
      error={action.error}
      leftActions={
        trip && canCancel && canCancelTrip(trip) ? (
          <button type="button" className={cx(ak.btn, ak.btnDanger)} disabled={action.pending} onClick={() => onCancel(trip)}>
            Hủy phơi xe
          </button>
        ) : undefined
      }
    >
      {trip && (
        <div className={tripStyles.modalStatus}>
          <span className={tripStyles.status} data-status={tripDisplayKey(trip, now)}>
            {status}
          </span>
          <span className={ak.mono}>{trip.code}</span>
          {hint && <span className={ak.fieldHint}>{hint}</span>}
        </div>
      )}
      <PlanFields
        idPrefix="tr"
        form={form}
        onChange={onPlan}
        errors={errors}
        lookups={lookups}
        origin={trip ? { directionId: trip.directionId, fromStationId: trip.fromStationId, hasTickets: tripHasTickets(trip) } : undefined}
        readOnly={!fullEdit}
        dateField={
          <div className={ak.fld}>
            <label htmlFor="trDepartDate">
              Ngày khởi hành <span className={ak.req}>*</span>
            </label>
            <DateInput
              {...fieldA11y('trDepartDate', errors.departDate)}
              value={form.departDate}
              disabled={!fullEdit}
              onChange={(e) => patch({ departDate: e.target.value })}
            />
            <FieldError id="trDepartDate" error={errors.departDate} />
          </div>
        }
        middle={
          <>
            <FormSection spaced>Xe & nhân sự</FormSection>
            <div className={ak.fldRow}>
              <div className={ak.fld}>
                <label htmlFor="trVehicle">Biển số xe chỉ định</label>
                <SearchSelect
                  id="trVehicle"
                  value={form.vehicleId == null ? '' : String(form.vehicleId)}
                  onChange={pickVehicle}
                  options={[
                    { value: '', label: '— Chưa chỉ định —' },
                    ...vehicles.map((v) => ({ value: String(v.id), label: v.isActive ? v.plate : `${v.plate} · đã tắt` })),
                  ]}
                  disabled={!crewEdit || form.vehicleTypeId == null}
                />
              </div>
              <div className={ak.fld}>
                <label htmlFor="trDriver">Tài xế</label>
                <SearchSelect
                  id="trDriver"
                  value={form.driverId == null ? '' : String(form.driverId)}
                  onChange={(v) => patch({ driverId: v ? Number(v) : null })}
                  options={[{ value: '', label: '— Chưa gán —' }, ...people('driver', form.driverId)]}
                  disabled={!crewEdit}
                />
              </div>
              <div className={ak.fld}>
                <label htmlFor="trHelper">Phụ xe</label>
                <SearchSelect
                  id="trHelper"
                  value={form.helperId == null ? '' : String(form.helperId)}
                  onChange={(v) => patch({ helperId: v ? Number(v) : null })}
                  options={[{ value: '', label: '— Chưa gán —' }, ...people('helper', form.helperId)]}
                  disabled={!crewEdit}
                />
              </div>
            </div>
            {crewEdit && form.vehicleTypeId == null && <div className={ak.fieldHint}>Chọn loại xe trước để chọn biển số.</div>}
          </>
        }
      />
      {trip?.createdAt && (
        <div className={ak.fieldHint}>
          Tạo: {formatDateTime(trip.createdAt)} · {trip.createdByName || '—'}
          {trip.updatedAt && ` — Sửa gần nhất: ${formatDateTime(trip.updatedAt)} · ${trip.updatedByName || '—'}`}
        </div>
      )}
    </AdminModal>
  );
}
