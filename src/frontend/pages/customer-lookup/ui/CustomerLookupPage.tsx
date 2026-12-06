import { useId, useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { isValidPhone, normalizePhone, normalizeTicketNo, storefrontApi } from '@/entities/storefront';
import type { BookedTicket, TicketStatus } from '@/entities/storefront';
import { useAction } from '@/shared/api';
import { ROUTES } from '@/shared/config';
import { formatDate, formatDateTime, formatMoney } from '@/shared/lib';
import { Button, cx } from '@/shared/ui';
import { SEARCH, TICKET } from '@/shared/ui/icons';
import s from './CustomerLookupPage.module.css';

const STATUS: Record<TicketStatus, { label: string; tone: 'hold' | 'ok' | 'off' }> = {
  hold: { label: 'Đang giữ chỗ', tone: 'hold' },
  sold: { label: 'Đã thanh toán', tone: 'ok' },
  cancelled: { label: 'Đã hủy', tone: 'off' },
  transferred: { label: 'Đã chuyển', tone: 'off' },
};

function TicketCard({ t }: { t: BookedTicket }) {
  const st = STATUS[t.status];
  const rows: Array<[string, string]> = [
    ...(t.orderCode ? ([['Mã đơn', t.orderCode]] as Array<[string, string]>) : []),
    ['Tuyến', t.routeLabel],
    ['Ngày giờ đi', `${formatDate(t.departDate)} · ${t.departTime}`],
    ['Loại xe', t.vehicleType],
    ['Ghế', t.seatCodes.join(', ')],
    ['Điểm lên xe', t.pickupName || '—'],
    ['Điểm xuống xe', t.dropoffName || '—'],
    ['Hành khách', `${t.passengerName || '—'} · ${t.phone}`],
    ['Tổng tiền', formatMoney(t.total)],
  ];
  return (
    <article className={s.ticket} aria-label={`Vé ${t.ticketNo}`}>
      <header className={s.ticketHead}>
        <span className={s.ticketNo}>{t.ticketNo}</span>
        <span className={cx(s.status, s[st.tone])}>{st.label}</span>
      </header>
      <dl className={s.rows}>
        {rows.map(([k, v]) => (
          <div key={k} className={s.row}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {t.status === 'hold' && t.holdUntil && <p className={s.holdNote}>Vé được giữ chỗ đến {formatDateTime(t.holdUntil)}. Quá hạn mà chưa thanh toán, vé sẽ tự hủy.</p>}
    </article>
  );
}

/** Tra cứu vé không cần đăng nhập: mã vé + số điện thoại đã đặt (ERD_KhachHang mục 9). Sai mã hay sai SĐT đều báo chung một câu. */
export function CustomerLookupPage() {
  const uid = useId();
  const action = useAction();
  const [no, setNo] = useState('');
  const [phone, setPhone] = useState('');
  const [errors, setErrors] = useState<{ no?: string; phone?: string }>({});
  const [ticket, setTicket] = useState<BookedTicket | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const found: { no?: string; phone?: string } = {};
    if (!normalizeTicketNo(no)) found.no = 'Vui lòng nhập mã vé hoặc mã đơn.';
    if (!phone.trim()) found.phone = 'Vui lòng nhập số điện thoại.';
    else if (!isValidPhone(phone)) found.phone = 'Số điện thoại gồm 9–11 chữ số, bắt đầu bằng 0.';
    setErrors(found);
    if (found.no) return document.getElementById(`${uid}-no`)?.focus();
    if (found.phone) return document.getElementById(`${uid}-phone`)?.focus();
    setTicket(null);
    await action.run(async () => setTicket(await storefrontApi.lookupTicket(normalizeTicketNo(no), normalizePhone(phone))));
  };

  return (
    <div className={s.page}>
      <div className={s.container}>
        <div className={s.head}>
          <h1>Tra cứu vé</h1>
          <p>Nhập mã vé (hoặc mã đơn) và số điện thoại đã dùng khi đặt vé để xem lại thông tin chuyến đi.</p>
        </div>

        <div className={s.grid}>
          <form className={s.card} onSubmit={(e) => void submit(e)} noValidate aria-label="Tra cứu vé">
            <div className={s.field}>
              <label htmlFor={`${uid}-no`}>
                Mã vé hoặc mã đơn <span className={s.req}>*</span>
              </label>
              <div className={cx(s.wrap, errors.no && s.bad)}>
                <span className={s.icon}>{TICKET}</span>
                <input id={`${uid}-no`} value={no} onChange={(e) => setNo(e.target.value)} maxLength={32} autoComplete="off" placeholder="Ví dụ: SGCD-0001 hoặc mã đơn 12 ký tự" aria-invalid={!!errors.no} />
              </div>
              {errors.no && (
                <p className={s.fieldError} role="alert">
                  {errors.no}
                </p>
              )}
            </div>
            <div className={s.field}>
              <label htmlFor={`${uid}-phone`}>
                Số điện thoại <span className={s.req}>*</span>
              </label>
              <div className={cx(s.wrap, errors.phone && s.bad)}>
                <span className={s.icon}>{SEARCH}</span>
                <input
                  id={`${uid}-phone`}
                  type="tel"
                  inputMode="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  maxLength={16}
                  autoComplete="tel"
                  placeholder="09xxxxxxxx"
                  aria-invalid={!!errors.phone}
                />
              </div>
              {errors.phone && (
                <p className={s.fieldError} role="alert">
                  {errors.phone}
                </p>
              )}
            </div>
            <Button type="submit" fullWidth loading={action.pending}>
              Tra cứu
            </Button>
          </form>

          <div className={s.result} aria-live="polite">
            {action.error ? (
              <div className={s.empty} role="alert">
                {action.error}
              </div>
            ) : ticket ? (
              <TicketCard t={ticket} />
            ) : (
              <div className={s.empty}>
                Kết quả tra cứu sẽ hiện ở đây.
                <Link to={ROUTES.customer}>Chưa có vé? Đặt vé ngay</Link>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
