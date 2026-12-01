import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { canAccessPath, useSession } from '@/entities/session';
import { ticketApi } from '@/entities/ticket';
import type { TicketSearchHit } from '@/entities/ticket';
import { EMPTY_FILTERS, filterRows, transshipQueries } from '@/entities/transship';
import { describeError, isAbortError, useQuery } from '@/shared/api';
import { KEYWORD_PARAM, ROUTES } from '@/shared/config';
import { formatDate } from '@/shared/lib';
import { showToast } from '@/shared/ui';
import { SEARCH } from '@/shared/ui/icons';
import s from './BookingLayout.module.css';

/** Trang mà ô tìm kiếm chung LỌC luôn danh sách của trang (gửi từ khoá qua ?q=) thay vì tìm vé — placeholder riêng từng trang (switchView của bản cũ). */
const FILTER_PAGES: Record<string, string> = {
  [ROUTES.bookingTransship]: 'Tìm tên, SĐT khách trung chuyển...',
  [ROUTES.bookingHistory]: 'Tìm tên, SĐT trong lịch sử...',
  [ROUTES.bookingTrips]: 'Tìm kiếm phơi xe...',
};
const TICKET_PLACEHOLDER = 'Tìm kiếm theo SĐT, Mã vé, Tên hành khách...';
/** Số khách / khách Rước liền tối đa trong ô gợi ý (renderLiveSearchResults của bản cũ: 5 + 5). */
const MAX_ROWS = 5;
const withKeyword = (path: string, q: string) => (q ? `${path}?${KEYWORD_PARAM}=${encodeURIComponent(q)}` : path);

/**
 * Ô "Tìm kiếm theo SĐT, Mã vé, Tên hành khách..." trên thanh trên khu Đặt vé — cùng quy trình search-box của ticketstaff bản cũ:
 *  - Ở Quản lý vé (và trang kết quả tìm kiếm): gõ ≥ 2 ký tự → gợi ý gom theo KHÁCH (SĐT + tên, tối đa 5: "phơi • giờ • ngày • Ghế") + nhóm
 *    "Vé rước liền" (khách Rước liền còn chờ, khi có quyền Trung chuyển). Bấm một khách / Enter / nút tìm → trang "Tìm kiếm vé khách hàng"
 *    (?q=); bấm khách Rước liền → trang Trung chuyển đã lọc sẵn. Enter khi ô trống → nhắc nhập.
 *  - Ở Trung chuyển / Lịch sử / Phơi xe: không có gợi ý — gõ là lọc luôn danh sách của trang đó (từ khoá đi qua ?q=, trang đọc bằng useUrlKeyword).
 *  - Đổi sang trang khác thì ô lấy lại từ khoá của trang mới (thường là rỗng — như switchView xoá ô của bản cũ).
 */
