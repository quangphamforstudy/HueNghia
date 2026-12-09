import { useState } from 'react';
import type { ReactNode } from 'react';
import { byOrder } from '@/entities/network';
import { canSwitchDirection, directionPath, pickRoute, suggestTripName } from '@/entities/trip';
import type { Errors, TripPlanField, TripPlanInput } from '@/entities/trip';
import { formatMoney } from '@/shared/lib';
import { ak, cx, FieldError, fieldA11y, FormSection, OrderBadge, PickOrderList, SearchSelect, TimeInput24 } from '@/shared/ui';
import { farePrice, stationName } from './lookups';
import type { TripLookups } from './lookups';
import styles from './TripsPage.module.css';

const NONE = { value: '', label: '— Chọn —' };
const num = (v: string) => (v ? Number(v) : null);

/**
 * Nhóm trường lịch chạy dùng chung cho modal phơi xe và phơi mẫu — thứ tự như adminOpenTripModal() của source cũ:
 * Hướng đi | Tuyến → Trạm đi | Trạm đến → (Ngày) | Giờ → Loại xe | Giá vé → Trạm có thể nhận thêm khách → `middle` → Ghi chú → Tên phơi.
 * Đổi trạm tự chọn lại tuyến chính (pickRoute) và gợi ý lại tên phơi khi tên còn là gợi ý (người dùng gõ tên khác thì giữ).
 */
