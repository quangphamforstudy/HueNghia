import { useMemo, useState } from 'react';
import { isRootAdmin, useSession } from '@/entities/session';
import { staffQueries } from '@/entities/staff';
import { pricingQueries } from '@/entities/pricing';
import { NO_ADV_FILTER } from '@/entities/ticket';
import type { StopOption, TripAdvFilter } from '@/entities/ticket';
import { useQuery } from '@/shared/api';
import { formatMoney, isSameStation } from '@/shared/lib';
import { AdminModal, ak, SearchSelect } from '@/shared/ui';
import type { SelectOption } from '@/shared/ui';
import { stationScope } from '@/features/hr-delegation';
import s from './BookingPage.module.css';

const NONE = '';
const toId = (v: string) => (v === NONE ? null : Number(v));
const toVal = (id: number | null) => (id == null ? NONE : String(id));

/**
 * Bộ lọc nâng cao của Zone 1 (zone1AdvFilterModal của bản cũ): Trạm đi / Trạm đến / Trung chuyển đi / Trung chuyển đến.
 *  - Trạm đi / đến: liệt kê MỌI trạm trong hệ thống, không phụ thuộc hướng / tuyến đang chọn ở Zone 1; chỉ loại trạm đã chọn ở ô đối diện (đi ≠ đến).
 *    Cả hai ô còn phải nằm trong trạm làm việc của nhân viên (trạm gán lẻ HỢP trạm của khu vực được gán — stationScope); admin gốc không giới hạn.
 *    Không tra được trạm của nhân viên (vd. không đọc được danh sách nhân viên) thì không giới hạn thêm; backend vẫn phải lọc theo phạm vi trạm.
 *  - Trung chuyển đi / đến: điểm dừng (Admin > Trạm xe) của Trạm đi / Trạm đến đang chọn ở trên; chưa chọn trạm thì gợi ý tất cả.
 *    Chọn một điểm dừng thì tự điền luôn trạm của nó (autoFillStationFromTransship của bản cũ).
 *  - Đủ Trạm đi + Trạm đến: hiện giá vé từng loại xe của cặp trạm (Admin > Quản lý giá); không đọc được giá thì ẩn khối này.
 */
