import type { DailyEventType, ManifestStatus } from './types';

export const MANIFEST_STATUS_LABEL: Record<ManifestStatus, string> = {
  DEPARTED: 'Đã khởi hành',
  REOPEN: 'Đang Re-open',
  REOPEN_CLOSED: 'Đã đóng Re-open',
  MANIFEST_CLOSED: 'Đã kết ca',
};

export const DAILY_EVENT_LABEL: Record<DailyEventType, string> = {
  create: 'Tạo phơi',
  bulk_create: 'Tạo hàng loạt',
  update: 'Sửa phơi',
  cancel: 'Hủy phơi',
  depart: 'Khởi hành',
  reopen: 'Mở Re-open',
  reopen_close: 'Đóng Re-open',
  freeze: 'Đóng băng',
  close: 'Kết ca',
};

/** Nhóm màu của huy hiệu sự kiện: hủy = đỏ, tạo / mở Re-open = xanh lá, còn lại = xanh dương. */
export const dailyEventTone = (e: DailyEventType): 'red' | 'on' | 'blue' =>
  e === 'cancel' ? 'red' : e === 'create' || e === 'bulk_create' || e === 'reopen' ? 'on' : 'blue';
