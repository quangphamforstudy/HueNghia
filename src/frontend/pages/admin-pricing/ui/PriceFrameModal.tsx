import { useState } from 'react';
import type { Route, Station } from '@/entities/network';
import { pairClash, pricingApi, validateFare } from '@/entities/pricing';
import type { FrameVehicleInput, PriceFrame } from '@/entities/pricing';
import { useAction, useStaleGuard } from '@/shared/api';
import { formatDateTime } from '@/shared/lib';
import { AdminModal, ak, cx, EDIT_ICON, SearchSelect, showToast, ThousandField } from '@/shared/ui';
import { clashMessage, overlapMessage, StationGrid } from './StationGrid';
import { priceStations } from './lib';
import styles from './PricingPage.module.css';

interface FareRow {
  on: boolean;
  price: string;
  dbl: string;
}

/**
 * Thêm / Sửa khung giá — như adminOpenPriceFrame() của source cũ.
 * - Thêm: chọn tuyến (đang hoạt động) + loại xe và giá; khung chưa có trạm nên giá giữ "chờ", tự áp khi thêm điểm đi + điểm đến.
 * - Sửa: tuyến cố định; chọn điểm đi / điểm đến trong trạm của tuyến (+ trạm có thể nhận) và loại xe + giá. Để trống giá ghế đơn của loại xe
 *   đang có ở khung = giữ giá hiện có. Bỏ tick loại xe = các cặp của loại xe đó rời khung, giá bị xoá.
 */
