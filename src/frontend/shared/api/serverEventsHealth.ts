import { useSyncExternalStore } from 'react';

/** Quá chừng này không nhận gì từ luồng SSE (backend gửi `ping` mỗi 15 giây) thì coi luồng không còn hoạt động (proxy / tunnel đệm, mạng treo). */
export const SSE_SILENT_MS = 20_000;
/** Chu kỳ kiểm tra "im lặng quá lâu". */
export const SSE_CHECK_MS = 5_000;

let healthy = false;
const subscribers = new Set<() => void>();

const subscribe = (fn: () => void) => {
  subscribers.add(fn);
  return () => void subscribers.delete(fn);
};

/** Ghi trạng thái luồng SSE; chỉ báo cho nơi đang nghe khi giá trị đổi. */
export function setServerEventsHealthy(next: boolean): void {
  if (next === healthy) return;
  healthy = next;
  subscribers.forEach((fn) => fn());
}

export const isServerEventsHealthy = () => healthy;

/**
 * Luồng SSE chung của app đang hoạt động thật (đã nối và còn nhận được sự kiện / ping gần đây) không. Màn cần dữ liệu tươi dùng để chọn chu kỳ tải
 * lại ngầm: SSE khỏe thì tải thưa (chỉ dự phòng), SSE hỏng thì tải dày để vẫn đồng bộ nhanh giữa các máy.
 */
export const useServerEventsHealthy = (): boolean => useSyncExternalStore(subscribe, isServerEventsHealthy, isServerEventsHealthy);
