import { useState } from 'react';
import { parkingQueries } from '@/entities/parking';
import { usePermission } from '@/entities/session';
import { useQuery } from '@/shared/api';
import { SubTabs } from '@/shared/ui';
import { JournalPanel } from './JournalPanel';
import { RatesPanel } from './RatesPanel';

type Panel = 'journal' | 'rates';
const TABS: ReadonlyArray<{ key: Panel; label: string }> = [
  { key: 'journal', label: 'Sổ giữ xe' },
  { key: 'rates', label: 'Thiết lập giá' },
];

/**
 * Giữ xe (Plan/ERD_GiuXe) — một trang hai tab như #viewParking của admin.html cũ: "Sổ giữ xe" (nhận xe, danh sách, trả xe, in) và
 * "Thiết lập giá". access_parking dùng được sổ và xem giá; manage_parking_rates sửa giá (người chỉ có khóa này mở thẳng tab Thiết lập giá).
 */
export function ParkingPage() {
  const canJournal = usePermission('access_parking');
  const canEditRates = usePermission('manage_parking_rates');
  const [chosen, setChosen] = useState<Panel | null>(null);
  const panel: Panel = chosen ?? (canJournal ? 'journal' : 'rates');
  const rates = useQuery(parkingQueries.rates());

  return (
    <>
      {canJournal && <SubTabs tabs={TABS} value={panel} onChange={setChosen} />}
      {panel === 'journal' ? (
        <JournalPanel ratesLoaded={rates.status === 'success'} hasRates={rates.status === 'success' && rates.data.bands.length > 0} />
      ) : (
        <RatesPanel canEdit={canEditRates} />
      )}
    </>
  );
}