export function PriceFrameModal({
  frame,
  routes,
  frames,
  stations,
  vehicleTypes,
  onClose,
  onSaved,
}: {
  frame: PriceFrame | null;
  /** Mọi tuyến (đã sắp theo hướng + thứ tự). */
  routes: Route[];
  /** Mọi khung hiện có — để báo trùng cặp sớm. */
  frames: PriceFrame[];
  stations: Station[];
  /** Tên loại xe tuyến đang bật. */
  vehicleTypes: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const action = useAction();
  // C1: chống ghi đè khung giá khi hai người cùng sửa (409 STALE); mốc = updated_at lúc mở form.
  const saveGuarded = useStaleGuard(frame?.updatedAt, () => pricingApi.getPriceFrame(frame?.routeId ?? 0, frame?.frameId ?? ''), 'Khung giá');
  const [formError, setFormError] = useState<string | null>(null);
  // Thêm khung chỉ cho tuyến đang bật; Sửa vẫn mở được khi tuyến của khung đã tắt.
  const routeChoices = routes.filter((r) => r.active || r.id === frame?.routeId);
  const [routeId, setRouteId] = useState<number | null>(frame?.routeId ?? routeChoices[0]?.id ?? null);
  const route = routes.find((r) => r.id === routeId);
  const [from, setFrom] = useState<number[]>(frame?.fromStationIds ?? []);
  const [to, setTo] = useState<number[]>(frame?.toStationIds ?? []);

  // Loại xe đang bật + loại xe khung đang có (dù đã tắt / lạ) để không mất khi lưu.
  const current = new Map((frame?.vehicles ?? []).map((v) => [v.vehicleType, v]));
  const names = [...new Set([...vehicleTypes, ...current.keys()])].filter(Boolean);
  // Chỉ lưu dòng người dùng đã chạm; dòng chưa chạm suy từ khung — loại xe tải về SAU khi modal mở vẫn có dòng (không vỡ modal).
  const [edited, setEdited] = useState<Record<string, FareRow>>({});
  const rowOf = (n: string): FareRow => {
    if (edited[n]) return edited[n];
    const v = current.get(n);
    return { on: !!v, price: v?.price ? String(v.price) : '', dbl: v?.doubleSeatPrice ? String(v.doubleSeatPrice) : '' };
  };
  const setFare = (n: string, patch: Partial<FareRow>) => {
    setEdited((f) => ({ ...f, [n]: { ...rowOf(n), ...patch } }));
    setFormError(null);
  };

  // Trạm chọn được: trạm của tuyến; trạm đã chọn mà không còn thuộc tuyến thì không hiện → lưu sẽ bỏ khỏi khung (như syncRoutePrices cũ).
  const fromChoices = route ? priceStations(route, 'from') : [];
  const toChoices = route ? priceStations(route, 'to') : [];

  const submit = async () => {
    const items: FrameVehicleInput[] = [];
    for (const n of names) {
      const row = rowOf(n);
      if (!row.on) continue;
      let price = Number(row.price.trim());
      let dbl = Number(row.dbl.trim() || 0);
      const cur = current.get(n);
      if (row.price.trim() === '' && cur?.price) {
        price = cur.price;
        dbl = row.dbl.trim() === '' ? cur.doubleSeatPrice : dbl;
      }
      const why = validateFare(price, dbl);
      if (why) return setFormError(`${n}: ${why}`);
      items.push({ vehicleType: n, price, doubleSeatPrice: dbl });
    }
    if (!route) return setFormError('Chọn tuyến.');
    if (!items.length) return setFormError('Chọn ít nhất 1 loại xe.');

    if (!frame) {
      if (await action.run(() => pricingApi.createPriceFrame(route.id, items))) {
        showToast('Đã thêm khung giá. Thêm điểm đi, điểm đến bằng nút "+" hoặc "Sửa".');
        onSaved();
      }
      return;
    }
    const keepFrom = from.filter((s) => fromChoices.includes(s));
    const keepTo = to.filter((s) => toChoices.includes(s));
    const overlap = overlapMessage(keepFrom, keepTo, stations);
    if (overlap) return setFormError(overlap);
    const hit = pairClash(
      frames,
      keepFrom,
      keepTo,
      items.map((i) => i.vehicleType),
      frame,
    );
    if (hit) return setFormError(clashMessage(hit, routes, stations));
    if (
      await action.run(() =>
        saveGuarded((exp) =>
          pricingApi.updatePriceFrame(frame.routeId, frame.frameId, { fromStationIds: keepFrom, toStationIds: keepTo, vehicles: items }, exp),
        ),
      )
    ) {
      showToast('Đã lưu khung giá.');
      onSaved();
    }
  };

  return (
    <AdminModal
      title={frame ? 'Sửa khung giá' : 'Thêm khung giá'}
      icon={EDIT_ICON}
      wide={!!frame}
      onClose={onClose}
      onSubmit={submit}
      submitLabel="Lưu"
      pending={action.pending}
      error={formError ?? action.error}
    >
      <div className={styles.frameForm}>
        <div className={ak.fld}>
          <label htmlFor="pfRoute">
            Tuyến <span className={ak.req}>*</span>
          </label>
          <SearchSelect
            id="pfRoute"
            value={routeId == null ? '' : String(routeId)}
            onChange={(v) => setRouteId(v ? Number(v) : null)}
            options={
              routeChoices.length
                ? routeChoices.map((r) => ({ value: String(r.id), label: r.active ? r.label : `${r.label} · đang tắt` }))
                : [{ value: '', label: 'Chưa có tuyến nào' }]
            }
            disabled={!!frame || !routeChoices.length}
          />
        </div>

        {frame && (
          <>
            <StationGrid
              id="pfFrom"
              label="Điểm đi"
              ids={fromChoices}
              value={from}
              stations={stations}
              onChange={(v) => {
                setFrom(v);
                setFormError(null);
              }}
              empty='Tuyến chưa có trạm — thêm ở màn "Tuyến xe".'
              blocked={to}
              blockedLabel="đã chọn ở điểm đến"
            />
            <StationGrid
              id="pfTo"
              label="Điểm đến"
              ids={toChoices}
              value={to}
              stations={stations}
              onChange={(v) => {
                setTo(v);
                setFormError(null);
              }}
              empty='Tuyến chưa có trạm — thêm ở màn "Tuyến xe".'
              blocked={from}
              blockedLabel="đã chọn ở điểm đi"
            />
          </>
        )}

        <div className={cx(ak.fld, ak.fldFlush)}>
          <label id="pfVehicles-lbl">
            Loại xe và giá <span className={ak.req}>*</span>
          </label>
          <div className={styles.vList} role="group" aria-labelledby="pfVehicles-lbl">
            {names.length > 0 && (
              <div className={cx(styles.vRow, styles.vHead)} aria-hidden="true">
                <span>Loại xe</span>
                <span>Giá ghế đơn</span>
                <span>Giá ghế đôi</span>
              </div>
            )}
            {names.length ? (
              names.map((n) => {
                const row = rowOf(n);
                return (
                  <div key={n} className={cx(styles.vRow, row.on && styles.vRowOn)}>
                    <label className={styles.vName} title={n}>
                      <input type="checkbox" checked={row.on} onChange={(e) => setFare(n, { on: e.target.checked })} />
                      <span>{n}</span>
                    </label>
                    <ThousandField
                      className={styles.fareInput}
                      wrapClassName={styles.fareWrap}
                      suffixClassName={styles.fareSuffix}
                      aria-label={`Giá ghế đơn — ${n} (nghìn đồng)`}
                      placeholder="0"
                      value={row.price}
                      disabled={!row.on}
                      onChange={(v) => setFare(n, { price: v })}
                    />
                    <ThousandField
                      className={styles.fareInput}
                      wrapClassName={styles.fareWrap}
                      suffixClassName={styles.fareSuffix}
                      aria-label={`Giá ghế đôi — ${n} (nghìn đồng)`}
                      placeholder="0"
                      value={row.dbl}
                      disabled={!row.on}
                      onChange={(v) => setFare(n, { dbl: v })}
                    />
                  </div>
                );
              })
            ) : (
              <span className={ak.hintInline}>Chưa có loại xe tuyến nào đang bật — thêm ở màn "Loại xe".</span>
            )}
          </div>
        </div>
        {frame?.updatedAt && (
          <div className={cx(ak.fieldHint, styles.lastEdit)}>
            Sửa gần nhất: {formatDateTime(frame.updatedAt)} · {[frame.updatedByCode, frame.updatedByName].filter(Boolean).join(' ') || '—'}
          </div>
        )}
      </div>
    </AdminModal>
  );
}
