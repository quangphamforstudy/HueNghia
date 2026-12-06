import { useNavigate } from 'react-router-dom';
import { searchToParams, storefrontQueries } from '@/entities/storefront';
import type { PopularRoute, TripSearch } from '@/entities/storefront';
import { TripSearchForm } from '@/features/trip-search';
import { useQuery } from '@/shared/api';
import { ROUTES } from '@/shared/config';
import { formatMoney, toLocalDateStr } from '@/shared/lib';
import { BUS, CLOCK, PEOPLE, SHIELD, TICKET } from '@/shared/ui/icons';
import s from './CustomerHomePage.module.css';

/** Hôm nay theo giờ máy (gọi lúc bấm, không phải lúc vẽ). */
const today = () => toLocalDateStr(Date.now());

const BADGES = [
  { icon: TICKET, text: 'Vé điện tử tức thì' },
  { icon: CLOCK, text: 'Đúng giờ khởi hành' },
  { icon: PEOPLE, text: 'Hỗ trợ 24/7' },
];

const REASONS = [
  { icon: SHIELD, title: 'An toàn', text: 'Xe đời mới, bảo dưỡng định kỳ, tài xế được đào tạo lái xe an toàn.' },
  { icon: CLOCK, title: 'Đúng giờ', text: 'Khởi hành đúng lịch, giờ chạy minh bạch ngay trên hệ thống.' },
  { icon: BUS, title: 'Tiện nghi', text: 'Ghế ngồi, giường nằm, limousine; wifi, nước uống, chăn đắp.' },
  { icon: TICKET, title: 'Đặt vé dễ dàng', text: 'Chọn chuyến, chọn ghế và giữ chỗ chỉ trong vài phút, không cần ra bến.' },
];

/** Trang chủ khách hàng: tìm chuyến (tỉnh đi / đến + ngày), tuyến phổ biến, lý do chọn nhà xe. Chọn xong sang trang đặt vé (?di=&den=&ngay=). */
export function CustomerHomePage() {
  const navigate = useNavigate();
  const regions = useQuery(storefrontQueries.regions());
  const popular = useQuery(storefrontQueries.popularRoutes());

  const go = (search: TripSearch) => navigate(`${ROUTES.customerBooking}?${searchToParams(search)}`);
  const pick = (r: PopularRoute) => go({ fromRegionId: r.fromRegionId, toRegionId: r.toRegionId, date: today() });

  return (
    <>
      <section className={s.hero}>
        <div className={s.container}>
          <h1>Đặt vé xe khách nhanh chóng, không cần ra bến</h1>
          <p>Tra cứu giờ chạy, chọn chỗ ngồi hoặc giường nằm và giữ vé chỉ trong vài phút.</p>
          <ul className={s.badges}>
            {BADGES.map((b) => (
              <li key={b.text}>
                {b.icon}
                <span>{b.text}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <div className={s.container}>
        <div className={s.searchSlot}>
          {regions.status === 'loading' || (regions.status === 'success' && regions.data.length >= 2) ? (
            // Form hiện ngay cả lúc đang tải (ô chọn tạm rỗng): có chỗ sẵn nên các khối phía dưới không bị đẩy xuống khi tải xong (CLS).
            // Đổi `key` khi tải xong để form lấy tỉnh đầu tiên / thứ hai làm mặc định.
            <TripSearchForm key={regions.status} regions={regions.status === 'success' ? regions.data : []} onSubmit={go} />
          ) : regions.status === 'success' ? (
            <p className={s.note}>Hiện chưa có tuyến nào mở bán. Vui lòng gọi hotline để được hỗ trợ.</p>
          ) : regions.status === 'error' ? (
            <div className={s.note} role="alert">
              {regions.message}{' '}
              <button type="button" className={s.retry} onClick={regions.reload}>
                Thử lại
              </button>
            </div>
          ) : null}
        </div>
      </div>

      <section className={s.section} aria-labelledby="cust-popular">
        <div className={s.container}>
          <div className={s.head}>
            <h2 id="cust-popular">Tuyến xe phổ biến</h2>
            <p>Giá vé theo bảng giá đang áp dụng. Chọn một tuyến để xem ngay chuyến hôm nay.</p>
          </div>
          {popular.status === 'success' ? (
            popular.data.length ? (
              <ul className={s.routeGrid}>
                {popular.data.map((r) => (
                  <li key={r.id}>
                    <button type="button" className={s.route} onClick={() => pick(r)}>
                      <span className={s.routeIcon}>{BUS}</span>
                      <span className={s.routeBody}>
                        <b>{r.label}</b>
                        <span className={s.routeMeta}>{r.vehicleTypes.length ? r.vehicleTypes.join(' · ') : 'Nhiều loại xe'}</span>
                      </span>
                      <span className={s.routePrice}>
                        {r.minPrice != null ? (
                          <>
                            <small>Từ</small>
                            <strong>{formatMoney(r.minPrice)}</strong>
                          </>
                        ) : (
                          <strong>Liên hệ</strong>
                        )}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={s.note}>Chưa có tuyến phổ biến để hiển thị.</p>
            )
          ) : popular.status === 'error' ? (
            <div className={s.note} role="alert">
              {popular.message}{' '}
              <button type="button" className={s.retry} onClick={popular.reload}>
                Thử lại
              </button>
            </div>
          ) : (
            <p className={s.note} role="status">
              Đang tải tuyến phổ biến…
            </p>
          )}
        </div>
      </section>

      <section className={s.section} aria-labelledby="cust-why">
        <div className={s.container}>
          <div className={s.head}>
            <h2 id="cust-why">Vì sao chọn nhà xe Huệ Nghĩa</h2>
            <p>Đội xe đời mới, đội ngũ tài xế giàu kinh nghiệm và quy trình đặt vé minh bạch.</p>
          </div>
          <ul className={s.reasons}>
            {REASONS.map((r) => (
              <li key={r.title} className={s.reason}>
                <span className={s.reasonIcon}>{r.icon}</span>
                <h3>{r.title}</h3>
                <p>{r.text}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </>
  );
}
