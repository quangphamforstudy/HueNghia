import { useState } from 'react';
import { storefrontApi } from '@/entities/storefront';
import type { ZaloStatus } from '@/entities/storefront';
import { useAction } from '@/shared/api';
import { cx } from '@/shared/ui';
import s from './payment.module.css';

const TEXT: Record<Exclude<ZaloStatus, 'none'>, { text: string; tone: 'wait' | 'ok' | 'bad' }> = {
  pending: { text: 'Đang gửi vé qua Zalo…', tone: 'wait' },
  sent: { text: 'Vé đã được gửi qua Zalo tới số của bạn.', tone: 'ok' },
  failed: { text: 'Chưa gửi được vé qua Zalo. Vé vẫn có hiệu lực — bạn xem lại ở "Vé của tôi".', tone: 'bad' },
};

/**
 * Dòng báo tin vé gửi qua Zalo của một đơn đã thanh toán + nút "Gửi lại" (chỉ chủ đơn đang đăng nhập mới gửi lại được).
 * Chưa phát sinh tin (đơn chưa trả) thì không hiện gì. Trạng thái mới sau khi gửi lại hiện ngay, không cần tải lại trang.
 */
export function ZaloNotice({ orderCode, status, canResend }: { orderCode: string; status: ZaloStatus; canResend: boolean }) {
  const [current, setCurrent] = useState<ZaloStatus | null>(null);
  const action = useAction();
  const shown = current ?? status;
  if (shown === 'none') return null;
  const info = TEXT[shown];
  const resend = () => void action.run(async () => setCurrent(await storefrontApi.resendZalo(orderCode)));
  return (
    <div className={cx(s.zalo, s[`zalo_${info.tone}`])} role="status">
      <span>{info.text}</span>
      {canResend && shown !== 'pending' && (
        <button type="button" className={s.zaloBtn} onClick={resend} disabled={action.pending}>
          {action.pending ? 'Đang gửi…' : 'Gửi lại'}
        </button>
      )}
      {action.error && (
        <span className={s.zaloError} role="alert">
          {action.error}
        </span>
      )}
    </div>
  );
}
