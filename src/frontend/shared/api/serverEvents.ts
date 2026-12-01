import { useEffect } from 'react';
import { API_BASE_URL, DEV_MOCK_DATA } from '../config';
import { refreshActiveQueries } from './queryClient';
import { setServerEventsHealthy, SSE_CHECK_MS, SSE_SILENT_MS } from './serverEventsHealth';

/** Gom các sự kiện dồn dập (vd đặt vé nhóm nhiều ghế) thành một lần tải lại. */
export const SERVER_EVENTS_DEBOUNCE_MS = 250;

/**
 * Mở MỘT luồng SSE `GET /events` cho cả app (cần đăng nhập, cookie phiên) và gọi `onRefresh` (đã gom 250 ms) mỗi khi:
 *  - có sự kiện `change` (máy nào ghi đặt vé / giữ ghế / hủy / chuyển / trung chuyển / kết phơi / tạo - sửa - hủy phơi);
 *  - luồng tự nối lại sau khi rớt (sự kiện `open` từ lần thứ hai) — bù phần đã lỡ lúc mất kết nối;
 *  - tab hiện lại (`visibilitychange`) — tab nền có thể bị trình duyệt làm chậm / ngắt.
 * Trình duyệt HTTP/1.1 chỉ cho ~6 kết nối mỗi origin nên app chỉ mở đúng một luồng này, KHÔNG mở thêm theo từng phơi / màn. Trả hàm đóng luồng.
 */
export function openServerEvents(onRefresh: () => void): () => void {
  if (typeof EventSource === 'undefined') return () => undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let opens = 0;
  const refresh = () => {
    clearTimeout(timer);
    timer = setTimeout(onRefresh, SERVER_EVENTS_DEBOUNCE_MS);
  };
  const es = new EventSource(`${API_BASE_URL}/events`, { withCredentials: true });
  // Sức khỏe luồng: khỏe khi vừa nối / vừa nhận `ping` hoặc `change`; hỏng khi lỗi hoặc im lặng quá SSE_SILENT_MS (proxy đệm luồng nên máy khác đổi
  // mà không có sự kiện nào tới). Màn Đặt vé dựa vào đây để tải dày (3 giây) chỉ khi luồng hỏng.
  let lastAt = Date.now();
  const alive = () => {
    lastAt = Date.now();
    setServerEventsHealthy(true);
  };
  es.addEventListener('ping', alive);
  es.addEventListener('change', alive);
  es.addEventListener('error', () => setServerEventsHealthy(false));
  const watchdog = setInterval(() => {
    if (Date.now() - lastAt > SSE_SILENT_MS) setServerEventsHealthy(false);
  }, SSE_CHECK_MS);
  es.addEventListener('change', refresh);
  es.addEventListener('open', () => {
    alive();
    opens += 1;
    if (opens > 1) refresh();
  });
  const onVisible = () => {
    if (document.visibilityState === 'visible') refresh();
  };
  document.addEventListener('visibilitychange', onVisible);
  return () => {
    clearTimeout(timer);
    clearInterval(watchdog);
    setServerEventsHealthy(false);
    document.removeEventListener('visibilitychange', onVisible);
    es.close();
  };
}

/**
 * Bật luồng realtime toàn app khi `enabled` (đã đăng nhập): mỗi lần máy khác đổi dữ liệu thì tải lại các truy vấn đang mở (danh sách phơi Đặt vé,
 * sơ đồ ghế, Phơi xe, Trung chuyển...). Đăng xuất / rời layout thì đóng luồng. Dev chạy dữ liệu giả (không có backend) thì không nối.
 */
export function useServerEvents(enabled: boolean): void {
  useEffect(() => {
    if (!enabled || DEV_MOCK_DATA) return;
    return openServerEvents(refreshActiveQueries);
  }, [enabled]);
}
