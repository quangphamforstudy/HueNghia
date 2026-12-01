import { useEffect, useRef } from 'react';
import { ticketApi } from '@/entities/ticket';
import { describeError, isApiError } from '@/shared/api';
import { showToast } from '@/shared/ui';

/** Backend giữ ghế 5 phút (HOLD_SECS); gia hạn mỗi 2 phút khi người dùng còn đang chọn. */
const RENEW_MS = 120_000;

export interface HoldTarget {
  tripId: number;
  codes: string[];
}

const keyOf = (t: HoldTarget | null) => (t && t.codes.length ? `${t.tripId}|${[...new Set(t.codes)].sort().join(',')}` : '');
const parse = (key: string): HoldTarget | null => {
  if (!key) return null;
  const [trip, codes] = key.split('|');
  return { tripId: Number(trip), codes: codes.split(',') };
};
const quiet = () => undefined;

/**
 * Giữ tạm các ghế TRỐNG người dùng đang chọn / đang mở panel đặt vé (POST /booking/trips/:id/holds), để máy khác thấy "<tên> đang chọn"
 * và không chọn trùng. Gia hạn mỗi 2 phút; bỏ chọn ghế nào thì nhả ghế đó (DELETE), đổi phơi thì nhả hết ghế phơi cũ, rời trang thì nhả
 * nốt (kể cả đóng tab: fetch keepalive). Ghế người khác vừa giữ (409) → báo toast; lỗi mạng bỏ qua (ghế tự hết hạn sau 5 phút).
 */
export function useSeatHold(target: HoldTarget | null) {
  const key = keyOf(target);
  // Ghế đang giữ hiện tại — để biết cần nhả ghế nào khi lượt chọn đổi, và nhả hết khi rời trang.
  const heldRef = useRef<HoldTarget | null>(null);

  useEffect(() => {
    const next = parse(key);
    const prev = heldRef.current;
    heldRef.current = next;
    if (prev) {
      // Chỉ nhả phần bỏ đi (cùng phơi) — không nhả rồi giữ lại cả lượt, tránh hở một nhịp cho máy khác chen vào.
      const drop = next && next.tripId === prev.tripId ? prev.codes.filter((c) => !next.codes.includes(c)) : prev.codes;
      if (drop.length) void ticketApi.releaseSeats(prev.tripId, drop).catch(quiet);
    }
    if (!next) return;
    let alive = true;
    const hold = () =>
      ticketApi.holdSeats(next.tripId, next.codes).catch((e: unknown) => {
        if (alive && isApiError(e) && e.status === 409) showToast(describeError(e), 'warning');
      });
    void hold();
    const timer = window.setInterval(() => void hold(), RENEW_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [key]);

  // Rời trang Đặt vé (unmount) hoặc đóng / tải lại tab: nhả mọi ghế đang giữ.
  useEffect(() => {
    const releaseAll = (keepalive: boolean) => {
      const held = heldRef.current;
      heldRef.current = null;
      if (held) void ticketApi.releaseSeats(held.tripId, held.codes, keepalive).catch(quiet);
    };
    const onHide = () => releaseAll(true);
    window.addEventListener('pagehide', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      releaseAll(false);
    };
  }, []);
}
