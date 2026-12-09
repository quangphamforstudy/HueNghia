import { useState } from 'react';
import { byOrder, directionPath, groupByRegion, networkApi } from '@/entities/network';
import type { Direction, Region, Route, Station } from '@/entities/network';
import { useAction, useStaleGuard } from '@/shared/api';
import { AdminModal, ak, cx, OrderBadge, PickOrderList, showToast } from '@/shared/ui';
import styles from './RoutesPage.module.css';

/**
 * "Chọn trạm — Trạm có thể nhận thêm khách" (route_pickup_station) — y như adminOpenStationPicker() của source cũ (HueNghiaMain):
 * modal cao gần kín màn hình; dòng "Tuyến: …"; khung xám cuộn được, mỗi tỉnh một nhóm (nhãn + số trạm), trạm xếp lưới 2 cột,
 * mỗi trạm là một thẻ có ô tick. Trạm nằm dọc đường nên cho chọn từ tỉnh đi, các tỉnh giữa và tỉnh đến của hướng.
 * Thứ tự tick = thứ tự xe đi qua (route_pickup_station.seq, BACKEND_TODO C37); phơi / phơi mẫu chọn tuyến sẽ được điền sẵn theo thứ tự này và vẫn sửa được.
 */
export function PickupStationsModal({
  route,
  direction,
  regions,
  stations,
  onClose,
  onSaved,
}: {
  route: Route;
  direction: Direction | undefined;
  regions: Region[];
  stations: Station[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const action = useAction();
  // Form gửi lại cả tuyến lấy từ danh sách → C1: kèm updated_at để không đè thay đổi người khác vừa lưu (tên, trạm đi / đến…).
  const saveGuarded = useStaleGuard(route.updatedAt, () => networkApi.getRoute(route.id), 'Tuyến');
  const [value, setValue] = useState<number[]>(route.pickupStationIds);
  // Chỉ trạm đang bật; trạm đã chọn từ trước mà nay tắt vẫn hiện (đã tick) để không mất khi lưu.
  const path = direction ? directionPath(direction) : [];
  const candidates = stations.filter((s) => path.includes(s.regionId) && (s.active || value.includes(s.id))).sort(byOrder);
  const groups = groupByRegion(candidates, regions, (s) => s.regionId);
  const toggle = (id: number) => setValue((v) => (v.includes(id) ? v.filter((x) => x !== id) : [...v, id]));

  const submit = async () => {
    const body = {
      directionId: route.directionId,
      label: route.label,
      abbr: route.abbr,
      vehicleType: route.vehicleType,
      fromStationIds: route.fromStationIds,
      toStationIds: route.toStationIds,
      pickupStationIds: value,
      active: route.active,
    };
    if (await action.run(() => saveGuarded((exp) => networkApi.updateRoute(route.id, body, exp)))) {
      showToast('Đã lưu trạm.');
      onSaved();
    }
  };

  return (
    <AdminModal
      title="Chọn trạm — Trạm có thể nhận thêm khách"
      fill
      onClose={onClose}
      onSubmit={submit}
      submitLabel="Lưu"
      pending={action.pending}
      error={action.error}
    >
      <p className={styles.spHint}>
        Tuyến: <b>{route.label}</b>
      </p>
      <p className={ak.fieldHint}>Chọn trạm được phép nhận khách. Thứ tự tick = thứ tự xe đi qua (sửa bằng ▲▼); khi tạo phơi chọn tuyến này sẽ hiện sẵn lộ trình theo thứ tự đó.</p>
      <div className={styles.spList}>
        {groups.length ? (
          groups.map((g) => (
            <div key={g.region?.id ?? 'x'} className={styles.spRegion}>
              <div className={styles.spLabel}>
                {g.region?.name ?? 'Chưa gán tỉnh'} <span className={styles.spCount}>{g.items.length}</span>
              </div>
              <div className={styles.spGrid}>
                {g.items.map((s) => {
                  const on = value.includes(s.id);
                  return (
                    <label key={s.id} className={cx(styles.spOpt, on && styles.spOptOn)} title={s.name}>
                      <input type="checkbox" checked={on} onChange={() => toggle(s.id)} />
                      <span>{s.name}</span>
                      {on && <OrderBadge n={value.indexOf(s.id) + 1} />}
                    </label>
                  );
                })}
              </div>
            </div>
          ))
        ) : (
          <span className={ak.hintInline}>Danh mục trạm trống.</span>
        )}
      </div>
      <PickOrderList ids={value} nameOf={(id) => stations.find((x) => x.id === id)?.name ?? `#${id}`} onChange={setValue} />
    </AdminModal>
  );
}
