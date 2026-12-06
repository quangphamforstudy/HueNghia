import { storefrontQueries } from '@/entities/storefront';
import type { RouteStations, StationChoice } from '@/entities/storefront';
import { useQuery } from '@/shared/api';
import { Button, cx } from '@/shared/ui';
import { PIN } from '@/shared/ui/icons';
import { QueryBlock } from './QueryBlock';
import s from './BookingPage.module.css';

function StationList({
  title,
  name,
  list,
  value,
  onPick,
}: {
  title: string;
  name: string;
  list: StationChoice[];
  value: number | null;
  onPick: (st: StationChoice) => void;
}) {
  return (
    <fieldset className={s.group}>
      <legend>{title}</legend>
      {list.map((st) => (
        <label key={st.id} className={cx(s.station, value === st.id && s.stationOn)}>
          <input type="radio" name={name} checked={value === st.id} onChange={() => onPick(st)} />
          <span className={s.pin}>{PIN}</span>
          <span className={s.stationText}>
            <b>{st.name}</b>
            {st.address && <em title={st.address}>{st.address}</em>}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/** Điểm lên xe ở bước này chỉ gồm trạm chính; điểm đón trung chuyển (kind = 'shuttle') chọn ở bước Hành khách. */
const mainPickups = (d: RouteStations): StationChoice[] => d.pickups.filter((p) => p.kind === 'main');

/** Bước 1 — chọn điểm đón / điểm trả của cặp tỉnh (ERD_KhachHang mục 5). Chỉ có một điểm trả thì chọn sẵn. */
export function RouteStep({
  fromRegionId,
  toRegionId,
  pickup,
  dropoff,
  onChange,
  onNext,
}: {
  fromRegionId: number;
  toRegionId: number;
  pickup: StationChoice | null;
  dropoff: StationChoice | null;
  onChange: (next: { pickup: StationChoice | null; dropoff: StationChoice | null }) => void;
  onNext: () => void;
}) {
  const res = useQuery(storefrontQueries.routeStations(fromRegionId, toRegionId));
  return (
    <QueryBlock state={res} empty={(d) => mainPickups(d).length === 0 || d.dropoffs.length === 0}
      emptyText={(d) =>
        mainPickups(d).length > 0 && d.dropoffs.length === 0
          ? 'Chưa có điểm trả cho tuyến này. Vui lòng chọn điểm đến khác hoặc gọi hotline.'
          : 'Chưa có tuyến xe cho chiều đi này. Vui lòng chọn chiều khác hoặc gọi hotline.'
      }
    >
      {(data) => {
        const effectiveDropoff = dropoff ?? (data.dropoffs.length === 1 ? data.dropoffs[0] : null);
        return (
          <section className={s.panel} aria-labelledby="bk-route">
            <h2 id="bk-route" className={s.panelTitle}>
              Chọn điểm lên xe và điểm xuống xe
            </h2>
            <div className={s.cols}>
              <StationList title="Điểm lên xe" name="pickup" list={mainPickups(data)} value={pickup?.id ?? null} onPick={(st) => onChange({ pickup: st, dropoff: effectiveDropoff })} />
              <StationList title="Điểm xuống xe" name="dropoff" list={data.dropoffs} value={effectiveDropoff?.id ?? null} onPick={(st) => onChange({ pickup, dropoff: st })} />
            </div>
            <div className={s.actions}>
              <Button
                type="button"
                disabled={!pickup || !effectiveDropoff}
                onClick={() => {
                  if (effectiveDropoff && !dropoff) onChange({ pickup, dropoff: effectiveDropoff });
                  onNext();
                }}
              >
                Tìm chuyến xe
              </Button>
            </div>
          </section>
        );
      }}
    </QueryBlock>
  );
}