export function SearchBox() {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const session = useSession();
  const filterPlaceholder = FILTER_PAGES[pathname];
  const filterMode = filterPlaceholder != null;
  const urlKeyword = new URLSearchParams(search).get(KEYWORD_PARAM) ?? '';

  const [q, setQ] = useState(urlKeyword);
  const [open, setOpen] = useState(false);
  const [hits, setHits] = useState<TicketSearchHit[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  // Sang trang khác → ô hiện từ khoá của trang mới (điều chỉnh state ngay lúc render theo route, không cần effect).
  const [seenPath, setSeenPath] = useState(pathname);
  if (pathname !== seenPath) {
    setSeenPath(pathname);
    setQ(urlKeyword);
    setOpen(false);
    setHits(null);
    setError(null);
  }

  const kw = q.trim();
  const suggest = !filterMode && kw.length >= 2;

  useEffect(() => {
    if (!suggest) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      ticketApi
        .searchTickets(kw, ctrl.signal)
        .then((r) => {
          setHits(r);
          setError(null);
        })
        .catch((e) => !isAbortError(e) && setError(describeError(e)));
    }, 300);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [kw, suggest]);

  // Khách Rước liền còn chờ (chưa có vé) khớp từ khoá — chỉ khi có quyền Trung chuyển và đang gõ; tải 1 lần, lọc tại chỗ.
  const canTransship = canAccessPath(session, ROUTES.bookingTransship);
  const pickupQ = useQuery(transshipQueries.searchRows(canTransship && suggest));
  const pickups =
    suggest && pickupQ.status === 'success'
      ? filterRows(pickupQ.data, 'all', { ...EMPTY_FILTERS, search: kw }, '')
          .filter((r) => r.pickupRequestId != null && r.ticketId == null)
          .slice(0, MAX_ROWS)
      : [];

  // Gom gợi ý theo khách (SĐT + tên) — mỗi khách một dòng, lấy vé đầu tiên làm dòng phụ.
  const customers: TicketSearchHit[] = [];
  const seen = new Set<string>();
  for (const h of hits ?? []) {
    const key = `${h.phone}_${h.customerName.trim().toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    customers.push(h);
    if (customers.length >= MAX_ROWS) break;
  }

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  /** Mở trang "Tìm kiếm vé khách hàng" với từ khoá `term` (openCustomerHistory của bản cũ). */
  const openResults = (term: string) => {
    const t = term.trim();
    if (!t) return showToast('Vui lòng nhập số điện thoại, tên hoặc mã vé để tìm kiếm', 'warning');
    setQ(t);
    setOpen(false);
    navigate(withKeyword(ROUTES.bookingSearch, t));
  };

  const onChange = (value: string) => {
    setQ(value);
    if (filterMode) {
      // Lọc luôn trang đang mở: thay ?q= tại chỗ (không thêm bước lùi lịch sử).
      navigate(withKeyword(pathname, value.trim()), { replace: true });
      return;
    }
    setOpen(true);
    // Xoá bớt còn dưới 2 ký tự → bỏ kết quả cũ, để lần gõ tiếp hiện "đang tìm" thay vì kết quả của từ khoá trước.
    if (value.trim().length < 2) {
      setHits(null);
      setError(null);
    }
  };

  return (
    <div className={s.searchWrap} ref={ref}>
      <div className={s.searchBox}>
        <input
          type="search"
          aria-label={filterPlaceholder ?? 'Tìm vé theo SĐT, mã vé, tên hành khách'}
          placeholder={filterPlaceholder ?? TICKET_PLACEHOLDER}
          value={q}
          onChange={(e) => onChange(e.target.value)}
          onFocus={() => !filterMode && setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false);
            if (e.key === 'Enter' && !filterMode) {
              e.preventDefault();
              openResults(q);
            }
          }}
        />
        <button type="button" className={s.searchBtn} aria-label="Tìm kiếm" onClick={() => (filterMode ? undefined : openResults(q))}>
          {SEARCH}
        </button>
      </div>
      {open && suggest && (
        <div className={s.searchResults} role="listbox" aria-label="Gợi ý tìm kiếm">
          {error ? (
            <div className={s.searchEmpty}>{error}</div>
          ) : hits == null ? (
            <div className={s.searchEmpty}>Đang tìm...</div>
          ) : !customers.length && !pickups.length ? (
            <div className={s.searchEmpty}>Không tìm thấy kết quả phù hợp</div>
          ) : (
            <>
              {customers.map((h) => (
                <button
                  key={h.ticketId}
                  type="button"
                  role="option"
                  aria-selected={false}
                  className={s.searchRow}
                  onClick={() => openResults(h.phone || h.customerName || kw)}
                >
                  <span className={s.searchMain}>
                    <span className={s.searchLine}>
                      <span className={s.searchName}>{h.customerName || 'Khách hàng'}</span>
                      {h.phone && <span className={s.searchPhone}>{h.phone}</span>}
                    </span>
                    <span className={s.searchMeta} title={`${h.departTime} · ${formatDate(h.departDate)} · ${h.tripName}`}>
                      <b>{h.departTime}</b> · {formatDate(h.departDate)} · {h.tripName}
                    </span>
                  </span>
                  <span className={s.seatChip} title={`Ghế ${h.seatCodes.join(', ')}`}>
                    {h.seatCodes.join(', ') || '—'}
                  </span>
                </button>
              ))}
              {pickups.length > 0 && (
                <>
                  <div className={s.searchGroup}>Vé rước liền</div>
                  {pickups.map((p) => (
                    <button
                      key={p.key}
                      type="button"
                      role="option"
                      aria-selected={false}
                      className={s.searchRow}
                      onClick={() => {
                        setOpen(false);
                        navigate(withKeyword(ROUTES.bookingTransship, p.phone || p.customerName || kw));
                      }}
                    >
                      <span className={s.searchMain}>
                        <span className={s.searchLine}>
                          <span className={s.searchName}>{p.customerName || 'Khách hàng'}</span>
                          {p.phone && <span className={s.searchPhone}>{p.phone}</span>}
                        </span>
                        <span className={s.searchMeta}>{[p.fromPlace, p.toPlace].filter(Boolean).join(' → ') || 'Chưa rõ tuyến'}</span>
                      </span>
                      <span className={s.pickupTag}>Rước liền</span>
                    </button>
                  ))}
                </>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
