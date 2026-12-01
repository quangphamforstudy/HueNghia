import type { Route, Station } from '@/entities/network';
import type { FarePair, PriceFrame } from '@/entities/pricing';
import { ak, cx } from '@/shared/ui';
import styles from './PricingPage.module.css';

/** Câu báo trùng cặp (frameClashMsg của source cũ). */
export function clashMessage(hit: { frame: PriceFrame; pair: FarePair }, routes: Route[], stations: Station[]): string {
  const name = (id: number) => stations.find((s) => s.id === id)?.name ?? `#${id}`;
  const label = routes.find((r) => r.id === hit.frame.routeId)?.label ?? `#${hit.frame.routeId}`;
  const vt = hit.pair.vehicleType ? ` (${hit.pair.vehicleType})` : '';
  return `Cặp ${name(hit.pair.from)} → ${name(hit.pair.to)}${vt} đã thuộc khung giá của tuyến "${label}" — mỗi cặp + loại xe chỉ có 1 giá, hãy sửa ở khung đó.`;
}

/** Trạm vừa là điểm đi vừa là điểm đến (không hợp lệ) — null nếu không có. */
export function overlapMessage(from: number[], to: number[], stations: Station[]): string | null {
  const both = from.filter((s) => to.includes(s));
  if (!both.length) return null;
  const names = both.map((sid) => stations.find((s) => s.id === sid)?.name ?? `#${sid}`).join(', ');
  return `Trạm ${names} không thể vừa là điểm đi vừa là điểm đến — bỏ chọn ở một bên.`;
}

/**
 * Lưới thẻ trạm có ô tick (chip sp-opt / .pf-pick của source cũ) kèm "Chọn tất cả". `ids` = các trạm được chọn, theo thứ tự hiển thị.
 * `blocked` = trạm đã chọn ở phía còn lại (điểm đi ↔ điểm đến): khoá, trừ khi đang tick sẵn (dữ liệu cũ) để còn bỏ tick được.
 */
export function StationGrid({
  id,
  label,
  ids,
  value,
  stations,
  onChange,
  empty,
  blocked = [],
  blockedLabel,
}: {
  id: string;
  label: string;
  ids: number[];
  value: number[];
  stations: Station[];
  onChange: (ids: number[]) => void;
  empty: string;
  blocked?: number[];
  /** Chú thích trên trạm bị khoá, vd "đã chọn ở điểm đi". */
  blockedLabel?: string;
}) {
  const name = (sid: number) => stations.find((s) => s.id === sid)?.name ?? `#${sid}`;
  const isOff = (sid: number) => blocked.includes(sid) && !value.includes(sid);
  const pickable = ids.filter((s) => !isOff(s));
  const allOn = pickable.length > 0 && pickable.every((s) => value.includes(s));
  const toggle = (sid: number) => onChange(value.includes(sid) ? value.filter((x) => x !== sid) : [...value, sid]);
  return (
    <div className={ak.fld}>
      <div className={styles.gridHead}>
        <label id={`${id}-lbl`}>
          {label}
          {ids.length > 0 && (
            <span className={styles.gridCount}>
              {' '}
              · đã chọn {ids.filter((s) => value.includes(s)).length}/{ids.length}
            </span>
          )}
        </label>
        {pickable.length > 1 && (
          <label className={styles.pickAll}>
            <input
              type="checkbox"
              checked={allOn}
              onChange={(e) => onChange(e.target.checked ? [...new Set([...value, ...pickable])] : value.filter((x) => !ids.includes(x)))}
            />{' '}
            Chọn tất cả
          </label>
        )}
      </div>
      <div id={id} role="group" aria-labelledby={`${id}-lbl`} className={styles.pickGrid}>
        {ids.length ? (
          ids.map((sid) => {
            const on = value.includes(sid);
            const off = isOff(sid);
            const st = stations.find((s) => s.id === sid);
            return (
              <label
                key={sid}
                className={cx(styles.pickOpt, on && styles.pickOptOn, off && styles.pickOptOff)}
                title={off && blockedLabel ? `${name(sid)} — ${blockedLabel}` : name(sid)}
              >
                <input type="checkbox" checked={on} disabled={off} onChange={() => toggle(sid)} />
                <span className={styles.pickText}>
                  <span className={styles.pickName}>{name(sid)}</span>
                  {((st && !st.active) || (off && blockedLabel)) && (
                    <span className={styles.pickSub}>{[st && !st.active && 'Đã tắt', off && blockedLabel].filter(Boolean).join(' · ')}</span>
                  )}
                </span>
              </label>
            );
          })
        ) : (
          <span className={ak.hintInline}>{empty}</span>
        )}
      </div>
    </div>
  );
}
