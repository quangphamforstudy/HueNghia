import { defineQuery } from '@/shared/api';
import type { ShiftHistoryRange, StaffShiftFilters } from '../model/types';
import {
  getDepartPreview,
  getManifest,
  getShiftReport,
  listPendingStaff,
  listShiftHistory,
  listShiftReminders,
  listStaffShiftClosings,
  listTripReminders,
} from './closingApi';

/**
 * Truy vấn của Kết phơi / Kết ca — staleTime 0 (số liệu tiền, mỗi lần mở đều tải lại). Truy vấn theo quyền nhận cờ `enabled`: không có quyền
 * → null / [], không gọi API (cờ nằm trong khoá để bản "không quyền" không lẫn với bản thật).
 */
export const closingQueries = {
  departPreview: (tripId: number) =>
    defineQuery({ queryKey: ['closing', 'departPreview', tripId], queryFn: ({ signal }) => getDepartPreview(tripId, signal), staleTime: 0 }),
  /** Phơi chưa khởi hành → null. `status` trong khoá: đổi trạng thái (Khởi hành / Re-open) thì tải lại. */
  manifest: (tripId: number, status: string, started: boolean) =>
    defineQuery({
      queryKey: ['closing', 'manifest', tripId, status, started],
      queryFn: ({ signal }) => (started ? getManifest(tripId, signal) : Promise.resolve(null)),
      staleTime: 0,
    }),
  /** Báo cáo kết ca; `userId` null = của chính mình. */
  shiftReport: (userId: string | null) =>
    defineQuery({ queryKey: ['closing', 'shiftReport', userId], queryFn: ({ signal }) => getShiftReport(userId, signal), staleTime: 0 }),
  /** Lịch sử kết ca của mình, lọc theo khoảng ngày (mặc định không lọc). */
  shiftHistory: (range: ShiftHistoryRange = { from: '', to: '' }) =>
    defineQuery({ queryKey: ['closing', 'shiftHistory', range], queryFn: ({ signal }) => listShiftHistory(range, signal), staleTime: 0 }),
  /** Lịch sử kết ca của mọi nhân viên (Thống kê nhân sự). */
  staffShiftClosings: (f: StaffShiftFilters) =>
    defineQuery({ queryKey: ['closing', 'staffShiftClosings', f], queryFn: ({ signal }) => listStaffShiftClosings(f, signal), staleTime: 0 }),
  pendingStaff: (enabled: boolean) =>
    defineQuery({
      queryKey: ['closing', 'pendingStaff', enabled],
      queryFn: ({ signal }) => (enabled ? listPendingStaff(signal) : Promise.resolve([])),
      staleTime: 0,
    }),
  tripReminders: (enabled: boolean) =>
    defineQuery({
      queryKey: ['closing', 'tripReminders', enabled],
      queryFn: ({ signal }) => (enabled ? listTripReminders(signal) : Promise.resolve(null)),
      staleTime: 0,
    }),
  shiftReminders: (enabled: boolean) =>
    defineQuery({
      queryKey: ['closing', 'shiftReminders', enabled],
      queryFn: ({ signal }) => (enabled ? listShiftReminders(signal) : Promise.resolve(null)),
      staleTime: 0,
    }),
};
