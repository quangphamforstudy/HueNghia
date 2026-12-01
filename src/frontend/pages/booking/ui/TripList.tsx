import { useMemo, useState } from 'react';
import { advFilterCount, tripsByDirRoute, TripPickList } from '@/entities/ticket';
import type { BookingTrip, StopOption, TripAdvFilter, TripListView } from '@/entities/ticket';
import { formatDate, toLocalDateStr, useNow } from '@/shared/lib';
import { cx } from '@/shared/ui';
import { CALENDAR, CHEVRON_DOWN, FILTER } from '@/shared/ui/icons';
import { AdvFilterModal } from './AdvFilterModal';
import { ALL, CalendarPop, Combo, HourFilter, useOutside } from './TripFilterControls';
import s from './BookingPage.module.css';

/**
 * Zone 1 — Hướng đi / Tuyến + ngày / Khung giờ → danh sách phơi của ngày (renderZone1TripList của bản cũ).
 * Thẻ phơi: giờ | biển số ..... số ghế đã đặt / tổng (xanh = còn bán, đỏ = đã khoá) → tên phơi.
 */
export function TripList({
  date,
  onDate,
  trips,
  shown,
  view,
  onView,
  catalog,
  loading,
  error,
  onRetry,
  selectedId,
  onSelect,
  adv,
  onAdv,
  stops,
}: {
  date: string;
  /** Hướng / tuyến đang bật của Admin (đã sắp theo thứ tự Admin) — bộ lọc liệt kê ĐỦ như Admin, kể cả hướng / tuyến chưa có phơi trong ngày. null = chưa tải: tạm dùng hướng / tuyến của các phơi trong ngày. */
  catalog: { directions: Array<{ id: number; label: string }>; routes: Array<{ id: number; label: string; directionId: number }> } | null;
  onDate: (d: string) => void;
  /** Phơi của ngày (chưa lọc) — để dựng ô chọn hướng / tuyến / giờ. */
  trips: BookingTrip[];
  /** Phơi ĐANG HIỆN (đã lọc + sắp xếp) — trang tính để chọn phơi ở Zone 2, 3 khớp đúng danh sách này. */
  shown: BookingTrip[];
  /** Hướng / tuyến / khung giờ đang chọn (state ở trang). */
  view: TripListView;
  onView: (v: TripListView) => void;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  selectedId: number | null;
  onSelect: (t: BookingTrip) => void;
  /** Bộ lọc nâng cao (state ở trang: 2 ô điểm trung chuyển đi kèm truy vấn danh sách phơi). */
  adv: TripAdvFilter;
  onAdv: (f: TripAdvFilter) => void;
  stops: readonly StopOption[];
}) {
  const { dir, route, hour } = view;
  const setRoute = (v: string) => onView({ ...view, route: v });
  const setHour = (v: number | null) => onView({ ...view, hour: v });
  const [calOpen, setCalOpen] = useState(false);
  const [advOpen, setAdvOpen] = useState(false);
  const calRef = useOutside(calOpen, () => setCalOpen(false));
  const now = useNow();
  const today = toLocalDateStr(now);

  const dirs = useMemo(() => {
    if (catalog?.directions.length) return catalog.directions.map((d) => ({ value: String(d.id), label: d.label }));
    const m = new Map<number, { label: string; sort: number }>();
    trips.forEach((t) => m.set(t.directionId, { label: t.directionLabel || `Hướng #${t.directionId}`, sort: t.directionSort }));
    return [...m].sort((a, b) => a[1].sort - b[1].sort || a[0] - b[0]).map(([v, o]) => ({ value: String(v), label: o.label }));
  }, [trips, catalog]);
  const routes = useMemo(() => {
    if (catalog?.routes.length)
      return catalog.routes.filter((r) => !dir || String(r.directionId) === dir).map((r) => ({ value: String(r.id), label: r.label }));
    const m = new Map<number, { label: string; sort: number }>();
    trips
      .filter((t) => !dir || String(t.directionId) === dir)
      .forEach((t) => m.set(t.routeId, { label: t.routeLabel || `Tuyến #${t.routeId}`, sort: t.routeSort }));
    return [...m].sort((a, b) => a[1].sort - b[1].sort || a[0] - b[0]).map(([v, o]) => ({ value: String(v), label: o.label }));
  }, [trips, dir, catalog]);
  const advCount = advFilterCount(adv);
  // Giờ nào có phơi (theo hướng / tuyến / trạm đang lọc, chưa tính khung giờ) — danh sách hiện `shown` do trang tính bằng visibleTrips.
  const hours = new Set(tripsByDirRoute(trips, view, adv).map((t) => Number(t.departTime.slice(0, 2))));

  return (
    <aside className={s.zone1} aria-label="Danh sách phơi xe">
      <button
        type="button"
        className={cx(s.filterBtn, advCount > 0 && s.filterBtnOn)}
        onClick={() => setAdvOpen(true)}
        title="Lọc phơi theo trạm đi, trạm đến, trung chuyển"
      >
        {FILTER}
        <span>{advCount ? `Bộ lọc nâng cao (${advCount})` : 'Bộ lọc nâng cao'}</span>
      </button>
      <Combo
        label="Hướng đi"
        value={dir}
        options={dirs}
        allLabel="Tất cả hướng"
        onChange={(v) => {
          onView({ ...view, dir: v, route: ALL });
        }}
      />
      <div ref={calRef} style={{ position: 'relative' }}>
        <Combo
          label="Tuyến"
          value={route}
          options={routes}
          allLabel="Tất cả tuyến"
          onChange={setRoute}
          extra={
            <button type="button" className={cx(s.dateBtn, calOpen && s.dateBtnOn)} aria-expanded={calOpen} onClick={() => setCalOpen((v) => !v)}>
              {CALENDAR}
              <span>{date === today ? 'Hôm nay' : formatDate(date)}</span>
              {CHEVRON_DOWN}
            </button>
          }
        />
        {calOpen && (
          <CalendarPop
            value={date}
            onPick={(d) => {
              onDate(d);
              setCalOpen(false);
            }}
          />
        )}
      </div>
      <HourFilter value={hour} hours={hours} onChange={setHour} />
      {advOpen && (
        <AdvFilterModal
          value={adv}
          stops={stops}
          directionId={dir === ALL ? null : Number(dir)}
          routeId={route === ALL ? null : Number(route)}
          onClose={() => setAdvOpen(false)}
          onApply={(f) => {
            onAdv(f);
            setAdvOpen(false);
          }}
        />
      )}

      <div className={s.listHead}>Danh sách phơi xe {shown.length ? `(${shown.length})` : ''}</div>
      <TripPickList
        trips={shown}
        selectedId={selectedId}
        onSelect={onSelect}
        loading={loading}
        error={
          error ? (
            <>
              {error}{' '}
              <button type="button" className={s.linkBtn} onClick={onRetry}>
                Thử lại
              </button>
            </>
          ) : undefined
        }
        empty={trips.length || advCount ? 'Không có phơi phù hợp bộ lọc.' : `Không có phơi xe ngày ${formatDate(date)}.`}
        listClassName={s.tripList}
      />
    </aside>
  );
}
