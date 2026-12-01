import { useState } from 'react';
import type { BookingTrip } from '@/entities/ticket';
import { transportQueries } from '@/entities/transport';
import { tripApi } from '@/entities/trip';
import { describeError, useQuery } from '@/shared/api';
import { ak, AdminModal, SearchSelect } from '@/shared/ui';
import s from './Lifecycle.module.css';

/**
 * Chỉ định xe (nút "Chỉ định xe" của bản cũ): chọn biển số xe + tài xế + phụ xe; chưa khởi hành thì chọn được cả xe KHÁC loại (vd giường 34 → phòng 24: phơi đổi loại xe, sơ đồ ghế dựng lại, vé nằm ở ghế không còn thì chuyển ghế sau), dùng chung API đổi xe / tài xế của trang
 * Phơi xe (PATCH /admin/trips/:id/crew, trip.change_crew) — làm được khi phơi chưa khởi hành hoặc đang Re-open. Chọn xe thì điền sẵn tài xế /
 * phụ xe mặc định của xe nếu ô đang trống. Khởi hành xe đòi phải có xe và tài xế, nên đây là bước trước đó.
 * Danh sách loại xe CHỈ để mở thêm xe khác loại: tải lỗi (vd thiếu quyền) thì modal vẫn dùng được với xe cùng loại và ghi chú lý do —
 * không treo ở "Đang tải"; xe / nhân sự lỗi thì báo lỗi.
 */
export function AssignCrewModal({ trip, onClose, onDone }: { trip: BookingTrip; onClose: () => void; onDone: () => void }) {
  const vehiclesQ = useQuery(transportQueries.vehicles());
  const staffQ = useQuery(transportQueries.vehicleStaff());
  const typesQ = useQuery(transportQueries.vehicleTypes());
  const [vehicleId, setVehicleId] = useState<number | null>(trip.vehicleId);
  const [driverId, setDriverId] = useState<number | null>(trip.driverId);
  const [helperId, setHelperId] = useState<number | null>(trip.helperId);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const vehicles = vehiclesQ.status === 'success' ? vehiclesQ.data : [];
  const staff = staffQ.status === 'success' ? staffQ.data : [];
  const loadError = vehiclesQ.status === 'error' ? vehiclesQ.message : staffQ.status === 'error' ? staffQ.message : null;
  // Loại xe chỉ cần xong (thành công HOẶC lỗi) — lỗi thì chỉ chọn xe cùng loại (typesFailed), không chặn cả modal.
  const typesFailed = typesQ.status === 'error';
  const ready = vehiclesQ.status === 'success' && staffQ.status === 'success' && typesQ.status !== 'loading';

  // Phơi chưa khởi hành: chọn mọi xe tuyến chở khách đang dùng (khác loại thì phơi đổi loại xe); đã khởi hành (Re-open): chỉ xe cùng loại. Xe đã gán mà nay tắt vẫn hiện.
  const types = typesQ.status === 'success' ? typesQ.data : [];
  const typeOf = (id: number) => types.find((t) => t.id === id);
  const sameTypeOnly = trip.status !== 'open';
  const vehicleOptions = vehicles
    .filter((v) => {
      if (v.id === vehicleId) return true;
      if (!v.isActive) return false;
      if (v.vehicleTypeId === trip.vehicleTypeId) return true;
      if (sameTypeOnly) return false;
      const t = typeOf(v.vehicleTypeId);
      return !!t && t.scope === 'line' && t.isPassenger && t.isActive && t.deletedAt === null && t.defaultLayoutId != null;
    })
    .map((v) => ({
      value: String(v.id),
      label: `${v.isActive ? v.plate : `${v.plate} · đã tắt`}${typeOf(v.vehicleTypeId) ? ` — ${typeOf(v.vehicleTypeId)!.name}` : ''}`,
    }));
  const chosen = vehicles.find((v) => v.id === vehicleId);
  const retype = !!chosen && chosen.vehicleTypeId !== trip.vehicleTypeId;
  const people = (kind: 'driver' | 'helper', keep: number | null) =>
    staff.filter((x) => x.kind === kind && (x.isActive || x.id === keep)).map((x) => ({ value: String(x.id), label: `${x.fullName} (${x.employeeCode})` }));

  const pickVehicle = (v: string) => {
    const veh = vehicles.find((x) => x.id === Number(v));
    setVehicleId(veh?.id ?? null);
    setDriverId((d) => d ?? veh?.defaultDriverId ?? null);
    setHelperId((h) => h ?? veh?.defaultHelperId ?? null);
  };

  const submit = async () => {
    if (vehicleId == null) return setError('Chọn biển số xe.');
    if (driverId == null) return setError('Chọn tài xế — phơi cần có xe và tài xế mới khởi hành được.');
    setPending(true);
    setError(null);
    try {
      await tripApi.changeCrew(trip.id, { vehicleId, driverId, helperId });
      onDone();
    } catch (e) {
      setError(describeError(e));
      setPending(false);
    }
  };

  return (
    <AdminModal
      title="Chỉ định xe"
      onClose={onClose}
      onSubmit={ready ? () => void submit() : undefined}
      submitLabel="Lưu"
      pending={pending}
      error={error ?? loadError}
    >
      <div className={s.hint} style={{ marginBottom: 12 }}>
        {trip.departTime} - {trip.routeLabel || trip.name}
        {trip.vehicleTypeName ? ` • ${trip.vehicleTypeName}` : ''}
      </div>
      {!ready && !loadError && <p className={s.empty}>Đang tải danh sách xe và nhân sự…</p>}
      {ready && (
        <>
          <div className={ak.fld}>
            <label htmlFor="crVehicle">
              Biển số xe <span style={{ color: 'var(--red)' }}>*</span>
            </label>
            <SearchSelect
              id="crVehicle"
              value={vehicleId == null ? '' : String(vehicleId)}
              onChange={pickVehicle}
              options={[{ value: '', label: '— Chưa chỉ định —' }, ...vehicleOptions]}
            />
            {typesFailed && !sameTypeOnly && <div className={s.hint}>Không tải được danh sách loại xe — tạm chỉ chọn được xe cùng loại với phơi.</div>}
            {retype && (
              <div className={s.hint}>
                Xe khác loại với phơi: phơi sẽ đổi sang {typeOf(chosen!.vehicleTypeId)?.name ?? 'loại xe mới'} và dựng lại sơ đồ ghế. Vé ở ghế không còn trong
                sơ đồ mới được giữ lại — hãy chuyển sang ghế khác.
              </div>
            )}
          </div>
          <div className={ak.fld}>
            <label htmlFor="crDriver">
              Tài xế <span style={{ color: 'var(--red)' }}>*</span>
            </label>
            <SearchSelect
              id="crDriver"
              value={driverId == null ? '' : String(driverId)}
              onChange={(v) => setDriverId(v ? Number(v) : null)}
              options={[{ value: '', label: '— Chưa gán —' }, ...people('driver', driverId)]}
            />
          </div>
          <div className={ak.fld}>
            <label htmlFor="crHelper">Phụ xe</label>
            <SearchSelect
              id="crHelper"
              value={helperId == null ? '' : String(helperId)}
              onChange={(v) => setHelperId(v ? Number(v) : null)}
              options={[{ value: '', label: '— Chưa gán —' }, ...people('helper', helperId)]}
            />
          </div>
        </>
      )}
    </AdminModal>
  );
}
