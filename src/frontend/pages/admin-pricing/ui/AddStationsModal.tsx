import { useState } from 'react';
import { networkApi } from '@/entities/network';
import type { Route, Station } from '@/entities/network';
import { pairClash, pricingApi } from '@/entities/pricing';
import type { PriceFrame } from '@/entities/pricing';
import { useAction, UserFacingError } from '@/shared/api';
import { AdminModal, showToast } from '@/shared/ui';
import { clashMessage, overlapMessage, StationGrid } from './StationGrid';
import { priceStations } from './lib';
import type { StationKind } from './lib';

/**
 * Nút "+" trong ô Điểm đi / Điểm đến — như adminPriceAddStationMenu() của source cũ: liệt kê trạm của tuyến chưa có trong khung để tick
 * nhiều trạm 1 lần. Cặp mới lấy đúng giá của từng loại xe trong khung (giá chờ thì áp cho mọi cặp khung vừa có).
 */
export function AddStationsModal({
  frame,
  route,
  kind,
  stations,
  onClose,
  onSaved,
}: {
  frame: PriceFrame;
  route: Route;
  kind: StationKind;
  stations: Station[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const action = useAction();
  const [value, setValue] = useState<number[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const existing = kind === 'from' ? frame.fromStationIds : frame.toStationIds;
  const other = kind === 'from' ? frame.toStationIds : frame.fromStationIds;
  const left = priceStations(route, kind).filter((s) => !existing.includes(s));
  const word = kind === 'from' ? 'đi' : 'đến';

  const submit = async () => {
    if (!value.length) return setFormError('Chọn ít nhất 1 trạm.');
    setFormError(null);
    const ok = await action.run(async () => {
      // API ghi cả khung → R2: đọc lại khung + mọi khung mới nhất, chỉ thêm các trạm vừa chọn.
      const [all, routes] = await Promise.all([pricingApi.listPriceFrames(), networkApi.listRoutes()]);
      const fresh = all.find((f) => f.routeId === frame.routeId && f.frameId === frame.frameId);
      if (!fresh) throw new UserFacingError('Khung giá không còn tồn tại — hãy tải lại danh sách.');
      const fromIds = kind === 'from' ? [...new Set([...fresh.fromStationIds, ...value])] : fresh.fromStationIds;
      const toIds = kind === 'to' ? [...new Set([...fresh.toStationIds, ...value])] : fresh.toStationIds;
      const overlap = overlapMessage(fromIds, toIds, stations);
      if (overlap) throw new UserFacingError(overlap);
      const hit = pairClash(
        all,
        fromIds,
        toIds,
        fresh.vehicles.map((v) => v.vehicleType),
        fresh,
      );
      if (hit) throw new UserFacingError(clashMessage(hit, routes, stations));
      await pricingApi.updatePriceFrame(
        fresh.routeId,
        fresh.frameId,
        {
          fromStationIds: fromIds,
          toStationIds: toIds,
          // Loại xe chưa có giá (null): chỉ thêm trạm, giá nhập sau bằng "Sửa".
          vehicles: fresh.vehicles.map((v) => ({ vehicleType: v.vehicleType, price: v.price, doubleSeatPrice: v.doubleSeatPrice })),
        },
        fresh.updatedAt,
      ); // C1: mốc của bản vừa đọc — không đè thay đổi lọt giữa lúc đọc và lúc ghi
    });
    if (ok) {
      showToast(`Đã thêm ${value.length} trạm ${word}.`);
      onSaved();
    }
  };

  return (
    <AdminModal
      title={`Thêm điểm ${word} — ${route.label}`}
      wide
      onClose={onClose}
      onSubmit={left.length ? submit : undefined}
      submitLabel="Thêm"
      cancelLabel={left.length ? 'Huỷ' : 'Đóng'}
      pending={action.pending}
      error={formError ?? action.error}
    >
      <StationGrid
        id="pasPick"
        label={`Trạm ${word} của tuyến`}
        ids={left}
        value={value}
        stations={stations}
        onChange={(v) => {
          setValue(v);
          setFormError(null);
        }}
        empty='Đã thêm hết trạm của tuyến. Thêm trạm mới ở màn "Tuyến xe".'
        blocked={other}
        blockedLabel={kind === 'from' ? 'đã là điểm đến' : 'đã là điểm đi'}
      />
    </AdminModal>
  );
}
