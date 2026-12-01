import type { Trip } from '@/entities/trip';
import { formatDate } from '@/shared/lib';
import { AdminModal } from '@/shared/ui';
import { plateOf, stationName } from './lookups';
import type { TripLookups } from './lookups';
import styles from './TripsPage.module.css';

/** "Lộ trình chuyến" — như adminShowTripRoute() của source cũ: điểm xuất phát → các trạm nhận thêm khách → điểm đến. */
export function RouteTimelineModal({ trip, lookups, onClose }: { trip: Trip; lookups: TripLookups; onClose: () => void }) {
  const steps: { kind: 'start' | 'stop' | 'end'; label: string; id: number }[] = [
    { kind: 'start', label: 'Điểm xuất phát', id: trip.fromStationId },
    ...trip.pickupStationIds.filter((id) => id !== trip.toStationId).map((id) => ({ kind: 'stop' as const, label: 'Trạm nhận thêm khách', id })),
    { kind: 'end', label: 'Điểm đến', id: trip.toStationId },
  ];
  return (
    <AdminModal title="Lộ trình chuyến" onClose={onClose}>
      <div className={styles.routeHead}>{trip.name}</div>
      <p className={styles.routeSub}>{[trip.departTime, formatDate(trip.departDate), plateOf(lookups, trip.vehicleId)].filter(Boolean).join(' • ')}</p>
      <div className={styles.timeline}>
        {steps.map((s, i) => (
          <div key={`${s.kind}-${s.id}-${i}`} className={styles.step} data-kind={s.kind}>
            <span className={styles.dot} />
            <div>
              <div className={styles.stepLabel}>{s.label}</div>
              <div className={styles.stepName}>{stationName(lookups, s.id)}</div>
            </div>
          </div>
        ))}
      </div>
    </AdminModal>
  );
}
