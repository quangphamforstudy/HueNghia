import { useState } from 'react';
import { byOrder, directionPath, groupByRegion, networkApi, normalizeAbbr, suggestAbbr, validateRoute } from '@/entities/network';
import type { Direction, Errors, Region, Route, RouteField, RouteInput, Station } from '@/entities/network';
import { useAction, useStaleGuard } from '@/shared/api';
import { formatDateTime } from '@/shared/lib';
import { AdminModal, ak, cx, EDIT_ICON, FieldError, fieldA11y, focusFirstError, FormSection, OrderBadge, PickOrderList, SearchSelect, showToast } from '@/shared/ui';
import styles from './RoutesPage.module.css';

const toInput = (r: Route | null, directionId: number | null): RouteInput =>
  r
    ? {
        directionId: r.directionId,
        label: r.label,
        abbr: r.abbr,
        vehicleType: r.vehicleType,
        fromStationIds: [...r.fromStationIds],
        toStationIds: [...r.toStationIds],
        pickupStationIds: [...r.pickupStationIds],
        active: r.active,
      }
    : { directionId, label: '', abbr: '', vehicleType: '', fromStationIds: [], toStationIds: [], pickupStationIds: [], active: true };

/**
 * Chọn trạm gom theo tỉnh (route_from/to/pickup_station): mặc định nhiều trạm (ô tick); `single` = đúng 1 trạm (ô tròn).
 * `ordered` = thứ tự tick là thứ tự xe đi qua: ô đã tick có số thứ tự, bên dưới có dòng đổi chỗ ▲▼ (giống ô Trạm có thể nhận thêm khách ở form phơi).
 */
function StationPicker({
  id,
  label,
  required,
  single,
  ordered,
  hint,
  stations,
  regions,
  value,
  error,
  onChange,
}: {
  id: string;
  label: string;
  required?: boolean;
  single?: boolean;
  ordered?: boolean;
  hint: string;
  stations: Station[];
  regions: Region[];
  value: number[];
  error?: string;
  onChange: (ids: number[]) => void;
}) {
  const toggle = (sid: number) => onChange(single ? [sid] : value.includes(sid) ? value.filter((x) => x !== sid) : [...value, sid]);
  const groups = groupByRegion(stations, regions, (s) => s.regionId);
  return (
    <div className={ak.fld}>
      <label id={`${id}-lbl`}>
        {label} {required && <span className={ak.req}>*</span>}
      </label>
      <div
        id={id}
        className={styles.picker}
        role={single ? 'radiogroup' : 'group'}
        aria-labelledby={`${id}-lbl`}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-err` : undefined}
        tabIndex={-1}
      >
        {groups.length ? (
          groups.map((g) => (
            <div key={g.region?.id ?? 'x'} className={styles.pickGroup}>
              <div className={styles.pickTitle}>
                {g.region?.name ?? 'Chưa gán tỉnh'} · {g.items.length}
              </div>
              <div className={styles.chips}>
                {g.items.map((s) => (
                  <label key={s.id} className={cx(styles.pickOpt, value.includes(s.id) && styles.pickOptOn)} title={s.name}>
                    <input type={single ? 'radio' : 'checkbox'} name={single ? id : undefined} checked={value.includes(s.id)} onChange={() => toggle(s.id)} />
                    {s.name}
                    {!s.active && ' · đã tắt'}
                    {ordered && value.includes(s.id) && <OrderBadge n={value.indexOf(s.id) + 1} />}
                  </label>
                ))}
              </div>
            </div>
          ))
        ) : (
          <span className={ak.hintInline}>{hint}</span>
        )}
      </div>
      {ordered && <PickOrderList ids={value} nameOf={(sid) => stations.find((x) => x.id === sid)?.name ?? `#${sid}`} onChange={onChange} />}
      <FieldError id={id} error={error} />
    </div>
  );
}