export function PlanFields<F extends TripPlanInput>({
  idPrefix,
  form,
  onChange,
  errors,
  lookups,
  origin,
  readOnly,
  dateField,
  middle,
}: {
  idPrefix: string;
  form: F;
  onChange: (patch: Partial<TripPlanInput>) => void;
  errors: Errors<TripPlanField | 'departDate'>;
  lookups: TripLookups;
  /**
   * Chỉ khi SỬA phơi đã tạo: hướng đang lưu + phơi đã có vé chưa. Đổi hướng chỉ được sang hướng hợp lệ so với hướng đang lưu (canSwitchDirection,
   * cùng quy tắc backend) và giữ lại các trạm còn hợp lệ thay vì xoá hết. Không truyền (tạo mới / phơi mẫu) = chọn hướng nào cũng được.
   */
  origin?: { directionId: number; fromStationId: number; hasTickets: boolean };
  readOnly: boolean;
  /** Ô "Ngày khởi hành" (chỉ phơi xe) — đứng trước ô Giờ. */
  dateField?: ReactNode;
  /** Chèn trước Ghi chú / Tên phơi (vd nhóm Xe & tài xế). */
  middle?: ReactNode;
}) {
  const { directions, routes, stations, vehicleTypes } = lookups;
  const id = (k: string) => `${idPrefix}${k[0].toUpperCase()}${k.slice(1)}`;
  const dir = directions.find((d) => d.id === form.directionId);
  // Tên đang là gợi ý tự động (hoặc rỗng) thì đổi trạm / giờ sẽ gợi ý lại.
  const [autoName, setAutoName] = useState(
    () => !form.name || form.name === suggestTripName(stationName(lookups, form.fromStationId), stationName(lookups, form.toStationId)),
  );

  const withName = (patch: Partial<TripPlanInput>): Partial<TripPlanInput> => {
    const next = { ...form, ...patch };
    if (!autoName) return patch;
    return { ...patch, name: suggestTripName(stationName(lookups, next.fromStationId), stationName(lookups, next.toStationId)) };
  };
  // Trạm nhận thêm chỉ lấy trong các trạm có thể nhận của TUYẾN đã chọn (admin cấu hình ở Tuyến xe); đổi tuyến thì bỏ các trạm không còn thuộc tuyến.
  const keepPickups = (routeId: number | null, ids: number[]) => {
    const ok = routes.find((r) => r.id === routeId)?.pickupStationIds ?? [];
    return ids.filter((x) => ok.includes(x));
  };
  // Tạo mới / phơi mẫu: chọn (hoặc đổi sang) một tuyến thì lộ trình điền sẵn theo thứ tự trạm nhận thêm của tuyến (trừ trạm đi / đến), vẫn sửa được.
  // Cùng tuyến (vd chỉ đổi trạm) hoặc sửa phơi đã tạo: giữ lựa chọn hiện có, chỉ bỏ trạm không còn thuộc tuyến.
  const pickupsFor = (routeId: number | null, fromId: number | null, toId: number | null, current: number[]) =>
    origin || routeId === form.routeId
      ? keepPickups(routeId, current)
      : (routes.find((r) => r.id === routeId)?.pickupStationIds ?? []).filter((x) => x !== fromId && x !== toId);
  const pickStations = (patch: Partial<TripPlanInput>) => {
    const next = { ...form, ...patch };
    const routeId = pickRoute(routes, next.directionId, next.fromStationId, next.toStationId)?.id ?? null;
    onChange(withName({ ...patch, routeId, pickupStationIds: pickupsFor(routeId, next.fromStationId, next.toStationId, next.pickupStationIds) }));
  };
  const regionOf = (stationId: number | null) => (stationId == null ? undefined : stations.find((s) => s.id === stationId)?.regionId);
  const originDir = origin ? directions.find((d) => d.id === origin.directionId) : undefined;
  const pickDirection = (v: string) => {
    const nd = directions.find((d) => d.id === num(v));
    // Tạo mới / phơi mẫu: đổi hướng thì chọn lại trạm từ đầu.
    if (!origin || !nd) {
      const routeId = pickRoute(routes, num(v), null, null)?.id ?? null;
      return onChange({
        directionId: num(v),
        routeId,
        fromStationId: null,
        toStationId: null,
        pickupStationIds: pickupsFor(routeId, null, null, []),
        ...(autoName ? { name: '' } : {}),
      });
    }
    // Sửa phơi: giữ trạm đi / trạm đến còn đúng tỉnh của hướng mới, trạm nhận thêm còn trên lộ trình mới. Hướng mới chèn thêm tỉnh ĐI ở đầu
    // (SG-AG → BD-SG-AG) thì trạm đi là trạm của tỉnh đi MỚI (giữ trạm đang chọn nếu đúng tỉnh, không thì lấy trạm đầu của tỉnh) và trạm đi
    // CŨ trở thành trạm nhận thêm (backend bắt buộc khi phơi đã có vé: 409 TRIP_HAS_TICKETS). Đổi về hướng cũ thì trả lại trạm đi cũ.
    const path = directionPath(nd);
    const oldFrom = origin.fromStationId;
    const fromStationId =
      regionOf(form.fromStationId) === nd.fromRegionId
        ? form.fromStationId
        : regionOf(oldFrom) === nd.fromRegionId
          ? oldFrom
          : (stations.filter((s) => s.regionId === nd.fromRegionId && s.active).sort(byOrder)[0]?.id ?? null);
    const toStationId = regionOf(form.toStationId) === nd.toRegionId ? form.toStationId : null;
    const routeId = pickRoute(routes, nd.id, fromStationId, toStationId)?.id ?? null;
    const onPath = form.pickupStationIds.filter((s) => s !== fromStationId && path.includes(regionOf(s) ?? -1));
    const kept = keepPickups(routeId, onPath);
    const pickupStationIds = fromStationId !== oldFrom && !kept.includes(oldFrom) ? [...kept, oldFrom] : kept;
    onChange(withName({ directionId: nd.id, routeId, fromStationId, toStationId, pickupStationIds }));
  };

  // Trạm đang bật thuộc tỉnh đi / tỉnh đến của hướng; trạm đã chọn mà nay tắt vẫn hiện để không mất khi lưu.
  const regionStations = (regionId: number | undefined, keep: number[]) =>
    stations.filter((s) => s.regionId === regionId && (s.active || keep.includes(s.id))).sort(byOrder);
  const opt = (list: { id: number; name: string; active?: boolean }[]) =>
    list.map((x) => ({ value: String(x.id), label: x.active === false ? `${x.name} · đã tắt` : x.name }));
  const fromList = regionStations(dir?.fromRegionId, form.fromStationId == null ? [] : [form.fromStationId]);
  const toList = regionStations(dir?.toRegionId, form.toStationId == null ? [] : [form.toStationId]);
  // Trạm có thể nhận thêm = trạm có thể nhận của tuyến chính (trừ trạm đi / đến đã chọn); trạm đã chọn từ trước mà nay ngoài tuyến vẫn hiện để không mất khi lưu.
  const routeOf = routes.find((r) => r.id === form.routeId);
  const pickupList = stations
    .filter(
      (s) =>
        (routeOf?.pickupStationIds.includes(s.id) || form.pickupStationIds.includes(s.id)) &&
        s.id !== form.fromStationId &&
        s.id !== form.toStationId &&
        (s.active || form.pickupStationIds.includes(s.id)),
    )
    .sort(byOrder);
  const routeList = routes.filter((r) => r.directionId === form.directionId && (r.active || r.id === form.routeId)).sort(byOrder);
  const typeList = vehicleTypes.filter((t) => (t.isActive && t.deletedAt === null) || t.id === form.vehicleTypeId);
  const price = farePrice(lookups, form.fromStationId, form.toStationId, form.vehicleTypeId);
  const togglePickup = (sid: number) =>
    onChange({ pickupStationIds: form.pickupStationIds.includes(sid) ? form.pickupStationIds.filter((x) => x !== sid) : [...form.pickupStationIds, sid] });

  const select = (k: TripPlanField, value: number | null, options: { value: string; label: string }[], onPick: (v: string) => void, disabled = readOnly) => (
    <SearchSelect
      id={id(k)}
      value={value == null ? '' : String(value)}
      onChange={onPick}
      options={[NONE, ...options]}
      disabled={disabled}
      invalid={!!errors[k]}
      describedBy={errors[k] ? `${id(k)}-err` : undefined}
    />
  );
  const label = (k: string, text: string, req = true) => (
    <label htmlFor={id(k)}>
      {text} {req && <span className={ak.req}>*</span>}
    </label>
  );

  const timeField = (
    <div className={ak.fld}>
      {label('departTime', 'Giờ khởi hành')}
      <TimeInput24
        id={id('departTime')}
        invalid={!!errors.departTime}
        describedBy={errors.departTime ? `${id('departTime')}-err` : undefined}
        value={form.departTime}
        disabled={readOnly}
        onChange={(v) => onChange(withName({ departTime: v }))}
      />
      <FieldError id={id('departTime')} error={errors.departTime} />
    </div>
  );
  const typeField = (
    <div className={ak.fld}>
      {label('vehicleTypeId', 'Loại xe')}
      {select(
        'vehicleTypeId',
        form.vehicleTypeId,
        typeList.map((t) => ({ value: String(t.id), label: t.name })),
        (v) => onChange({ vehicleTypeId: num(v) }),
      )}
      <FieldError id={id('vehicleTypeId')} error={errors.vehicleTypeId} />
    </div>
  );
  const fareField = (
    <div className={ak.fld}>
      <label>Giá vé (ghế đơn)</label>
      <div className={styles.fareBox}>
        {price != null ? (
          formatMoney(price)
        ) : (
          <span className={styles.fareMissing}>
            {form.fromStationId != null && form.toStationId != null && form.vehicleTypeId != null
              ? 'Chưa có giá — thêm ở "Quản lý giá".'
              : 'Chọn trạm và loại xe.'}
          </span>
        )}
      </div>
    </div>
  );

  return (
    <>
      <FormSection>Lịch chạy</FormSection>
      <div className={ak.fldRow}>
        <div className={ak.fld}>
          {label('directionId', 'Hướng đi')}
          {select(
            'directionId',
            form.directionId,
            directions
              .filter((d) => d.active || d.id === form.directionId)
              // Sửa phơi: chỉ hướng đang lưu + các hướng đổi sang được (cùng tỉnh đi, còn chung tỉnh; đã có vé thì cùng tỉnh đến).
              .filter((d) => !origin || d.id === origin.directionId || d.id === form.directionId || (!!originDir && canSwitchDirection(originDir, d, origin.hasTickets)))
              .sort(byOrder)
              .map((d) => ({ value: String(d.id), label: d.label })),
            pickDirection,
            readOnly,
          )}
          <FieldError id={id('directionId')} error={errors.directionId} />
        </div>
        <div className={ak.fld}>
          {label('routeId', 'Tuyến chính')}
          {select(
            'routeId',
            form.routeId,
            routeList.map((r) => ({ value: String(r.id), label: r.active ? r.label : `${r.label} · đã tắt` })),
            (v) => onChange({ routeId: num(v), pickupStationIds: pickupsFor(num(v), form.fromStationId, form.toStationId, form.pickupStationIds) }),
            readOnly || !dir,
          )}
          {errors.routeId ? (
            <FieldError id={id('routeId')} error={errors.routeId} />
          ) : (
            <div className={ak.fieldHint}>Tự chọn theo trạm đi / trạm đến, sửa được.</div>
          )}
        </div>
      </div>
      <div className={ak.fldRow}>
        <div className={ak.fld}>
          {label('fromStationId', 'Trạm đi')}
          {select('fromStationId', form.fromStationId, opt(fromList), (v) => pickStations({ fromStationId: num(v) }), readOnly || !dir)}
          <FieldError id={id('fromStationId')} error={errors.fromStationId} />
        </div>
        <div className={ak.fld}>
          {label('toStationId', 'Trạm đến')}
          {select('toStationId', form.toStationId, opt(toList), (v) => pickStations({ toStationId: num(v) }), readOnly || !dir)}
          <FieldError id={id('toStationId')} error={errors.toStationId} />
        </div>
      </div>
      {dateField ? (
        <>
          <div className={ak.fldRow}>
            {dateField}
            {timeField}
          </div>
          <div className={ak.fldRow}>
            {typeField}
            {fareField}
          </div>
        </>
      ) : (
        <div className={ak.fldRow}>
          {timeField}
          {typeField}
          {fareField}
        </div>
      )}
      <div className={ak.fld}>
        <label id={id('pickups-lbl')}>Trạm có thể nhận thêm khách</label>
        <div className={styles.pills} role="group" aria-labelledby={id('pickups-lbl')}>
          {pickupList.length ? (
            pickupList.map((s) => {
              const order = form.pickupStationIds.indexOf(s.id) + 1;
              const on = order > 0;
              return (
                <label key={s.id} className={cx(styles.pill, on && styles.pillOn, readOnly && styles.pillDisabled)}>
                  <input type="checkbox" checked={on} disabled={readOnly} onChange={() => togglePickup(s.id)} />
                  {s.name}
                  {on && <OrderBadge n={order} />}
                </label>
              );
            })
          ) : (
            <span className={ak.hintInline}>{routeOf ? 'Tuyến này chưa khai báo trạm có thể nhận (Admin › Tuyến xe).' : 'Chọn tuyến trước.'}</span>
          )}
        </div>
        <PickOrderList
          ids={form.pickupStationIds}
          nameOf={(sid) => stations.find((x) => x.id === sid)?.name ?? `#${sid}`}
          readOnly={readOnly}
          onChange={(ids) => onChange({ pickupStationIds: ids })}
        />
        <div className={ak.fieldHint}>
          Không chọn = bán vé tới cả vùng điểm đến. Thứ tự tick = thứ tự xe đi qua (sửa bằng ▲▼); màn Đặt vé hiện Lộ trình theo thứ tự này.
        </div>
      </div>
      {middle}
      <div className={ak.fld}>
        <label htmlFor={id('note')}>Ghi chú</label>
        <input
          id={id('note')}
          value={form.note}
          disabled={readOnly}
          placeholder="Thông tin nội bộ, xe tăng cường..."
          onChange={(e) => onChange({ note: e.target.value })}
        />
      </div>
      <div className={ak.fld}>
        {label('name', 'Tên phơi')}
        <input
          {...fieldA11y(id('name'), errors.name)}
          value={form.name}
          disabled={readOnly}
          placeholder="Tự cập nhật theo Trạm đi - Trạm đến"
          onChange={(e) => {
            setAutoName(false);
            onChange({ name: e.target.value });
          }}
        />
        <FieldError id={id('name')} error={errors.name} />
      </div>
    </>
  );
}