export function AdvFilterModal({
  value,
  stops,
  onApply,
  onClose,
}: {
  value: TripAdvFilter;
  stops: readonly StopOption[];
  onApply: (f: TripAdvFilter) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(value);
  const session = useSession();
  // Phạm vi trạm chỉ cần hồ sơ của chính người đăng nhập — tra riêng, không tải cả danh sách nhân viên (admin gốc không cần tra).
  const employeesQ = useQuery(staffQueries.myEmployee(!!session && !isRootAdmin(session), session?.user.id ?? '', session?.user.username ?? ''));
  const stationsQ = useQuery(staffQueries.stations());
  const framesQ = useQuery(pricingQueries.priceFrames());

  const stations = useMemo(() => (stationsQ.status === 'success' ? stationsQ.data : []), [stationsQ]);
  const scope = stationScope(session, employeesQ, stationsQ);
  // Trạm đi / Trạm đến đều liệt kê MỌI trạm (trong phạm vi của nhân viên); `otherId` = trạm ở ô đối diện: không cho chọn trùng.
  const optionsOf = (otherId: number | null): SelectOption[] => [
    { value: NONE, label: 'Tất cả trạm' },
    ...stations
      .filter((x) => (scope.kind !== 'limited' || scope.ids.has(x.id)) && !isSameStation(x, { id: otherId }))
      .map((x) => ({ value: String(x.id), label: x.name })),
  ];
  const fromOptions = useMemo(() => optionsOf(draft.toStationId), [stations, scope, draft.toStationId]); // eslint-disable-line react-hooks/exhaustive-deps
  const toOptions = useMemo(() => optionsOf(draft.fromStationId), [stations, scope, draft.fromStationId]); // eslint-disable-line react-hooks/exhaustive-deps
  const nameOf = (id: number) => stations.find((x) => x.id === id)?.name ?? `Trạm #${id}`;
  // Chọn điểm dừng sẽ tự điền trạm của nó: chưa chọn trạm của ô này thì bỏ các điểm dừng thuộc trạm ô đối diện (tránh trùng Trạm đi / Trạm đến).
  const stopOptions = (stationId: number | null, otherStationId: number | null): SelectOption[] => [
    { value: NONE, label: 'Tất cả điểm dừng' },
    ...stops
      .filter((x) => (stationId == null ? !isSameStation({ id: x.stationId }, { id: otherStationId }) : x.stationId === stationId))
      .map((x) => ({ value: String(x.id), label: stationId == null ? `${x.name} — ${nameOf(x.stationId)}` : x.name })),
  ];

  const setStation = (key: 'fromStationId' | 'toStationId', stopKey: 'pickupStopId' | 'dropoffStopId', id: number | null) =>
    setDraft((d) => {
      const stop = stops.find((x) => x.id === d[stopKey]);
      return { ...d, [key]: id, [stopKey]: stop && id != null && stop.stationId !== id ? null : d[stopKey] };
    });
  const setStop = (key: 'pickupStopId' | 'dropoffStopId', stationKey: 'fromStationId' | 'toStationId', id: number | null) =>
    setDraft((d) => ({ ...d, [key]: id, [stationKey]: stops.find((x) => x.id === id)?.stationId ?? d[stationKey] }));

  const fares = useMemo(() => {
    const { fromStationId: from, toStationId: to } = draft;
    if (from == null || to == null || framesQ.status !== 'success') return [];
    const byType = new Map<string, { vehicleType: string; price: number; doubleSeatPrice: number }>();
    for (const f of framesQ.data) {
      if (!f.fromStationIds.includes(from) || !f.toStationIds.includes(to)) continue;
      for (const v of f.vehicles)
        if (v.price && !byType.has(v.vehicleType))
          byType.set(v.vehicleType, { vehicleType: v.vehicleType, price: v.price, doubleSeatPrice: v.doubleSeatPrice });
    }
    return [...byType.values()];
  }, [draft, framesQ]);
  const pairChosen = draft.fromStationId != null && draft.toStationId != null;

  return (
    <AdminModal
      title="Bộ lọc nâng cao"
      onClose={onClose}
      onSubmit={() => onApply(draft)}
      submitLabel="Áp dụng"
      leftActions={
        <button type="button" className={ak.btn} onClick={() => setDraft(NO_ADV_FILTER)}>
          Xóa bộ lọc
        </button>
      }
    >
      <div className={ak.fldRow}>
        <div className={ak.fld}>
          <label htmlFor="afFrom">Trạm đi</label>
          <SearchSelect
            id="afFrom"
            value={toVal(draft.fromStationId)}
            options={fromOptions}
            onChange={(v) => setStation('fromStationId', 'pickupStopId', toId(v))}
          />
        </div>
        <div className={ak.fld}>
          <label htmlFor="afTo">Trạm đến</label>
          <SearchSelect id="afTo" value={toVal(draft.toStationId)} options={toOptions} onChange={(v) => setStation('toStationId', 'dropoffStopId', toId(v))} />
        </div>
      </div>
      <div className={ak.fldRow}>
        <div className={ak.fld}>
          <label htmlFor="afPickup">Trung chuyển đi</label>
          <SearchSelect
            id="afPickup"
            value={toVal(draft.pickupStopId)}
            options={stopOptions(draft.fromStationId, draft.toStationId)}
            onChange={(v) => setStop('pickupStopId', 'fromStationId', toId(v))}
          />
        </div>
        <div className={ak.fld}>
          <label htmlFor="afDrop">Trung chuyển đến</label>
          <SearchSelect
            id="afDrop"
            value={toVal(draft.dropoffStopId)}
            options={stopOptions(draft.toStationId, draft.fromStationId)}
            onChange={(v) => setStop('dropoffStopId', 'toStationId', toId(v))}
          />
        </div>
      </div>
      {pairChosen && framesQ.status === 'success' && (
        <div className={s.advFares}>
          <div className={s.advFaresTitle}>Giá vé theo loại xe</div>
          {fares.length ? (
            fares.map((f) => (
              <div key={f.vehicleType} className={s.advFareRow}>
                <span className={s.advFareType} title={f.vehicleType || 'Khung giá cũ'}>
                  {f.vehicleType || 'Khung giá cũ'}
                </span>
                <span className={s.advFarePrice}>
                  <em>Ghế đơn</em>
                  {formatMoney(f.price)}
                </span>
                {f.doubleSeatPrice > 0 && (
                  <span className={s.advFarePrice}>
                    <em>Ghế đôi</em>
                    {formatMoney(f.doubleSeatPrice)}
                  </span>
                )}
              </div>
            ))
          ) : (
            <div className={s.advFareEmpty}>Chưa có giá cho cặp trạm này trong Quản lý giá.</div>
          )}
        </div>
      )}
    </AdminModal>
  );
}