/** Thêm / sửa tuyến chính (route) gồm trạm đi (chọn nhiều), trạm đến (đúng 1 trạm) và các trạm có thể nhận thêm khách. Giá theo cặp trạm thuộc màn Quản lý giá. */
export function RouteModal({
  route,
  routes,
  defaultDirectionId,
  directions,
  regions,
  stations,
  onClose,
  onSaved,
}: {
  route: Route | null;
  /** Mọi tuyến hiện có — để báo trùng mã tuyến. */
  routes: Route[];
  defaultDirectionId: number | null;
  directions: Direction[];
  regions: Region[];
  stations: Station[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const action = useAction();
  // C1: lưu kèm updated_at lúc mở form; người khác vừa sửa tuyến → báo, bấm Lưu lần nữa mới ghi đè.
  const saveGuarded = useStaleGuard(route?.updatedAt, () => networkApi.getRoute(route?.id ?? 0), 'Tuyến');
  const [form, setForm] = useState<RouteInput>(toInput(route, defaultDirectionId));
  const [errors, setErrors] = useState<Errors<RouteField>>({});
  const set = <K extends keyof RouteInput>(key: K, value: RouteInput[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  // Mã tuyến tự gợi ý theo tên tuyến khi đang trống hoặc vẫn là gợi ý cũ; người dùng gõ mã khác thì không ghi đè nữa.
  const changeLabel = (label: string) => {
    if (!form.abbr || form.abbr === suggestAbbr(form.label)) set('abbr', suggestAbbr(label));
    set('label', label);
  };

  const dir = directions.find((d) => d.id === form.directionId);
  // Đổi hướng ⇒ tỉnh đi/đến đổi theo, các trạm đã chọn không còn hợp lệ → xoá để chọn lại.
  const pickDirection = (v: string) => {
    setForm((f) => ({ ...f, directionId: v ? Number(v) : null, fromStationIds: [], toStationIds: [], pickupStationIds: [] }));
    setErrors({});
  };

  // Trạm đang bật; trạm đã chọn từ trước mà nay tắt vẫn hiện (đã tick) để không mất khi lưu.
  const candidates = (regionIds: number[], chosen: number[]) =>
    stations.filter((s) => regionIds.includes(s.regionId) && (s.active || chosen.includes(s.id))).sort(byOrder);
  // Trạm đi / đến đã tick thì trạm có thể nhận cũng tự tick theo (bỏ tick thì gỡ theo); trạm nhận thêm tick tay giữ nguyên.
  const pickEnds = (key: 'fromStationIds' | 'toStationIds') => (ids: number[]) => {
    setForm((f) => {
      const before = f[key];
      const added = ids.filter((x) => !before.includes(x));
      const removed = before.filter((x) => !ids.includes(x));
      const pickup = [...f.pickupStationIds.filter((x) => !removed.includes(x)), ...added.filter((x) => !f.pickupStationIds.includes(x))];
      return { ...f, [key]: ids, pickupStationIds: pickup };
    });
    setErrors((e) => ({ ...e, [key]: undefined, pickupStationIds: undefined }));
  };

  const submit = async () => {
    const found = validateRoute(form, { direction: dir, stations, otherRoutes: routes.filter((r) => r.id !== route?.id) });
    setErrors(found);
    if (Object.keys(found).length)
      return focusFirstError(found, [
        ['label', 'rtLabel'],
        ['abbr', 'rtAbbr'],
        ['directionId', 'rtDir'],
        ['fromStationIds', 'rtFrom'],
        ['toStationIds', 'rtTo'],
        ['pickupStationIds', 'rtPickup'],
      ]);
    if (await action.run(() => (route ? saveGuarded((exp) => networkApi.updateRoute(route.id, form, exp)) : networkApi.createRoute(form)))) {
      showToast(route ? 'Đã lưu tuyến.' : 'Đã thêm tuyến.');
      onSaved();
    }
  };

  return (
    <AdminModal
      title={route ? 'Sửa tuyến' : 'Thêm tuyến'}
      icon={EDIT_ICON}
      onClose={onClose}
      onSubmit={submit}
      submitLabel="Lưu"
      pending={action.pending}
      error={action.error}
    >
      <FormSection>Thông tin tuyến</FormSection>
      <div className={ak.fldRow}>
        <div className={ak.fld}>
          <label htmlFor="rtDir">
            Thuộc hướng <span className={ak.req}>*</span>
          </label>
          <SearchSelect
            id="rtDir"
            value={form.directionId == null ? '' : String(form.directionId)}
            onChange={pickDirection}
            options={[
              { value: '', label: '— Chọn hướng —' },
              ...[...directions]
                .sort(byOrder)
                .filter((d) => d.active || d.id === form.directionId)
                .map((d) => ({ value: String(d.id), label: d.label })),
            ]}
            invalid={!!errors.directionId}
            describedBy={errors.directionId ? 'rtDir-err' : undefined}
          />
          <FieldError id="rtDir" error={errors.directionId} />
        </div>
        <div className={ak.fld}>
          <label htmlFor="rtLabel">
            Tên tuyến <span className={ak.req}>*</span>
          </label>
          <input
            {...fieldA11y('rtLabel', errors.label)}
            value={form.label}
            onChange={(e) => changeLabel(e.target.value)}
            placeholder="VD: Sài Gòn - Long Xuyên"
            autoFocus
          />
          <FieldError id="rtLabel" error={errors.label} />
        </div>
      </div>
      <div className={ak.fldRow}>
        <div className={ak.fld}>
          <label htmlFor="rtAbbr">Mã tuyến</label>
          <input {...fieldA11y('rtAbbr', errors.abbr)} value={form.abbr} onChange={(e) => set('abbr', normalizeAbbr(e.target.value))} placeholder="SG-LX" />
          {errors.abbr ? <FieldError id="rtAbbr" error={errors.abbr} /> : <div className={ak.fieldHint}>Tự gợi ý theo tên tuyến, sửa được.</div>}
        </div>
      </div>

      <FormSection spaced>Trạm của tuyến{dir ? ` — ${dir.label}` : ''}</FormSection>
      <StationPicker
        id="rtFrom"
        label="Trạm điểm đi"
        required
        hint={dir ? 'Tỉnh đi chưa có trạm.' : 'Chọn hướng trước.'}
        stations={dir ? candidates([dir.fromRegionId], form.fromStationIds) : []}
        regions={regions}
        value={form.fromStationIds}
        error={errors.fromStationIds}
        onChange={pickEnds('fromStationIds')}
      />
      <StationPicker
        id="rtTo"
        label="Trạm điểm đến"
        required
        single
        hint={dir ? 'Tỉnh đến chưa có trạm.' : 'Chọn hướng trước.'}
        stations={dir ? candidates([dir.toRegionId], form.toStationIds) : []}
        regions={regions}
        value={form.toStationIds}
        error={errors.toStationIds}
        onChange={pickEnds('toStationIds')}
      />
      <StationPicker
        id="rtPickup"
        label="Trạm có thể nhận thêm khách"
        ordered
        hint={dir ? 'Lộ trình của hướng chưa có trạm.' : 'Chọn hướng trước.'}
        stations={dir ? candidates(directionPath(dir), form.pickupStationIds) : []}
        regions={regions}
        value={form.pickupStationIds}
        error={errors.pickupStationIds}
        onChange={(v) => set('pickupStationIds', v)}
      />

      <div className={ak.fld}>
        <label className={ak.checkLabel} htmlFor="rtActive">
          <input id="rtActive" type="checkbox" checked={form.active} onChange={(e) => set('active', e.target.checked)} /> Đang hoạt động
        </label>
      </div>
      {route?.updatedAt && (
        <div className={ak.fieldHint}>
          Tạo: {formatDateTime(route.createdAt)} · {route.createdByName || '—'} — Sửa gần nhất: {formatDateTime(route.updatedAt)} ·{' '}
          {[route.updatedByCode, route.updatedByName].filter(Boolean).join(' ') || '—'}
        </div>
      )}
    </AdminModal>
  );
}
