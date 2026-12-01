import { useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { paramsToSearch, searchToParams, storefrontQueries } from '@/entities/storefront';
import type { BookedTicket, PassengerInput, RegionOption, TripSearch } from '@/entities/storefront';
import { TripSearchForm } from '@/features/trip-search';
import { useQuery } from '@/shared/api';
import { ROUTES } from '@/shared/config';
import { formatDate } from '@/shared/lib';
import { DonePanel } from './DonePanel';
import { PassengerStep } from './PassengerStep';
import { ReviewStep } from './ReviewStep';
import { RouteStep } from './RouteStep';
import { Stepper } from './Stepper';
import { Summary } from './Summary';
import { TripStep } from './TripStep';
import { EMPTY_CHOICE } from './flow';
import type { Choice, Step } from './flow';
import s from './BookingPage.module.css';

const EMPTY_PASSENGER: PassengerInput = { name: '', phone: '', email: '', note: '' };

/**
 * Luồng đặt vé của khách cho MỘT điều kiện tìm (tỉnh đi / đến / ngày). Đổi điều kiện → trang cha đổi `key` nên toàn bộ lựa chọn được làm mới.
 * Quay về bước trước giữ lại lựa chọn đã có; đổi điểm đón / trả thì bỏ chuyến và ghế (không còn đúng nữa).
 */
function BookingFlow({ search, regionLabel }: { search: TripSearch; regionLabel: string }) {
  const [step, setStep] = useState<Step>('route');
  const [choice, setChoice] = useState<Choice>(EMPTY_CHOICE);
  const [passenger, setPassenger] = useState<PassengerInput>(EMPTY_PASSENGER);
  const [ticket, setTicket] = useState<BookedTicket | null>(null);

  const go = (to: Step) => {
    setStep(to);
    // Trang đổi nội dung theo bước: đưa khách về đầu khối đặt vé.
    document.getElementById('bk-top')?.scrollIntoView({ block: 'start' });
  };

  if (step === 'done' && ticket) {
    return (
      <>
        <Stepper step="done" onGo={go} />
        <DonePanel ticket={ticket} />
      </>
    );
  }

  const { pickup, dropoff } = choice;
  const ready = !!pickup && !!dropoff;

  return (
    <>
      <Stepper step={step} onGo={go} />
      <div className={s.layout}>
        <div className={s.main}>
          {step === 'route' && (
            <RouteStep
              fromRegionId={search.fromRegionId}
              toRegionId={search.toRegionId}
              pickup={pickup}
              dropoff={dropoff}
              onChange={(next) => setChoice({ ...EMPTY_CHOICE, ...next })}
              onNext={() => go('trip')}
            />
          )}
          {step === 'trip' && ready && (
            <TripStep search={search} pickup={pickup} dropoff={dropoff} trip={choice.trip} seats={choice.seats} onChange={(next) => setChoice((c) => ({ ...c, ...next }))} onNext={() => go('passenger')} />
          )}
          {step === 'passenger' && <PassengerStep value={passenger} onChange={setPassenger} onBack={() => go('trip')} onNext={() => go('review')} />}
          {step === 'review' && (
            <ReviewStep
              search={search}
              regionLabel={regionLabel}
              choice={choice}
              passenger={passenger}
              onBack={() => go('passenger')}
              onReselectSeats={() => {
                setChoice((c) => ({ ...c, seats: [] }));
                go('trip');
              }}
              onBooked={(t) => {
                setTicket(t);
                go('done');
              }}
            />
          )}
        </div>
        <Summary regionLabel={regionLabel} date={search.date} choice={choice} />
      </div>
    </>
  );
}

/**
 * Trang đặt vé của khách (không cần đăng nhập): điều kiện tìm nằm trên URL (?di=&den=&ngay=) để F5 / chia sẻ link vẫn đúng, rồi đi qua
 * 4 bước Lộ trình → Chuyến & ghế → Hành khách → Xác nhận → Hoàn tất. Thiếu / sai điều kiện thì về trang chủ chọn lại.
 */
export function CustomerBookingPage() {
  const [params, setParams] = useSearchParams();
  const regions = useQuery(storefrontQueries.regions());
  const search = paramsToSearch(params);

  if (!search) return <Navigate to={ROUTES.customer} replace />;

  const list: RegionOption[] = regions.status === 'success' ? regions.data : [];
  const nameOf = (id: number) => list.find((r) => r.id === id)?.name ?? '…';
  const regionLabel = `${nameOf(search.fromRegionId)} – ${nameOf(search.toRegionId)}`;
  // Đổi điều kiện ở form phía trên: cập nhật URL (không thêm lịch sử) → `key` đổi → luồng đặt vé làm lại từ đầu.
  const change = (next: TripSearch) => setParams(searchToParams(next), { replace: true });
  const key = `${search.fromRegionId}-${search.toRegionId}-${search.date}`;

  return (
    <div className={s.page}>
      <div className={s.container}>
        <nav className={s.crumbs} aria-label="Vị trí trang">
          <Link to={ROUTES.customer}>Trang chủ</Link>
          <span aria-hidden="true">›</span>
          <span>Đặt vé</span>
        </nav>
        <header className={s.title} id="bk-top">
          <h1>{regionLabel}</h1>
          <span>{formatDate(search.date)}</span>
        </header>
        {list.length >= 2 && (
          <div className={s.searchBar}>
            <TripSearchForm key={key} regions={list} initial={search} onSubmit={change} submitLabel="Tìm lại" compact />
          </div>
        )}
        <BookingFlow key={key} search={search} regionLabel={regionLabel} />
      </div>
    </div>
  );
}
