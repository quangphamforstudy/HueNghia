import { useEffect, useRef, useState } from 'react';
import { usePermission } from '@/entities/session';
import { tripStats } from '@/entities/ticket';
import type { BookingTripStatus, SeatMap } from '@/entities/ticket';
import { formatDate, formatMoney } from '@/shared/lib';
import { cx, showToast } from '@/shared/ui';
import { BUS, CHECK, CHEVRON_DOWN, CHEVRON_RIGHT, CHEVRON_UP, DOLLAR, GEAR, LOCK, PEOPLE, PERSON, PLATE } from '@/shared/ui/icons';
import { AssignCrewModal } from './AssignCrewModal';
import { useTripLifecycle } from './Lifecycle';
import { TripRouteModal } from './TripRouteModal';
import s from './BookingPage.module.css';

const STATUS_LABEL: Record<BookingTripStatus, string> = {
  open: 'Chưa khởi hành',
  departed: 'Đã khởi hành',
  reopened: 'Đang Re-open',
  cancelled: 'Đã hủy',
};

/**
 * Zone 2 — tiêu đề phơi (giờ - tuyến, trạng thái, loại xe, ngày, link "Lộ trình" mở TripRouteModal) + menu Thao tác + lưới Biển số / Tài xế / Phụ xe và
 * Đã bán / Đã đặt / Tổng tiền • Đã thu • Chưa thu (updateTripStats của bản cũ; tiền tính theo ticket_payment, B6).
 * "Chỉ định xe" mở AssignCrewModal (dùng API đổi xe / tài xế của Phơi xe, ERD_Phoi). Vòng đời phơi (Khởi hành xe, Re-open, Nhận lại tiền ứng, Kết phơi) do
 * useTripLifecycle thêm vào menu (ERD_KetPhoi); `onChanged` để trang tải lại sơ đồ ghế + danh sách phơi sau mỗi thao tác.
 */
export function TripHeader({ map, onChanged }: { map: SeatMap; onChanged: () => void }) {
  const { trip } = map;
  const st = tripStats(map);
  const life = useTripLifecycle(trip, onChanged);
  const [collapsed, setCollapsed] = useState(false);
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenu(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [menu]);
  const canAssign = usePermission('assign_depart_reopen') && (trip.status === 'open' || trip.status === 'reopened');
  const [crewOpen, setCrewOpen] = useState(false);
  const [routeOpen, setRouteOpen] = useState(false);

  return (
    <section className={s.zone2}>
      <div className={s.z2Row1}>
        <div className={s.z2Title}>
          <span className={s.z2Ico}>{BUS}</span>
          <h1>
            {trip.departTime} - {trip.routeLabel || trip.name}
          </h1>
          <span className={cx(s.tripBadge, s[`badge_${trip.status}`])}>{STATUS_LABEL[trip.status]}</span>
          {life.frozen && <span className={cx(s.tripBadge, s.badge_frozen)}>Đã kết phơi</span>}
          {trip.vehicleTypeName && <span className={s.carType}>{trip.vehicleTypeName}</span>}
          <span className={s.z2Dot}>●</span>
          <span className={s.z2Meta}>{formatDate(trip.departDate)}</span>
          <span className={s.z2Dot}>●</span>
          <span className={s.z2Meta} title={trip.name}>
            {trip.code}
          </span>
          <span className={s.z2Dot}>●</span>
          <button type="button" className={s.z2Link} aria-haspopup="dialog" onClick={() => setRouteOpen(true)}>
            Lộ trình
            {CHEVRON_RIGHT}
          </button>
        </div>
        <div className={s.z2Btns}>
          <div className={s.menuWrap} ref={menuRef}>
            <button type="button" className={s.z2Btn} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((v) => !v)}>
              {GEAR}
              Thao tác
              {CHEVRON_DOWN}
            </button>
            {menu && (
              <div className={s.menu} role="menu">
                {canAssign && (
                  <button
                    type="button"
                    role="menuitem"
                    className={s.menuItem}
                    onClick={() => {
                      setMenu(false);
                      setCrewOpen(true);
                    }}
                  >
                    {GEAR}
                    Chỉ định xe
                  </button>
                )}
                {life.items.map((it) => (
                  <button
                    key={it.key}
                    type="button"
                    role="menuitem"
                    className={cx(s.menuItem, it.red && s.menuItemRed)}
                    onClick={() => {
                      setMenu(false);
                      it.onClick();
                    }}
                  >
                    {it.icon}
                    {it.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button
            type="button"
            className={s.z2Btn}
            onClick={() => setCollapsed((v) => !v)}
            aria-expanded={!collapsed}
            title={collapsed ? 'Mở rộng thông tin xe' : 'Thu gọn thông tin xe'}
          >
            {collapsed ? 'Mở rộng' : 'Thu gọn'}
            {collapsed ? CHEVRON_DOWN : CHEVRON_UP}
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className={s.z2Grid}>
          <div className={s.z2Item}>
            {PLATE}
            <span className={s.z2Label}>Biển số xe</span>
            <span className={s.z2Value}>{trip.plate || '—'}</span>
          </div>
          <div className={s.z2Item}>
            {PERSON}
            <span className={s.z2Label}>Tài xế</span>
            <span className={s.z2Value}>{trip.driverName || '—'}</span>
          </div>
          <div className={s.z2Item}>
            {PEOPLE}
            <span className={s.z2Label}>Phụ xe</span>
            <span className={s.z2Value}>{trip.helperName || '—'}</span>
          </div>
          <div className={s.z2Item}>
            {CHECK}
            <span className={s.z2Label}>Đã bán</span>
            <span className={s.z2Value}>
              {st.sold}/{st.total}
            </span>
            <span className={s.z2Bullet}>•</span>
            <span className={s.z2Label}>Đã đặt</span>
            <span className={s.z2Value}>
              {st.booked}/{st.total}
            </span>
          </div>
          <div className={cx(s.z2Item, s.z2Money)}>
            {DOLLAR}
            <span className={s.z2Label}>Tổng tiền</span>
            <span className={s.z2Value}>{formatMoney(st.totalAmount)}</span>
            <span className={s.z2Bullet}>•</span>
            <span className={s.z2Label}>Đã thu</span>
            <span className={cx(s.z2Value, s.green)}>{formatMoney(st.paid)}</span>
            <span className={s.z2Bullet}>•</span>
            <span className={s.z2Label}>Chưa thu</span>
            <span className={cx(s.z2Value, st.unpaid > 0 && s.red)}>{formatMoney(st.unpaid)}</span>
          </div>
        </div>
      )}

      {trip.sellLocked && (
        <div className={s.lockNote} role="status">
          {LOCK}
          {trip.status === 'cancelled'
            ? 'Phơi đã hủy — chỉ xem, không đặt / bán / sửa vé.'
            : life.frozen
              ? 'Phơi đã kết phơi (đóng băng) — khóa hẳn, không ai đặt / bán / sửa / hoàn vé hay ghi tiền được nữa.'
              : 'Phơi đã khởi hành và chưa Re-open — chỉ xem, không đặt / bán / sửa / hủy / chuyển vé (B12).'}
        </div>
      )}
      {life.modals}
      {routeOpen && <TripRouteModal map={map} onClose={() => setRouteOpen(false)} />}
      {crewOpen && (
        <AssignCrewModal
          trip={trip}
          onClose={() => setCrewOpen(false)}
          onDone={() => {
            setCrewOpen(false);
            showToast('Đã chỉ định xe.');
            onChanged();
          }}
        />
      )}
    </section>
  );
}
